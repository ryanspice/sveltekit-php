import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { put, serve, type SiteOptions } from '../helpers/php-site.ts';

/** Nothing with this in it may ever leave the server. */
const SECRET = 'PRIVATE_SOURCE_MARKER';
const endpoint = `<?php // ${SECRET}
function GET() { header('X-Ran: yes'); return ['body' => ['title' => 'From PHP']]; }
`;
const binary = Buffer.from(Array.from({ length: 256 }, (_, i) => i));

const modes = (['php-static', 'js-ssr'] as const).flatMap((mode) =>
	['', '/sites/demo'].map((base) => ({ mode, base }))
);

/** A site with a page, an endpoint and all kinds of files, next to those that nobody may read. */
async function start(options: SiteOptions & { env?: NodeJS.ProcessEnv }) {
	const site = await serve(
		{ '+page.svelte': '', 'api/thing/+server.php': endpoint },
		{ '/': { prerendered: ['/'] } },
		{
			client: { 'robots.txt': 'User-agent: *', 'asset.bin': binary.toString('latin1') },
			...options
		}
	);
	put(site.out, 'asset.bin', binary as unknown as string);
	put(site.out, 'some folder/ü & x.txt', 'special name');
	put(site.out, 'static-only/index.html', '<title>Static only</title>');
	put(site.out, 'plain.html', '<title>Plain</title>');
	put(site.out, 'own.php', `<?php // ${SECRET}\necho 'own script ', $_GET['a'] ?? '';`);
	put(site.out, 'upper.PHP', `<?php // ${SECRET}\necho 'upper';`);
	return site;
}

describe.each(modes)('files that only the server may read, $mode at "$base"', ({ mode, base }) => {
	it('stay on the server, however they are spelled', async () => {
		const { out, raw } = await start({ mode, base });
		for (const file of [
			'server/private.txt',
			'adapter/private.txt',
			'_runtime/private.txt',
			'_protected/private.txt',
			'.env',
			'.git/config',
			'api/.env',
			'api/data.server.js',
			'api/_protected/private.txt',
			'.well-known/.env',
			'api/.well-known/x'
		]) {
			put(out, file, SECRET);
		}
		put(path.dirname(out), 'outside.txt', SECRET);
		for (const [address, status] of [
			['/server/private.txt', 403],
			['/SERVER/private.txt', 403],
			['/server./private.txt', 403],
			['/server%20/private.txt', 403],
			['/%73erver/private.txt', 403],
			['/%2573erver/private.txt', 403],
			['/adapter/private.txt', 403],
			['/_protected/private.txt', 403],
			['/_PROTECTED/private.txt', 403],
			['/%5fPROTECTED/private.txt', 403],
			['/_protected%2fprivate.txt', 403],
			['/_protected%5cprivate.txt', 403],
			['/_protected\\private.txt', 403],
			['/_protected/missing.php', 403],
			['//_protected/private.txt', 403],
			['/_protected//private.txt', 403],
			['/_protected/api__thing___server.php', 403],
			['/_runtime/compat.php', 403],
			['//_runtime/compat.php', 403],
			['/_runtime/route-manifest.php', 403],
			['/_runtime/build-stamp.json/x', 403],
			['/.env', 403],
			['/%2eenv', 403],
			['/.git/config', 403],
			['/.htaccess', 403],
			['/api/.env', 403],
			['/api/data.server.js', 403],
			['/api/DATA.SERVER.JS', 403],
			['/api/data.server.js%20', 403],
			['/api/_protected/private.txt', 403],
			['/.well-known/.env', 403],
			['/api/.well-known/x', 403],
			['/../outside.txt', 400],
			['/%2e%2e/outside.txt', 400],
			['/%2e%2e%2foutside.txt', 400],
			['/x/..%5c..%5coutside.txt', 400],
			['/%252e%252e/outside.txt', 400],
			['/./robots.txt', 400],
			['/robots.txt%00.png', 400],
			['/robots.txt%0a', 400]
		] as const) {
			const answer = await raw(base + address);
			expect(answer.text, address).not.toContain(SECRET);
			expect(answer.status, address).toBe(status);
		}
	});

	it('stay on the server when a link leads to them', async () => {
		const { out, raw } = await start({ mode, base });
		put(out, '_protected/private.txt', SECRET);
		put(path.dirname(out), 'outside/private.txt', SECRET);
		// Windows only lets everybody make this kind of link.
		symlinkSync(path.resolve(out, '_protected'), path.join(out, 'open'), 'junction');
		symlinkSync(path.resolve(out, '../outside'), path.join(out, 'away'), 'junction');
		for (const address of ['/open/private.txt', '/away/private.txt']) {
			expect((await raw(base + address)).text, address).not.toContain(SECRET);
		}
	});

	it('do not hide public files with similar names', async () => {
		const { out, ask, raw } = await start({ mode, base });
		for (const file of [
			'api/server/status.txt',
			'api/adapter/status.txt',
			'api/_runtime/status.txt',
			'_protected-public/a.txt',
			'.well-known/acme-challenge/token.txt',
			'server.txt'
		]) {
			put(out, file, file);
			expect(await ask('/' + file), file).toMatchObject({ status: 200, text: file });
		}
		expect(JSON.parse((await ask('/_runtime/build-stamp.json')).text)).toMatchObject({ mode });
		expect((await raw(`${base}//robots.txt`)).text).toBe('User-agent: *');
	});
});

