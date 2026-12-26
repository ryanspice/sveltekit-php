import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { getHtaccess } from '../../adapter/src/build/htaccess.ts';

const everything = getHtaccess({ appDir: '_app', hasData: true, precompress: true });

// Only emulate the unconditional privacy rules. Later file tests depend on the host.
const privateBlock = everything
	.split('# Files that only the server may read.')[1]
	?.split('\n\n')[0];
const privateRules = [...privateBlock.matchAll(/^\tRewriteRule (\S+) - \[([FL]\S*)\]$/gm)];

/** What the rules for Apache decide about a path, which Apache has decoded and tidied. */
function apacheRefuses(path: string) {
	for (const [, pattern, flags] of privateRules) {
		if (new RegExp(pattern, flags.includes('NC') ? 'i' : '').test(path)) return flags[0] === 'F';
	}
	return false;
}

function routerRefuses(paths: string[]): boolean[] {
	const code =
		"require 'adapter/src/runtime/php/router.php'; echo json_encode(array_map('sk_is_private_path', json_decode($argv[1])));";
	return JSON.parse(
		execFileSync('php', ['-n', '-r', code, JSON.stringify(paths)], { encoding: 'utf8' })
	);
}

describe('the .htaccess file', () => {
	it('keeps the privacy checks unconditional and the data cache rule specific', () => {
		expect(
			privateRules
				.map(([line]) => line)
				.join('\n')
				.trim()
		).toBe(privateBlock.trim());
		expect(privateRules).toHaveLength(4);
		const pattern = everything.match(
			/<FilesMatch "([^"]+)">\s+Header set Cache-Control "no-cache"/
		);
		expect(pattern).not.toBeNull();
		const data = new RegExp(pattern![1]);
		for (const suffix of ['', '.gz', '.br']) expect(data.test('__data.json' + suffix)).toBe(true);
		for (const name of ['__data.jsonp', '__data.json.bak', 'x__data.json', '__data.php']) {
			expect(data.test(name), name).toBe(false);
		}
	});

	it('keeps the same files private as the router', () => {
		const refused = [
			'_runtime',
			'_runtime/compat.php',
			'_RUNTIME/compat.php',
			'_runtime./compat.php',
			'_runtime /compat.php',
			'_runtime/build-stamp.json/x',
			'server/index.js',
			'adapter',
			'_protected/_layout.php',
			'blog/_protected/_page.php',
			'blog/_Protected. /x',
			'blog/_page.php',
			'x.server.js',
			'blog/+page.server.php',
			'blog/x.server/y',
			'.htaccess',
			'.git/config',
			'blog/.env',
			'.well-known/.env'
		];
		const answered = [
			'',
			'_runtime/build-stamp.json',
			'server.html',
			'servers/x',
			'api/server',
			'api/adapter/x',
			'api/_runtime/x',
			'_protected-area/x',
			'blog/_pages.php',
			'blog/x.serverless.js',
			'blog/x..y',
			'.well-known',
			'.well-known/acme-challenge/token'
		];
		expect(refused.filter((path) => !apacheRefuses(path))).toEqual([]);
		expect(answered.filter((path) => apacheRefuses(path))).toEqual([]);
		expect(routerRefuses(refused)).toEqual(refused.map(() => true));
		expect(routerRefuses(answered)).toEqual(answered.map(() => false));
	});

	it('lets the router itself run, which refuses to be a page', () => {
		const names = ['router.php', 'ROUTER.PHP', 'router.php.', 'router.php /x'];
		expect(names.filter((path) => apacheRefuses(path))).toEqual([]);
		expect(routerRefuses(names)).toEqual(names.map(() => true));
		expect(routerRefuses(['docs/router.php', 'router.php5'])).toEqual([false, false]);
	});

	it('decides about private files before any rule that ends the search', () => {
		const lastRefusal = everything.lastIndexOf('[F');
		expect(everything.indexOf('__data.php')).toBeGreaterThan(lastRefusal);
		expect(everything.indexOf('$0.br [L]')).toBeGreaterThan(lastRefusal);
		expect(everything.indexOf('router.php [L]')).toBeGreaterThan(lastRefusal);
	});

	it('starts with the rules of the app', () => {
		const own = 'RewriteRule ^old$ /new [R=301,L]\nHeader set X-Own 1';
		const text = getHtaccess({
			appDir: '_app',
			hasData: true,
			precompress: true,
			own: `\n${own}\n\n`
		});
		const [before, after] = text.split(own);
		expect(before).not.toMatch(/^\s*[^#\s]/m);
		expect(after).toBe('\n\n# From sveltekit-php:' + everything.slice(everything.indexOf('\n')));
	});

	it('only has the rules that the build needs, and no base path', () => {
		const plain = getHtaccess({ appDir: 'my.app', hasData: false, precompress: false });
		expect(plain).not.toMatch(/__data\.php|AddEncoding|ForceType|Accept-Encoding/);
		expect(plain).toContain('SetEnvIf Request_URI "/my\\.app/immutable/" SK_IMMUTABLE');
		expect(plain).not.toContain('RewriteBase');
	});
});
