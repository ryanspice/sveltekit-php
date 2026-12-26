import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { nginxRules } from '../../scripts/utils/web-servers.mjs';
import { put, serve } from '../helpers/php-site.ts';
import { fixture, port } from '../helpers/runtime-security.ts';

const read = (file: string) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const README = 'README.md';
const ROUTES = 'docs/PHP-ROUTES.md';
const HOSTING = 'docs/HOSTING-CONTRACT.md';

/** The PHP files of the examples, by their place in `src/routes`. */
function examples(file: string) {
	const text = read(file);
	const found: Record<string, string> = {};
	for (const { 0: code, index } of text.matchAll(/(?<=```php\n)[\s\S]*?(?=```)/g)) {
		// The place is in the first line, or in the text above.
		const above = text.slice(0, index).split('\n').slice(-4).join('\n');
		const name = /src\/routes\/([^\s`]+\.php)/.exec(code.split('\n')[0] + above)?.[1];
		if (name) found[name] = code;
	}
	return found;
}

/** Pages for SvelteKit, next to the PHP files that have one. */
function withPages(files: Record<string, string>) {
	const pages = Object.keys(files)
		.filter((name) => name.endsWith('+page.server.php'))
		.map((name) => '/' + path.posix.dirname(name));
	const components = pages.map((id) => [`${id.slice(1)}/+page.svelte`, '']);
	return {
		files: { ...files, ...Object.fromEntries(components) },
		pages: Object.fromEntries(
			pages.map((id) => [
				id,
				id.includes('[') ? {} : { prerendered: [id.replace(/\/\([^/]+\)/g, '')] }
			])
		)
	};
}

describe('the examples', () => {
	it('in the README work', async () => {
		const { files, pages } = withPages(examples(README));
		expect(Object.keys(files).filter((name) => name.endsWith('.php'))).toEqual([
			'about/+page.server.php',
			'contact/+page.server.php',
			'api/hello/+server.php',
			'api/health/+server.php'
		]);
		const { json, inline, submit } = await serve(files, pages);
		expect(await json('/api/hello')).toEqual({ msg: 'Hello from PHP' });
		expect(await json('/api/health')).toEqual({ ok: true });
		const about = { title: 'About Us', server_time: expect.any(Number) };
		expect(await inline('/about')).toEqual([null, about]);
		expect(await inline('/contact')).toEqual([null, { title: 'Contact' }]);
		const send = async (email: string) =>
			JSON.parse((await submit('/contact', { email }, { enhance: true })).text);
		expect(await send('no address')).toMatchObject({ type: 'failure', status: 400 });
		expect(await send('someone@example.com')).toMatchObject({ type: 'success', status: 200 });
	});

	it('in the guide for routes work', async () => {
		const { files, pages } = withPages({
			...examples(ROUTES),
			'(members)/account/+page.server.php':
				"<?php function load($event) { return $event['locals']; }"
		});
		// What the examples call is where the guide tells to put shared code.
		const shared = "<?php require_once dirname(__DIR__, 2) . '/functions.php';";
		for (const name of Object.keys(files)) files[name] = files[name].replace('<?php', shared);
		const { root } = fixture();
		put(root, 'sess_member', 'user|s:3:"Ada";');
		const php = ['-d', `session.save_path=${root}`];
		const { owned, ask, data, inline, json, open, submit } = await serve(files, pages, { php });
		put(
			owned.root,
			'functions.php',
			`<?php
function find_product($id) { return $id === '7' ? ['name' => 'Lamp', 'changed' => '2026-12-24T10:00:00Z'] : null; }
function find_post($slug) { return ['title' => $slug]; }
function find_comments($slug) { return [['text' => 'First']]; }
function find_order($id) { return $id === '7' ? ['id' => 7] : null; }
function delete_order($id) {}
`
		);

		const changed = new Date('2026-12-24T10:00:00Z');
		expect(await data('/products/7')).toEqual([null, { name: 'Lamp', changed }]);
		expect((await ask('/products/8')).status).toBe(404);
		const [, post] = await data('/blog/hello');
		expect(post.post).toEqual({ title: 'hello' });
		expect(await post.comments).toEqual([{ text: 'First' }]);

		expect(await ask('/account')).toMatchObject({ status: 303, location: '/login' });
		const headers = { cookie: 'PHPSESSID=member' };
		const account = await open('/account', { headers });
		expect(account.options!.data[1]!.data).toEqual({ user: 'Ada' });

		expect(await inline('/login')).toEqual([null, null]);
		expect((await submit('/login')).status).toBe(422);
		const login = await submit('/login', { name: 'Ada' });
		expect([login.status, login.location]).toEqual([303, '/account']);
		expect(login.headers.get('set-cookie')).toMatch(/^name=Ada; .*Max-Age=86400/);
		expect((await submit('/login?/logout')).headers.get('set-cookie')).toMatch(/^name=/);

		expect(await json('/api/orders/7')).toEqual({ id: 7 });
		expect((await ask('/api/orders/8')).status).toBe(404);
		expect((await ask('/api/orders/7', { method: 'DELETE' })).status).toBe(204);
	});

	it('in the recipe for Composer work', async () => {
		const { files, pages } = withPages(examples('docs/recipes/composer-bootstrap.md'));
		const { inline, owned } = await serve(files, pages);
		put(
			owned.root,
			'vendor/autoload.php',
			`<?php
namespace Carbon;
class Carbon {
	function __construct(private string $date) {}
	static function parse($date) { return new self($date); }
	function diffForHumans() { return 'since ' . $this->date; }
}
`
		);
		expect(await inline('/news')).toEqual([null, { published: 'since 2026-12-24' }]);
	});

	it('in the recipe for WordPress work', async () => {
		const cms = 'http://127.0.0.1:' + (await port());
		const asked: string[] = [];
		const server = http.createServer(({ url }, response) => {
			asked.push(decodeURIComponent(url!));
			const post = { title: { rendered: 'Hello' }, content: { rendered: '<p>Text</p>' } };
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify(url!.includes('slug=hello&') ? [post] : []));
		});
		await new Promise<void>((done) => server.listen(Number(cms.split(':')[2]), '127.0.0.1', done));
		const stop = () => new Promise((done) => server.close(done).closeAllConnections());
		onTestFinished(async () => void (await stop()));

		const { files, pages } = withPages(examples('docs/recipes/wordpress.md'));
		for (const name in files) files[name] = files[name].replace('https://cms.example.com', cms);
		const { ask, data } = await serve(files, pages);
		expect(await data('/blog/hello')).toEqual([null, { title: 'Hello', html: '<p>Text</p>' }]);
		expect(asked).toEqual(['/wp-json/wp/v2/posts?slug=hello&_fields=title,content']);
		expect((await ask('/blog/other')).status).toBe(404);
		await stop();
		expect((await ask('/blog/hello')).status).toBe(502);
	});

	it('has the rules for nginx that the tests of servers use', () => {
		const rules = nginxRules('', 'unix:/run/php/php-fpm.sock');
		expect(read(HOSTING)).toContain(`root /var/www/example.com;\n\n${rules}\n`);
	});
});

describe('the lists', () => {
	const sources = (pattern: string) =>
		fs.globSync(`adapter/src/${pattern}`).map((file) => [file, read(file)] as const);

	it('have every setting, and none that does nothing', () => {
		const code = sources('**/*.{php,mjs,ts}')
			.map(([, text]) => text)
			.join('\n');
		const used = [
			...[...code.matchAll(/getenv\('(\w+)'\)|process\.env\.(\w+)/g)].map(([, a, b]) => a ?? b),
			...[...code.matchAll(/sk_size_limit\(([^)$]+)\)/g)].flatMap(([, names]) =>
				[...names.matchAll(/\w+/g)].map(([name]) => name)
			)
		].filter((name) => name !== 'SystemRoot');
		const named = [...read(HOSTING).matchAll(/`([A-Z][A-Z\d]*(?:_[A-Z\d]+)+)(?:=[^`]*)?`/g)];
		const documented = named.map(([, name]) => name);
		// PHP has this one.
		const others = ['PHP_CLI_SERVER_WORKERS'];
		expect([...new Set(documented)].filter((name) => !others.includes(name)).sort()).toEqual(
			[...new Set(used)].filter((name) => name !== 'PORT').sort()
		);
		expect(read(HOSTING)).toContain('`PORT`');
	});

	it('have every option', () => {
		const options = /interface AdapterOptions \{([\s\S]*?)\n\}/.exec(read('adapter/src/types.ts'));
		const names = [...options![1].matchAll(/^\t(\w+)\?:/gm)].map(([, name]) => name);
		const [, section] = read(README).split('\n## Options\n');
		const rows = section.split('\n## ')[0].matchAll(/^\| `(\w+)`/gm);
		expect([...rows].map(([, name]) => name).sort()).toEqual(names.sort());
	});

	it('have every command, and none that is gone', () => {
		const commands = Object.keys(JSON.parse(read('package.json')).scripts);
		const documented = read('SCRIPTS.md');
		expect(commands.filter((name) => !documented.includes(`\`${name}\``))).toEqual([]);
		for (const file of fs.globSync('*.md')) {
			const named = [...read(file).matchAll(/\b(?:bun|pnpm) run ([\w:-]+)/g)].map(
				([, name]) => name
			);
			expect(commands, file).toEqual(expect.arrayContaining(named));
		}
	});
});