describe.each(modes)('PHP files, $mode at "$base"', ({ mode, base }) => {
	it('run, and never show their source', async () => {
		const { raw, request } = await start({ mode, base });
		for (const [address, text] of [
			['/api/thing', '{"title":"From PHP"}'],
			['/api/thing/', '{"title":"From PHP"}'],
			['/api/thing/index.php', '{"title":"From PHP"}'],
			['/api/thing/%69ndex.php', '{"title":"From PHP"}'],
			['/own.php?a=1', 'own script 1'],
			['/own?a=1', 'own script 1'],
			['/upper.PHP', 'upper']
		]) {
			expect(await raw(base + address), address).toMatchObject({ status: 200, text });
		}
		// Windows opens some files under these names too. On Linux they are not found.
		for (const address of [
			'/own.php.',
			'/own.php%20',
			'/own.php::$DATA',
			'/own.php/',
			'/own.php/x',
			'/OWN.PHP',
			'/router.php',
			'/ROUTER.PHP',
			'/index.php/x'
		]) {
			const { text } = await raw(base + address);
			expect(text, address).not.toContain(SECRET);
			expect(text, address).not.toContain('sk_route');
		}
		const head = await request('/api/thing', { method: 'HEAD' });
		expect([head.status, head.headers.get('x-ran'), await head.text()]).toEqual([200, 'yes', '']);
	});

	it('run in their own folder, as they do on Apache', async () => {
		const { out, ask } = await start({ mode, base });
		put(out, 'tools/where.php', '<?php echo basename(getcwd());');
		for (const address of ['/tools/where.php', '/tools/where']) {
			expect((await ask(address)).text, address).toBe('tools');
		}
	});
});

describe('files that are asked for without their extension', () => {
	it('are not those that the build wrote', async () => {
		const { ask } = await serve(
			{
				'about/+page.svelte': '',
				'about/+page.server.php': "<?php function load() { return ['a' => 1]; }"
			},
			{ '/about': { prerendered: ['/about'] } }
		);
		expect((await ask('/about')).status).toBe(200);
		for (const address of ['/about/index', '/about/__data', '/router', '/_runtime/compat']) {
			expect((await ask(address)).text, address).toMatch(/^(?:404 Not Found|Access Denied)$/);
		}
	});

	it('are left to Apache, which knows what else a site says about them', async () => {
		const { out } = await start({});
		const code = `
require $argv[1] . '/_runtime/router.php';
$_SERVER = ['SERVER_SOFTWARE' => $argv[2], 'REQUEST_URI' => $argv[3], 'SCRIPT_NAME' => '/router.php'];
$file = sk_route(['base' => '', 'assets' => '_app', 'fallback' => null, 'proxy' => false]);
echo basename($file);`;
		const route = (server: string, address: string) =>
			execFileSync('php', ['-n', '-r', code, out, server, address], { encoding: 'utf8' });
		for (const server of ['nginx/1.28.3', 'PHP/8.3.0 (Development Server)']) {
			expect(route(server, '/own'), server).toBe('own.php');
		}
		for (const server of ['Apache/2.4.72 (Unix)', 'LiteSpeed']) {
			expect(route(server, '/own'), server).toBe('404 Not Found');
			// Its rules only cover plain names, so pages can still come here.
			expect(route(server, '/api/thing'), server).toBe('index.php');
		}
	});
});

