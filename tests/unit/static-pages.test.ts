import { describe, expect, it } from 'vitest';
import { build, serve, type SiteOptions } from '../helpers/php-site.ts';

const load = (body: string) => `<?php\nfunction load(array $event) { ${body} }\n`;

describe('a page without PHP files', () => {
	it('is sent with a tag for its content, so that browsers can keep it', async () => {
		const { ask, request } = await serve(
			{ '+page.svelte': '', 'about/+page.svelte': '' },
			{ '/': { prerendered: ['/'] }, '/about': { prerendered: ['/about'] } }
		);
		const { status, headers, text } = await ask('/about');
		expect([status, headers.get('content-type')]).toEqual([200, 'text/html; charset=utf-8']);
		expect(text).toContain('<h1>/about</h1>');
		const tag = headers.get('etag')!;
		expect(tag).toMatch(/^"[\w-]{16}"$/);
		expect((await ask('/')).headers.get('etag')).not.toBe(tag);

		// Servers that compress the page change the tag, and proxies make it a weak one.
		for (const known of [tag, `W/${tag}`, tag.replace(/"$/, '-gzip"'), `"other", ${tag}`]) {
			const again = await ask('/about', { headers: { 'if-none-match': known } });
			expect([again.status, again.text], known).toEqual([304, '']);
		}
		const other = { headers: { 'if-none-match': '"other"' } };
		expect((await ask('/about', other)).status).toBe(200);
		const head = await request('/about', { method: 'HEAD' });
		expect([head.status, head.headers.get('etag'), await head.text()]).toEqual([200, tag, '']);
	});

	it('answers no other methods than SvelteKit does', async () => {
		const { ask, submit } = await serve(
			{ 'about/+page.svelte': '' },
			{ '/about': { prerendered: ['/about'] } }
		);
		const options = await ask('/about', { method: 'OPTIONS' });
		expect([options.status, options.headers.get('allow')]).toEqual([204, 'GET, HEAD, OPTIONS']);
		for (const method of ['POST', 'PUT', 'DELETE']) {
			const { status, headers } = await ask('/about', { method });
			expect([status, headers.get('allow'), headers.get('link')], method).toEqual([
				405,
				'GET, HEAD, OPTIONS',
				null
			]);
		}
		expect((await submit('/about')).status).toBe(405);
	});

	it('returns 405 without bouncing trailingSlash = always pages first', async () => {
		const { ask } = await serve(
			{
				'docs/+page.svelte': '',
				'docs/+page.ts': "export const trailingSlash = 'always' as const;"
			},
			{ '/docs': { prerendered: ['/docs/'] } }
		);
		const answer = await ask('/docs', { method: 'POST' });
		expect([answer.status, answer.location, answer.headers.get('link')]).toEqual([405, null, null]);
	});
});

describe('the slash at the end of an address', () => {
	it('is ignored, except that search engines hear which address counts', async () => {
		const { ask, origin } = await serve(
			{ '+page.svelte': '', 'about/+page.svelte': '', 'about/team/+page.svelte': '' },
			{
				'/': { prerendered: ['/'] },
				'/about': { prerendered: ['/about'] },
				'/about/team': { prerendered: ['/about/team'] }
			},
			{ base: '/docs' }
		);
		for (const address of ['/about', '/about/team', '/about?a=1']) {
			const { status, headers } = await ask(address);
			expect([status, headers.get('link')], address).toEqual([200, null]);
		}
		for (const address of ['/about/', '/about/?a=1', '/about/index.php']) {
			const { status, headers } = await ask(address);
			expect([status, headers.get('link')], address).toEqual([
				200,
				`<${origin}/docs/about>; rel="canonical"`
			]);
		}
		// The page at the base path itself always has one.
		expect(await ask('')).toMatchObject({ status: 308, location: '/docs/' });
		expect((await ask('/')).headers.get('link')).toBe(null);
	});

	it('counts without a host when none is set, since a visitor can make one up', async () => {
		const { raw } = await serve(
			{ 'about/+page.svelte': '' },
			{ '/about': { prerendered: ['/about'] } },
			{ env: { SK_ORIGIN: '' } }
		);
		const { headers } = await raw('/about/', { headers: { host: 'attacker.example' } });
		expect(headers.link).toBe('</about>; rel="canonical"');
	});

	it.each(['', '/b'])(
		'stays for the home page when that has a parameter, at "%s"',
		async (base) => {
			const { ask, origin } = await serve(
				{ '[[lang]]/+page.svelte': '', '[[lang]]/+page.server.php': load('return [];') },
				{ '/[[lang]]': {} },
				{ base }
			);
			for (const [address, counts] of [
				['/', '/'],
				['/de/', '/de']
			]) {
				const { status, headers } = await ask(address);
				const link = `<${origin}${base}${counts}>; rel="canonical"`;
				expect([status, headers.get('link')], address).toEqual([200, link]);
			}
		}
	);

	it("is added for pages with trailingSlash = 'always'", async () => {
		const { ask } = await serve(
			{
				'docs/+page.svelte': '',
				'docs/[id]/+page.svelte': '',
				'docs/[id]/+page.ts': "export const trailingSlash = 'always' as const;",
				'docs/[id]/+page.server.php': load('return [];'),
				'docs/live/+page.svelte': '',
				'docs/live/+page.ts': "export const trailingSlash = 'always' as const;",
				'docs/live/+server.php': "<?php function POST() { return ['body' => 1]; }"
			},
			{ '/docs': { prerendered: ['/docs/'] }, '/docs/[id]': {}, '/docs/live': {} },
			{ base: '/b' }
		);
		for (const address of ['/docs', '/docs/7', '/docs/live']) {
			expect(await ask(address + '?a=1'), address).toMatchObject({
				status: 308,
				location: `/b${address}/?a=1`
			});
			const { status, headers } = await ask(address + '/');
			expect([status, headers.get('link')], address).toEqual([200, null]);
		}
	});

	it("shows one page for both when SvelteKit rendered both (trailingSlash = 'ignore')", async () => {
		const { ask, has } = await serve(
			{ 'a/+page.svelte': '' },
			{ '/a': { prerendered: ['/a/', '/a'] } }
		);
		expect((await ask('/a')).status).toBe(200);
		expect((await ask('/a/')).status).toBe(200);
		expect([has('a.html'), has('a/index.html')]).toEqual([false, false]);
	});
});

describe('relative addresses in a page', () => {
	const files = {
		'+page.svelte': '',
		'about/+page.svelte': '',
		'blog/a b/+page.svelte': '',
		'php/+page.svelte': '',
		'php/+page.server.php': load("return ['a' => 1];"),
		'always/+page.svelte': ''
	};
	const pages = {
		'/': { prerendered: ['/'] },
		'/about': { prerendered: ['/about'] },
		'/blog/a b': { prerendered: ['/blog/a b'] },
		'/php': { prerendered: ['/php'] },
		'/always': { prerendered: ['/always/'] }
	};

	it.each(['', '/sites/demo'])(
		'lead to the same files with and without the slash, at "%s"',
		async (base) => {
			const { open, base: mounted } = await serve(files, pages, {
				relative: true,
				// Relative pages fit every place, so the build does not need to know it.
				base: '',
				env: { SK_BASE_PATH: base }
			});
			const start = `${base}/_app/immutable/entry/start.js`;
			expect(mounted).toBe(base);
			for (const address of [
				'/',
				'/about',
				'/about/',
				'/blog/a%20b',
				'/blog/a%20b/',
				'/php',
				'/php/',
				'/always/'
			]) {
				const { status, base: found, imports, count } = await open(address);
				expect([status, found, imports[0], count], address).toEqual([200, base, start, 1]);
			}
			// A `<base>` changes what `#section` links to, so pages only have one where they need it.
			expect((await open('/about')).html).not.toContain('<base');
			expect((await open('/always/')).html).not.toContain('<base');
		}
	);

	it('are left alone in a page that has a base element of its own', async () => {
		const { ask } = await serve(
			{ 'a/+page.svelte': '' },
			{ '/a': { prerendered: ['/a'], head: '<base href="/elsewhere/">' } },
			{ relative: true }
		);
		expect((await ask('/a/')).text.match(/<base/g)).toHaveLength(1);
	});
});

describe('the base path', () => {
	const body = `<a href="/b/about">1</a><a href="/other">2</a><a href="//b/x">3</a><a href="https://x.example/b/y">4</a>
<img src="/b/i.png" srcset="/b/i.png 1x, /b/i2.png 2x" style="background: url('/b/s.png')"><form action="/b/form"></form>
<p title="/b/about">/b/about</p><script type="application/json">{"path":"/b/about"}</script><style>a { background: url(/b/c.png) }</style>`;
	const files = {
		'+page.svelte': '',
		'about/+page.svelte': '',
		'data/+page.svelte': '',
		'data/+page.server.php': load("return ['base' => SK_BASE_PATH, 'also' => sk_base_path()];"),
		'late/+page.svelte': '',
		'late/+page.server.php': load('return [];'),
		'api/+server.php': "<?php function GET() { return ['body' => ['base' => SK_BASE_PATH]]; }"
	};
	const pages = {
		'/': { prerendered: ['/'] },
		'/about': { prerendered: ['/about'] },
		'/data': { prerendered: ['/data'] },
		'/late': {}
	};

	it('is the one of SvelteKit unless the adapter has another one', async () => {
		const { open, inline, json } = await serve(files, pages, { base: '/b', template: body });
		const { html, base, imports } = await open('/about');
		expect([base, imports]).toEqual([
			'/b',
			['/b/_app/immutable/entry/start.js', '/b/_app/immutable/entry/app.js']
		]);
		expect(html).toContain(body);
		expect((await inline('/data'))[1]).toEqual({ base: '/b', also: '/b' });
		expect(await json('/api')).toEqual({ base: '/b' });
	});

	it.each([
		['another one', { basePath: '/moved' }, '/moved'],
		[
			'the one of the host (SK_BASE_PATH)',
			{ baseMode: 'auto', env: { SK_BASE_PATH: '/moved' } },
			'/moved'
		],
		['none at the root of the host', { baseMode: 'auto', env: { SK_BASE_PATH: '/' } }, ''],
		[
			'the folder that the site is in',
			{ baseMode: 'auto', folder: 'some folder/x' },
			'/some%20folder/x'
		]
	] as const)('can become %s', async (_, options, base) => {
		const { ask, open, json, read } = await serve(files, pages, {
			base: '/b',
			relative: true,
			fallback: true,
			template: body,
			...options
		});
		// The slash is for PHP's own server, which finds folders by it when there is no router.
		expect(await open('/about/')).toMatchObject({ status: 200, base, count: 1 });
		// The addresses in the page are relative, so there is nothing to replace.
		expect(read('about/index.php')).not.toContain('SK_BASE_PATH');
		expect((await open('/data/')).options!.data[1]!.data).toEqual({ base, also: base });
		expect(await json('/api/')).toEqual({ base });

		// The page that starts the client is for many addresses. The build cannot make it relative.
		const { status, html, base: found, imports, options: none } = await open('/late/');
		expect([status, found, imports[0], none]).toEqual([
			200,
			base,
			`${base}/_app/immutable/entry/start.js`,
			undefined
		]);
		expect(html).toContain(
			body
				.replaceAll('"/b/', `"${base}/`)
				.replaceAll("'/b/", `'${base}/`)
				.replaceAll(', /b/', `, ${base}/`)
				.replaceAll('(/b/', `(${base}/`)
				// Text and values of the app are not addresses of the site.
				.replace(`title="${base}/`, 'title="/b/')
				.replace(`{"path":"${base}/`, '{"path":"/b/')
		);
		// Everything outside of the site belongs to somebody else.
		if (base && !('folder' in options)) expect((await ask('/../elsewhere')).status).toBe(404);
	});

	it('cannot change when the files of the client name it', async () => {
		const site = { base: '/b', relative: false };
		await expect(build(files, pages, { ...site, basePath: '/moved' })).rejects.toThrow('basePath');
		await expect(build(files, pages, { ...site, baseMode: 'auto' })).rejects.toThrow('baseMode');
		const { warnings, open } = await serve(files, pages, {
			...site,
			baseMode: 'auto',
			strict: false
		});
		expect(warnings.join()).toContain('`paths.relative: false`');
		expect(await open('/about')).toMatchObject({ status: 200, base: '/b', count: 1 });
	});

	it('is always that of SvelteKit in js-ssr mode', async () => {
		const { warnings, json } = await serve(
			files,
			{},
			{ base: '/b', mode: 'js-ssr', baseMode: 'auto' }
		);
		expect(warnings.join()).toContain('In js-ssr mode the app is always at');
		expect(await json('/api')).toEqual({ base: '/b' });
	});
});

describe('redirects that SvelteKit found while it rendered the site', () => {
	const redirects = {
		'/old': { status: 308, location: '/b/new?a=1' },
		'/away': { status: 302, location: "https://other.example/it's" },
		'/php': { status: 307, location: '/b/login' }
	};
	const files = {
		'old/+page.svelte': '',
		'old/+page.server.js': '',
		'php/+page.svelte': '',
		'php/+page.server.js': '',
		'php/+page.server.php': load("return ['now' => 'php'];")
	};
	const pages = { '/old': {}, '/php': {} };

	it('are sent with their status', async () => {
		const { ask, has, open, data } = await serve(files, pages, { base: '/b', redirects });
		expect(await ask('/old')).toMatchObject({ status: 308, location: '/b/new?a=1', text: '' });
		expect(await ask('/away')).toMatchObject({
			status: 302,
			location: "https://other.example/it's"
		});
		expect([has('old.html'), has('old/index.html')]).toEqual([false, false]);
		// JavaScript made this one, and PHP replaces that JavaScript.
		expect(await open('/php')).toMatchObject({ status: 200, count: 1 });
		expect(await data('/php')).toEqual([null, { now: 'php' }]);
	});

	it('follow the site when it moves', async () => {
		const { ask } = await serve(files, pages, {
			base: '/b',
			relative: true,
			redirects,
			baseMode: 'auto',
			env: { SK_BASE_PATH: '/moved' }
		});
		expect((await ask('/old')).location).toBe('/moved/new?a=1');
		expect((await ask('/away')).location).toBe("https://other.example/it's");
	});

	it('follow a site from the root of the host too, except to another host', async () => {
		const { ask } = await serve(files, pages, {
			relative: true,
			redirects: {
				'/old': { status: 301, location: '/new' },
				'/away': { status: 301, location: '//other.example/new' }
			},
			basePath: '/moved'
		});
		expect((await ask('/old')).location).toBe('/moved/new');
		expect((await ask('/away')).location).toBe('//other.example/new');
	});
});

describe('answers of endpoints that SvelteKit called at build time', () => {
	const html = '<!doctype html><title>Export</title><main>EXACT_REPORT_é <?php ?></main>\n';
	const json = '{"message":"EXACT_JSON"}\n';

	it.each(
		([2, 3] as const).flatMap((kitVersion) =>
			(['php-static', 'js-ssr'] as const).flatMap((mode) =>
				['', '/sites/demo'].map((base) => ({ kitVersion, mode, base }))
			)
		)
	)(
		'stay files, also when they are HTML: SvelteKit $kitVersion, $mode, "$base"',
		async (options) => {
			const { request, heading, has, read } = await serve(
				{
					'(exports)/report.html/+server.ts': '',
					'(exports)/report.json/+server.ts': '',
					'(exports)/article/+page.svx': ''
				},
				{
					// SvelteKit lists HTML answers among its pages.
					'/(exports)/report.html': { prerendered: ['/report.html'], edit: () => html },
					'/(exports)/report.json': {},
					'/(exports)/article': { prerendered: ['/article'] }
				},
				{ ...options, answers: { '/report.json': json } }
			);
			for (const [address, text, type] of [
				['/report.html', html, 'text/html'],
				['/report.json', json, 'application/json']
			]) {
				const response = await request(address);
				expect([response.status, await response.text()], address).toEqual([200, text]);
				expect(response.headers.get('content-type'), address).toContain(type);
			}
			expect(read('report.html')).toBe(html);
			expect(await heading('/article')).toBe('/(exports)/article');
			expect([has('article/index.php'), has('article.html')]).toEqual([true, false]);
		}
	);
});

describe('addresses that have no page', () => {
	const files = { '+page.svelte': '', '[id]/+page.svelte': '' };
	const pages = { '/': { prerendered: ['/'] }, '/[id]': {} };
	const html = { headers: { accept: 'text/html' } };

	it('start the client when there is a fallback', async () => {
		const { ask, open, read } = await serve(files, pages, { fallback: 'app/start.html' });
		expect(await open('/7')).toMatchObject({ status: 200, count: 1, base: '' });
		expect(read('app/start.html')).toBe((await ask('/7')).text);
		// A missing file is not a page, and neither is a missing endpoint.
		for (const address of ['/gone.png', '/_app/gone', '/x/gone.js', '/7/__data.json']) {
			expect((await ask(address, html)).status, address).toBe(404);
		}
		expect((await ask('/7', { method: 'POST' })).status).toBe(404);
		expect(await ask('/7/__data.json')).toMatchObject({ text: '{"message":"Not Found"}' });
	});

	it('are not found otherwise', async () => {
		const { ask, has, warnings } = await serve(files, pages, {
			fallback: false,
			errorTemplate: '<b>%sveltekit.status%</b> %sveltekit.error.message%'
		});
		expect(await ask('/7', html)).toMatchObject({ status: 404, text: '<b>404</b> Not Found' });
		expect(await ask('/7')).toMatchObject({ status: 404, text: '404 Not Found' });
		expect(has('_runtime/shell.php')).toBe(false);
		expect(warnings.join()).toContain('Nothing answers at the addresses of these pages');
	});

	it('can use a fallback that is a PHP file', async () => {
		const template = '<?xml version="1.0"?>';
		const { open, read } = await serve(files, pages, { fallback: 'app.php', template });
		expect(read('app.php')).toContain('kit.start(app, element)');
		const { status, count, html } = await open('/7');
		expect([status, count, html.includes(template)]).toEqual([200, 1, true]);
	});

	it('start the client with the base path that the site has now', async () => {
		const options = { fallback: true, relative: true, base: '/b', basePath: '/moved' };
		const { open } = await serve(files, pages, options);
		expect(await open('/7')).toMatchObject({ status: 200, count: 1, base: '/moved' });
	});

	it('are named when the fallback would hide a file of the site', async () => {
		const options = { fallback: 'hello.html', client: { 'hello.html': 'own file' } };
		const { warnings } = await build(files, pages, options);
		expect(warnings.join()).toContain(
			'The fallback replaces another file of the site, /hello.html'
		);
	});
});

describe("the app's own rules for Apache", () => {
	const withRules = (options: SiteOptions) =>
		build(
			{ '+page.svelte': '' },
			{ '/': { prerendered: ['/'] } },
			{ client: { '.htaccess': 'Header set X-Own 1' }, ...options }
		);

	it('come from .htaccess in the static files, and are followed by those of the build', async () => {
		const { read, notes } = await withRules({});
		expect(read('.htaccess')).toMatch(/^# [^\n]+\n\n# [^\n]+\nHeader set X-Own 1\n[^]+router\.php/);
		expect(notes.join()).toContain('.htaccess');
		const plain = await withRules({ client: {} });
		expect(plain.read('.htaccess')).not.toContain('X-Own');
		expect(plain.notes.join()).not.toContain('.htaccess');
	});
});

describe('the files of a build', () => {
	it('are written in the order that SvelteKit needs, and only what the app uses', async () => {
		const { calls, has } = await build(
			{ '+page.svelte': '' },
			{ '/': { prerendered: ['/'] } },
			{ precompress: true }
		);
		// SvelteKit counts env.js among the files that it has written before the pages.
		expect(calls).toEqual(['writeClient', 'generateEnvModule', 'writePrerendered', 'compress out']);
		for (const file of ['page.php', 'endpoint.php', 'proxy.php', 'shell.php']) {
			expect(has(`_runtime/${file}`), file).toBe(false);
		}
		expect(has('_protected/.htaccess')).toBe(true);
	});
});