it('names the same version everywhere', () => {
	const { version, sveltekitPhpReleasePolicy } = JSON.parse(read('package.json'));
	const track = version.replace(/\.\d+$/, '');
	expect(sveltekitPhpReleasePolicy.track).toBe(track);
	const places = {
		'adapter/src/index.ts': `ADAPTER_VERSION = '${version}'`,
		'.env.example': `ALPHA_SMOKE_EXPECTED_VERSION=${version}\n`,
		[README]: `> **Status:** \`${version}\``,
		'INTENT.md': `This checkout is \`${version}\``,
		'CHANGELOG.md': `\n## ${version} `,
		'docs/ALPHA-RELEASE-CHECKLIST.md': `# SvelteKit PHP ${track} release checklist\n`
	};
	for (const [file, text] of Object.entries(places)) expect(read(file), file).toContain(text);
	// The file that the README installs.
	const packed = read(README).match(/sveltekit-php-\d[^\s`]*?\.tgz/g);
	expect(packed).toEqual(packed!.map(() => `sveltekit-php-${version}.tgz`));
	expect(read(README)).toContain(`/releases/download/v${version}/sveltekit-php-${version}.tgz`);
});

describe('links', () => {
	const packed = new Set<string>([...JSON.parse(read('package.json')).files, 'package.json']);
	/** The name that GitHub gives a heading. */
	const anchor = (heading: string) =>
		heading
			.toLowerCase()
			.replace(/[^\p{L}\p{N}\s_-]/gu, '')
			.trim()
			.replaceAll(' ', '-');
	const anchors = (file: string) =>
		[...read(file).matchAll(/^#+ (.+)$/gm)].map(([, heading]) => anchor(heading));

	it.each(fs.globSync('{,docs/,docs/recipes/,tools/}*.md'))('in %s lead somewhere', (file) => {
		const text = read(file)
			.replace(/^```[\s\S]*?^```/gm, '')
			.replace(/`[^`\n]*`/g, '');
		for (const [, link] of text.matchAll(/\]\(<?([^)>\s]+)>?\)/g)) {
			if (/^[a-z]+:/.test(link)) continue;
			const [name, heading] = link.split('#');
			const target = name ? path.join(path.dirname(file), name) : file;
			expect(fs.existsSync(target), link).toBe(true);
			if (packed.has(file.replaceAll('\\', '/'))) {
				expect(packed, `Missing package link from ${file}`).toContain(target.replaceAll('\\', '/'));
			}
			if (heading) expect(anchors(target), link).toContain(heading);
		}
	});
});