describe.each(modes)('other files, $mode at "$base"', ({ mode, base }) => {
	it('are sent byte for byte, with their type', async () => {
		const { request, ask } = await start({ mode, base });
		const response = await request('/asset.bin');
		const bytes = Buffer.from(await response.arrayBuffer());
		expect(createHash('sha256').update(bytes).digest('hex')).toBe(
			createHash('sha256').update(binary).digest('hex')
		);
		expect(response.headers.get('content-length')).toBe('256');
		for (const [address, type] of [
			['/robots.txt', 'text/plain; charset=utf-8'],
			['/_app/immutable/entry/start.js', 'text/javascript; charset=utf-8'],
			['/_app/version.json', 'application/json'],
			['/some%20folder/%C3%BC%20&%20x.txt', 'text/plain; charset=utf-8']
		]) {
			const { status, headers } = await ask(address);
			expect([status, headers.get('content-type')], address).toEqual([200, type]);
		}
		const head = await request('/robots.txt', { method: 'HEAD' });
		expect([head.headers.get('content-length'), await head.text()]).toEqual(['13', '']);
	});

	it('are found as a page when they are one', async () => {
		const { ask } = await start({ mode, base });
		expect((await ask('/static-only/')).text).toContain('Static only');
		// Links in such a page count on the slash.
		expect(await ask('/static-only?a=1')).toMatchObject({
			status: 301,
			location: `${base}/static-only/?a=1`
		});
		expect((await ask('/plain')).text).toContain('Plain');
	});
});

describe('requests outside of the base path', () => {
	it('only get plain files, which browsers and crawlers look for at the root', async () => {
		const { raw } = await start({ base: '/sites/demo' });
		const get = async (address: string) => (await raw(address)).status;
		expect(await raw('/robots.txt')).toMatchObject({ status: 200, text: 'User-agent: *' });
		expect(await get('/_app/version.json')).toBe(200);
		expect(await get('/_runtime/build-stamp.json')).toBe(200);
		expect(await get('/')).toBe(308);
		for (const address of ['/api/thing', '/own.php', '/sites', '/sites/demolition', '/index.php']) {
			expect(await get(address), address).toBe(404);
		}
		expect(await get('/_protected/x')).toBe(403);
		// An alternate encoding of the base must not expose generated PHP files.
		for (const file of ['router.php', '_runtime/compat.php']) {
			const response = await raw('/%73ites/demo/' + file);
			expect([403, 404]).toContain(response.status);
			expect(response.text).not.toContain('<?php');
		}
	});
});

describe('addresses that several folders could answer', () => {
	it('go to the page of the folder, and its data never comes from another route', async () => {
		const load = (name: string) => `<?php function load() { return ['from' => '${name}']; }`;
		const { ask, data, heading } = await serve(
			{
				'blog/+page.svelte': '',
				'blog/[slug]/+page.svelte': '',
				'blog/[slug]/+page.server.php': load('slug'),
				'blog/news/+page.svelte': '',
				'shop/[id]/+page.svelte': '',
				'shop/[id]/+page.server.php': load('id')
			},
			{
				'/blog': { prerendered: ['/blog'] },
				'/blog/news': { prerendered: ['/blog/news'] },
				'/blog/[slug]': { prerendered: ['/blog/first'] },
				'/shop/[id]': { prerendered: ['/shop/1'] }
			}
		);
		expect(await heading('/blog')).toBe('/blog');
		expect(await heading('/blog/news')).toBe('/blog/news');
		expect(await heading('/blog/first')).toBe('/blog/[slug]');
		expect(await data('/blog/first')).toEqual([null, { from: 'slug' }]);
		expect(await data('/blog/other')).toEqual([null, { from: 'slug' }]);
		// This page exists and has no data, so the client must not get that of `[slug]`.
		expect(await data('/blog/news')).toBe(404);
		// A folder that only holds other pages is not a page.
		expect((await ask('/shop')).status).toBe(404);
		expect((await ask('/shop/')).status).toBe(404);
	});
});
