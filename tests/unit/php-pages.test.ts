import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { build, Later, serve, type Page } from '../helpers/php-site.ts';

const load = (body: string) => `<?php\nfunction load(array $event) {\n${body}\n}\n`;
/** One page, `/`, with a PHP load. */
const page = (body: string, files: Record<string, string> = {}) => ({
	'+page.svelte': '',
	'+page.server.php': load(body),
	...files
});
const home = { '/': { prerendered: ['/'] } };

describe('data from PHP', () => {
	it('round-trips plain nested arrays, sparse keys and numeric strings without closing the script', async () => {
		const { inline, data, ask } = await serve(
			page(`return [
				'text' => "</script><script>alert(1)</script> & ' \\u{2028} café",
				'rows' => array_fill(0, 40, ['values' => [0, '0', 1, '1', '01', true, null, 1.5, []]]),
				'sparse' => [2 => 'two', 5 => ['nested' => 'value']]
			];`),
			home
		);
		const expected = {
			text: "</script><script>alert(1)</script> & ' \u2028 café",
			rows: Array.from({ length: 40 }, () => ({
				values: [0, '0', 1, '1', '01', true, null, 1.5, []]
			})),
			sparse: { 2: 'two', 5: { nested: 'value' } }
		};
		expect((await ask('/')).text).not.toContain('</script><script>alert(1)');
		expect(await inline('/')).toEqual([null, expected]);
		expect(await data('/')).toEqual([null, expected]);
	});

	it('keeps PHP object keys out of the decoded map when they start with a null byte', async () => {
		const { data } = await serve(
			page(`return ['row' => ['name' => 'row', "\\0*\\0field" => 'field']];`),
			home
		);
		expect(await data('/')).toEqual([null, { row: { name: 'row' } }]);
	});

	it('calls a custom serializer once, even at the end of a long array', async () => {
		const { inline, data } = await serve(
			page(`$item = new class implements JsonSerializable {
				private int $calls = 0;
				function jsonSerialize(): mixed { return ['calls' => ++$this->calls]; }
			};
			return ['items' => [range(1, 100), $item]];`),
			home
		);
		const result = [null, { items: [Array.from({ length: 100 }, (_, i) => i + 1), { calls: 1 }] }];
		expect(await inline('/')).toEqual(result);
		expect(await data('/')).toEqual(result);
	});

	it('is the same in a page and in what the client asks for', async () => {
		const { inline, data } = await serve(
			page(`
	enum_exists('Size') || eval("enum Size: string { case Large = 'L'; }");
	$object = new stdClass();
	$object->name = 'object';
	return [
		'text' => "</script><!-- 'quoted' \\"twice\\" \\u{2028} é & <?php",
		'when' => new DateTimeImmutable('2026-12-24T10:20:30.456+02:00'),
		'list' => [1, 2.5, -3, true, false, null, []],
		'empty' => new stdClass(),
		'object' => $object,
		'json' => new class implements JsonSerializable {
			function jsonSerialize(): mixed { return ['a' => 1]; }
		},
		'enum' => Size::Large,
		'sparse' => [2 => 'two', 5 => 'five'],
		'same' => ['x', 'x'],
		'7' => 'numeric key'
	];`),
			home
		);
		const expected = {
			text: '</script><!-- \'quoted\' "twice" \u2028 é & <?php',
			when: new Date('2026-12-24T08:20:30.456Z'),
			list: [1, 2.5, -3, true, false, null, []],
			empty: {},
			object: { name: 'object' },
			json: { a: 1 },
			enum: 'L',
			sparse: { 2: 'two', 5: 'five' },
			same: ['x', 'x'],
			7: 'numeric key'
		};
		expect(await inline('/')).toEqual([null, expected]);
		expect(await data('/')).toEqual([null, expected]);
	});

	it.each([
		['itself', '$a = []; $a["self"] = &$a; return $a;'],
		['a scalar nested too deeply', '$a = 42; for ($i = 0; $i < 257; $i++) $a = [$a]; return $a;'],
		['a resource', 'return ["handle" => fopen("php://memory", "r")];'],
		['an object of a class', 'return ["now" => new ArrayObject()];'],
		['a key that JavaScript treats as the prototype', 'return ["a" => ["__proto__" => 1]];'],
		['that key without a value', 'return ["a" => ["__proto__" => null]];'],
		['that key in an object', 'return ["a" => (object)["__proto__" => null]];']
	])('cannot contain %s', async (_, body) => {
		const { ask, data } = await serve(page(body), home);
		expect((await ask('/')).status).toBe(500);
		expect(await data('/')).toEqual([
			null,
			{ type: 'error', status: 500, error: { status: 500, message: 'Internal Error' } }
		]);
	});

	it('goes in place of the parts that PHP loads, and leaves the others as they are', async () => {
		const { inline, data, read } = await serve(
			{
				'+layout.svelte': '',
				'+layout.server.php': load("return ['from' => 'php'];"),
				'+page.svelte': '',
				'+page.server.js': ''
			},
			{ '/': { prerendered: ['/'], nodes: [{ from: 'node' }, { made: new Date(0) }] } }
		);
		expect(await inline('/')).toEqual([{ from: 'php' }, { made: new Date(0) }]);
		expect(await data('/')).toEqual([{ from: 'php' }, { made: new Date(0) }]);
		expect(read('__data.php')).not.toContain('node');
	});

	it('is only sent for the parts that the client does not have', async () => {
		const { data, json } = await serve(
			{
				'+layout.svelte': '',
				'+layout.server.php': load("return ['layout' => 1];"),
				'+page.svelte': '',
				'+page.server.php': load(
					"return ['parent' => $event['parentdata'], 'url' => $event['url']->search];"
				)
			},
			home
		);
		const own = { parent: { layout: 1 }, url: '?q=1' };
		expect(await data('/?q=1')).toEqual([{ layout: 1 }, own]);
		// The layout still runs, because the page gets its data.
		expect(await data('/?q=1', '01')).toEqual([{ type: 'skip' }, own]);
		expect(await data('/?q=1', '10')).toEqual([{ layout: 1 }, { type: 'skip' }]);
		const { nodes } = await json('/__data.json');
		expect(nodes.map(({ uses }: { uses: unknown }) => uses)).toEqual([{}, { parent: 1, url: 1 }]);
	});

	it('is sent as it is by a page with a load in PHP only', async () => {
		const { request } = await serve(page("return ['a' => 1];"), home);
		const response = await request('/__data.json');
		expect(response.headers.get('cache-control')).toBe('private, no-store');
		expect(response.headers.get('content-type')).toBe('application/json');
		const head = await request('/__data.json', { method: 'HEAD' });
		expect([head.status, await head.text()]).toEqual([200, '']);
		const { origin } = new URL(response.url);
		const post = await request('/__data.json', { method: 'POST', headers: { origin } });
		expect([post.status, post.headers.get('allow')]).toEqual([405, 'GET, HEAD']);
	});
});

describe('the event of a load', () => {
	it('describes the page, not the request for its data', async () => {
		const { inline, data, json, origin } = await serve(
			{
				'blog/[slug]/+page.svelte': '',
				'blog/[slug]/+page.server.php': load(`
	$url = $event['url'];
	return [
		'route' => $event['route']->id,
		'params' => $event['params'],
		'path' => $url->pathname,
		'search' => $url->search,
		'href' => $url->href,
		'names' => array_keys(iterator_to_array($url->searchParams)),
		'tags' => $url->searchParams->getAll('tag'),
		'query' => $event['query'],
		'method' => $event['request']->method
	];`)
			},
			{ '/blog/[slug]': { prerendered: ['/blog/café'] } },
			{ base: '/sites/demo' }
		);
		const address = '/blog/caf%C3%A9?tag=a&tag=b+c';
		const [, own] = await data(address);
		const path = '/sites/demo/blog/caf%C3%A9';
		expect(own).toEqual({
			route: '/blog/[slug]',
			params: { slug: 'café' },
			path,
			search: '?tag=a&tag=b+c',
			href: `${origin}${path}?tag=a&tag=b+c`,
			names: ['tag'],
			tags: ['a', 'b c'],
			query: { tag: 'b c' },
			method: 'GET'
		});
		expect((await inline(address))[1]).toEqual(own);
		// The slash at the end is part of the address that the client is at.
		expect((await data('/blog/caf%C3%A9/'))[1]).toMatchObject({ path: path + '/', search: '' });
		const { nodes } = await json('/blog/x/__data.json');
		expect(nodes[1].uses).toEqual({ url: 1, params: ['slug'], route: 1 });
	});

	it('shares cookies and locals between everything that runs for a request', async () => {
		const { inline, ask } = await serve(
			{
				'+layout.svelte': '',
				'+layout.server.php': load(`
	$event['cookies']->set('visitor', 'a b', ['maxAge' => 60]);
	$event['cookies']->delete('old');
	$event['locals']['user'] = 'Ada';
	($event['setHeaders'])(['Cache-Control' => 'no-cache', 'X-Two' => '2']);
	return [];`),
				'+page.svelte': '',
				'+page.server.php': load(`
	return ['cookie' => $event['cookies']->get('visitor'), 'user' => $event['locals']['user']];`)
			},
			home
		);
		expect((await inline('/'))[1]).toEqual({ cookie: 'a b', user: 'Ada' });
		const { headers } = await ask('/');
		expect(headers.get('x-two')).toBe('2');
		expect(headers.get('cache-control')).toBe('no-cache');
		const [visitor, old] = headers.getSetCookie();
		expect(visitor).toMatch(
			/^visitor=a%20b; expires=.*; Max-Age=60; path=\/; HttpOnly; SameSite=Lax$/
		);
		expect(old).toMatch(
			/^old=deleted; expires=Thu, 01[ -]Jan[ -]1970 .*; path=\/; HttpOnly; SameSite=Lax$/
		);
	});

	it('gives the client the names that a load depends on', async () => {
		const { json, origin } = await serve(
			page("($event['depends'])('app:cart', '/api/cart', 'https://other.example/x'); return [];"),
			home
		);
		const { nodes } = await json('/__data.json');
		expect(nodes[1].uses).toEqual({
			dependencies: ['app:cart', `${origin}/api/cart`, 'https://other.example/x']
		});
	});
});

describe('redirects and errors of a load', () => {
	it('reach the visitor of a page, and the client, each in their own way', async () => {
		const { ask, data, open } = await serve(
			{
				'+page.svelte': '',
				'moved/+page.svelte': '',
				'moved/+page.server.php': load("sk_redirect(307, '/new?a=1');"),
				// Route files may also use PHP's own way.
				'header/+page.svelte': '',
				'header/+page.server.php': load("header('Location: /new', true, 302); exit;"),
				'gone/+layout.svelte': '',
				'gone/+layout.server.php': load(
					"$event['setHeaders'](['Cache-Control' => 'public, max-age=60', 'Vary' => 'Accept-Language']);\n" +
						"sk_error(410, ['message' => 'gone', 'code' => 'G']);"
				),
				'gone/+page.svelte': '',
				'gone/+page.server.php': load("return ['never' => true];"),
				'broken/+page.svelte': '',
				'broken/+page.server.php': load("throw new RuntimeException('secret');"),
				'fatal/+page.svelte': '',
				'fatal/+page.server.php': load('return undefined_function();')
			},
			{
				'/moved': { prerendered: ['/moved'] },
				'/header': { prerendered: ['/header'] },
				'/gone': { prerendered: ['/gone'], nodes: [{ root: 1 }, null, null] },
				'/broken': { prerendered: ['/broken'] },
				'/fatal': {}
			}
		);
		expect(await ask('/moved')).toMatchObject({ status: 307, location: '/new?a=1' });
		expect(await data('/moved')).toEqual({ type: 'redirect', status: 307, location: '/new?a=1' });
		expect(await ask('/header')).toMatchObject({ status: 302, location: '/new' });
		expect(await data('/header')).toEqual({ type: 'redirect', status: 302, location: '/new' });

		const gone = { status: 410, message: 'gone', code: 'G' };
		expect(await data('/gone')).toEqual([
			{ root: 1 },
			{ type: 'error', status: 410, error: gone },
			{ type: 'skip' }
		]);
		// The client starts without data, asks for it, and shows the app's own error page.
		const { status, options, count, headers } = await open('/gone');
		expect([status, options, count]).toEqual([410, undefined, 1]);
		const json = await ask('/gone', { headers: { accept: 'application/json' } });
		expect([json.status, JSON.parse(json.text)]).toEqual([410, gone]);
		for (const response of [headers, json.headers]) {
			expect(response.get('cache-control')).toBe('private, no-store');
			expect(response.get('vary')?.toLowerCase().split(/,\s*/)).toEqual(
				expect.arrayContaining(['accept-language', 'accept'])
			);
		}
		expect((await ask('/gone/__data.json')).headers.get('cache-control')).toBe('private, no-store');

		for (const address of ['/broken', '/fatal']) {
			const { status, text } = await ask(address);
			expect(status, address).toBe(500);
			expect(text, address).not.toContain('secret');
			expect(await data(address), address).toMatchObject([
				null,
				{ type: 'error', error: { status: 500, message: 'Internal Error' } }
			]);
		}
	});

	it("shows the app's error.html where the client would not ask PHP", async () => {
		const actions = 'function action_default() { return []; }';
		const nodes = [null, { price: 42 }];
		const { ask, data, has } = await serve(
			{
				'+page.svelte': '',
				'+page.server.ts': '',
				'+page.server.php': `<?php ${actions}`,
				'broken/+page.svelte': '',
				'broken/+page.server.ts': '',
				'broken/+page.server.php': `<?php class Form extends Missing {} ${actions}`
			},
			{
				'/': { prerendered: ['/'], nodes },
				'/broken': { prerendered: ['/broken'], nodes }
			},
			{ errorTemplate: '<h1>%sveltekit.status%</h1>' }
		);
		// The data that SvelteKit rendered is complete, because PHP only has an action here.
		expect([has('__data.json'), has('__data.php')]).toEqual([true, false]);
		expect(await data('/')).toEqual(nodes);
		expect(await ask('/broken')).toMatchObject({ status: 500, text: '<h1>500</h1>' });
	});

	it("shows the app's error.html when the page has no client", async () => {
		const { ask, warnings } = await serve(
			page("if (!isset($event['query']['key'])) sk_error(403, 'No <entry>'); return [];"),
			{ '/': { prerendered: ['/'], csr: false } },
			{ errorTemplate: '<h1>%sveltekit.status%: %sveltekit.error.message%</h1>' }
		);
		// PHP guards such a page too, but the page cannot show the data. The build says so.
		expect(warnings.join()).toContain('csr = false');
		const denied = await ask('/');
		expect(denied.headers.get('cache-control')).toBe('private, no-store');
		expect(denied).toMatchObject({
			status: 403,
			text: '<h1>403: No &lt;entry&gt;</h1>'
		});
		expect((await ask('/?key=1')).text).toContain('<h1>/</h1>');
	});
});

describe('a guard at the top of a route file', () => {
	/** A page with data of SvelteKit's own, and a PHP file that has an action and loads nothing. */
	const guarded = (
		stop: string,
		nodes: Page['nodes'] = [{ price: 42 }, null],
		options: Parameters<typeof serve>[2] = {}
	) =>
		serve(
			{
				'+layout.server.ts': '',
				'+page.svelte': '',
				'+page.server.php': `<?php
if (!isset($_GET['key'])) { ${stop} }
function action_default() { return ['done' => true]; }
`
			},
			{ '/': { prerendered: ['/'], nodes } },
			options
		);

	it.each([
		['sk_redirect()', "sk_redirect(303, '/login');"],
		['a header', "echo 'Log in first'; header('Location: /login', true, 303); exit;"]
	])('sends visitors away with %s', async (_, stop) => {
		const last = "register_shutdown_function(fn() => touch(__DIR__ . '/last'));";
		const { ask, inline, data, submit, has } = await guarded(last + stop);
		const login = { type: 'redirect', status: 303, location: '/login' };
		for (const { status, location } of [await ask('/'), await submit('/')]) {
			expect([status, location]).toEqual([303, '/login']);
		}
		expect(await data('/')).toEqual(login);
		// What the app wants to do at the end of a request still happens.
		expect(has('_protected/last')).toBe(true);
		expect(JSON.parse((await submit('/', {}, { enhance: true })).text)).toEqual(login);

		expect(await inline('/?key=1')).toEqual([{ price: 42 }, null]);
		expect(await data('/?key=1')).toEqual([{ price: 42 }, null]);
		const { text } = await submit('/?key=1', {}, { enhance: true });
		expect(JSON.parse(text)).toMatchObject({ type: 'success', status: 200 });
	});

	it('ends the request with an error', async () => {
		const { open, data, submit } = await guarded("sk_error(403, 'Members only');");
		const { status, options, count } = await open('/');
		expect([status, options, count]).toEqual([403, undefined, 1]);
		expect(await data('/')).toBe(403);
		const form = await submit('/', {}, { enhance: true });
		const error = { status: 403, message: 'Members only' };
		expect([form.status, JSON.parse(form.text)]).toEqual([403, { type: 'error', error, ...error }]);
	});

	it('counts for a page without any data too', async () => {
		const stop = "throw new RuntimeException('secret');";
		const { ask, open, data } = await guarded(stop, [null, null]);
		// The client starts, asks PHP about the page, and shows the app's own error page.
		const { status, options, count } = await open('/');
		expect([status, options, count, await data('/')]).toEqual([500, undefined, 1, 500]);
		expect(await data('/?key=1')).toEqual([null, null]);
		expect((await ask('/?key=1')).text).toContain('<h1>/</h1>');

		// This client would show the page, because it does not know that it has to ask.
		const unaware = await guarded(stop, [null, null], { plugin: false });
		expect(unaware.warnings.join()).toContain('Add phpLoads()');
		const { text } = await unaware.ask('/');
		expect([text.includes('Internal Error'), text.includes('secret')]).toEqual([true, false]);
	});
});

describe('a page with PHP files', () => {
	it('prints the HTML of SvelteKit unchanged around the data', async () => {
		const body = '<p><?xml version="1.0"?> <?= 1 ?> <?php echo 2 ?></p>\n<pre>\n\n<?\n</pre>';
		const { ask, inline } = await serve(
			{
				...page("return ['a' => 1];"),
				'plain/+page.svelte': ''
			},
			{
				'/': { prerendered: ['/'], body },
				'/plain': { prerendered: ['/plain'], body, edit: (html) => '\n' + html }
			}
		);
		const { text } = await ask('/');
		expect(text).toMatch(/^<!doctype html>\n<html lang="en">/);
		expect(text).toContain(body);
		expect(text).toMatch(/<\/body>\n<\/html>\n$/);
		expect(await inline('/')).toEqual([null, { a: 1 }]);
		const plain = await ask('/plain');
		expect(plain.text).toMatch(/^\n<!doctype html>/);
		expect(plain.text).toContain(body);
	});

	it('does not print what its route files do', async () => {
		const { ask, inline } = await serve(
			{
				'+page.svelte': '',
				'+page.server.php':
					"\n<?php echo 'top';\nfunction load() { echo 'load'; return []; }\n?>\n\n\n"
			},
			home
		);
		expect((await ask('/')).text).toMatch(/^<!doctype html>/);
		expect(await inline('/')).toEqual([null, []]);
	});

	it('answers HEAD and OPTIONS like SvelteKit, and other methods with what it allows', async () => {
		const { request, origin } = await serve(
			{
				...page("return ['a' => 1];"),
				'form/+page.svelte': '',
				'form/+page.server.php': "<?php function action_default() { return ['ok' => true]; }"
			},
			{ ...home, '/form': { prerendered: ['/form'] } }
		);
		const head = await request('/', { method: 'HEAD' });
		expect([head.status, head.headers.get('content-type')]).toEqual([
			200,
			'text/html; charset=utf-8'
		]);
		for (const [address, allowed] of [
			['/', 'GET, HEAD, OPTIONS'],
			['/form', 'GET, HEAD, OPTIONS, POST']
		]) {
			const options = await request(address, { method: 'OPTIONS' });
			expect([options.status, options.headers.get('allow')]).toEqual([204, allowed]);
			const put = await request(address, { method: 'PUT', body: '', headers: { origin } });
			expect([put.status, put.headers.get('allow'), await put.text()]).toEqual([
				405,
				allowed,
				'PUT method not allowed'
			]);
		}
	});

	it('is not sent again to a browser that still has it', async () => {
		const { request, submit } = await serve(
			{
				...page("return ['n' => $event['url']->searchParams->get('n')];"),
				'private/+page.svelte': '',
				'private/+page.server.php': load("header('Cache-Control: private, no-store'); return [];"),
				'later/+page.svelte': '',
				'later/+page.server.php': load("return ['later' => sk_defer(fn() => 1)];"),
				'form/+page.svelte': '',
				'form/+page.server.php': '<?php function action_default() { return []; }'
			},
			{
				...home,
				'/private': { prerendered: ['/private'] },
				'/later': { prerendered: ['/later'] },
				'/form': { prerendered: ['/form'] }
			}
		);
		const tag = (await request('/')).headers.get('etag')!;
		const again = async (address: string, tag: string) => {
			const response = await request(address, { headers: { 'if-none-match': tag } });
			return [response.status, (await response.text()).length > 0, response.headers.get('etag')];
		};
		// Servers that compress a page change its tag.
		for (const known of [tag, `W/${tag}`, tag.replace(/"$/, '-gzip"')]) {
			expect(await again('/', known), known).toEqual([304, false, tag]);
		}
		const other = await again('/?n=1', tag);
		expect(other.slice(0, 2)).toEqual([200, true]);
		expect(other[2]).not.toBe(tag);
		// Nobody may keep the first, the second comes in parts, and the third answers a form.
		expect((await request('/private')).headers.get('etag')).toBe(null);
		expect((await request('/later')).headers.get('etag')).toBe(null);
		expect((await submit('/form', {})).headers.get('etag')).toBe(null);
	});

	it('does not compute deferred values for HEAD', async () => {
		const { request, has } = await serve(
			page("return ['later' => sk_defer(function () { touch(__DIR__ . '/ran'); return 1; })];"),
			home
		);
		await request('/', { method: 'HEAD' });
		await request('/__data.json', { method: 'HEAD' });
		expect(has('_protected/ran')).toBe(false);
		await (await request('/')).text();
		expect(has('_protected/ran')).toBe(true);
	});

	it('leaves the data to the client when SvelteKit renders nothing', async () => {
		const { request, data } = await serve(page("return ['later' => sk_defer(fn() => 'now')];"), {
			'/': {}
		});
		// Browsers can keep it, because nothing follows it.
		expect((await request('/')).headers.get('etag')).toBeTruthy();
		const [, node] = await data('/');
		expect(await node.later).toBe('now');
	});

	it('also gets its guard when SvelteKit renders nothing (ssr = false)', async () => {
		const { open, ask, data } = await serve(
			page("if (!isset($event['query']['key'])) sk_redirect(303, '/login'); return ['a' => 1];"),
			{ '/': { prerendered: ['/'], ssr: false } }
		);
		expect(await ask('/')).toMatchObject({ status: 303, location: '/login' });
		const { status, options, count } = await open('/?key=1');
		expect([status, options, count]).toEqual([200, undefined, 1]);
		expect(await data('/?key=1')).toEqual([null, { a: 1 }]);
	});

	it('runs PHP layouts for a page that has no PHP file of its own', async () => {
		const files = {
			'(staff)/+layout.server.php': load(
				"if (!isset($event['query']['key'])) sk_error(401, 'Sign in'); return [];"
			),
			'(staff)/tools/+page.svelte': '',
			'(staff)/tools/[id]/+page.svelte': '',
			'open/+page.svelte': ''
		};
		const { ask } = await serve(files, {
			'/(staff)/tools': { prerendered: ['/tools'] },
			'/(staff)/tools/[id]': {},
			'/open': { prerendered: ['/open'] }
		});
		expect((await ask('/tools')).status).toBe(401);
		expect((await ask('/tools?key=1')).status).toBe(200);
		expect((await ask('/tools/7')).status).toBe(401);
		expect((await ask('/tools/7?key=1')).text).toContain('kit.start(app, element)');
		expect((await ask('/open')).status).toBe(200);
	});
});

describe('values that follow the page', () => {
	const slow = page(`
	return [
		'now' => 1,
		'later' => sk_defer(fn() => ['when' => new DateTime('@0'), 'inner' => sk_defer(fn() => 'deep')]),
		'fails' => sk_defer(fn() => sk_error(418, ['message' => 'teapot'])),
		'breaks' => sk_defer(function () { throw new RuntimeException('secret'); })
	];`);

	const check = async (nodes: unknown[]) => {
		const own = nodes[1] as Record<string, Promise<Record<string, unknown>>>;
		expect(await own.now).toBe(1);
		const later = await own.later;
		expect(later.when).toEqual(new Date(0));
		expect(await later.inner).toBe('deep');
		await expect(own.fails).rejects.toEqual({ status: 418, message: 'teapot' });
		await expect(own.breaks).rejects.toEqual({ status: 500, message: 'Internal Error' });
	};

	it('arrive as promises, in the page and in its data', async () => {
		const { inline, data, request } = await serve(slow, home);
		await check(await inline('/'));
		await check(await data('/'));
		const response = await request('/__data.json');
		expect(response.headers.get('content-type')).toMatch(/^text\/sveltekit-data/);
		expect(response.headers.get('x-accel-buffering')).toBe('no');
	});

	it('are computed in place when a policy would block the scripts that bring them', async () => {
		const { open } = await serve(page("return ['later' => sk_defer(fn() => ['a' => 1])];"), home, {
			csp: true
		});
		const { html, options } = await open('/');
		expect(await options!.data[1]!.data.later).toEqual({ a: 1 });
		expect(html.match(/<script/g)).toHaveLength(1);
	});

	it.each([2, 3] as const)(
		'keeps those of SvelteKit %i that PHP does not replace',
		async (kitVersion) => {
			const { inline, data, ask } = await serve(
				{
					'+layout.svelte': '',
					'+layout.server.js': '',
					'+page.svelte': '',
					'+page.server.php': load("return ['own' => sk_defer(fn() => 'php')];")
				},
				{
					'/': {
						prerendered: ['/'],
						nodes: [{ kept: new Later({ from: 'node' }) }, { gone: new Later('replaced') }]
					}
				},
				{ kitVersion }
			);
			const check = async ([layout, own]: Array<Record<string, unknown> | null>) => {
				expect(await layout?.kept).toEqual({ from: 'node' });
				expect(await own?.own).toBe('php');
			};
			await check(await inline('/'));
			await check(await data('/'));
			expect((await ask('/')).text).not.toContain('replaced');
			expect((await ask('/__data.json')).text).not.toContain('replaced');
		}
	);
});

describe('a content security policy with hashes', () => {
	const hashes = (html: string) => {
		const policy = /content="script-src 'self' ([^"]*)"/.exec(html)![1];
		const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
		return [policy, `'sha256-${createHash('sha256').update(script).digest('base64')}'`];
	};

	it('allows the script with the data of this request', async () => {
		const { ask, inline } = await serve(
			page("return ['time' => hrtime(true), 'text' => '</script>'];"),
			home,
			{ csp: true }
		);
		const pages = [(await ask('/')).text, (await ask('/')).text];
		for (const html of pages) {
			const [allowed, actual] = hashes(html);
			expect(allowed).toBe(actual);
			expect(html).toMatch(/^<!doctype html>/);
		}
		expect(hashes(pages[0])).not.toEqual(hashes(pages[1]));
		expect((await inline('/'))[1]).toMatchObject({ text: '</script>' });
	});

	it('still fits a page that PHP does not change', async () => {
		const { ask } = await serve({ '+page.svelte': '' }, home, { csp: true });
		const [allowed, actual] = hashes((await ask('/')).text);
		expect(allowed).toBe(actual);
	});
});

describe('a build that PHP data does not fit', () => {
	const files = page('return [];');

	it('stops when the page has other parts than its route', async () => {
		const pages = { '/': { prerendered: ['/'], nodes: [null, null, null] } };
		await expect(build(files, pages)).rejects.toThrow(
			'rendered / with 3 parts, but its route has 2'
		);
		// This page only has them in its data.
		const client = { '/': { prerendered: ['/'], ssr: false, nodes: [null, null, { a: 1 }] } };
		await expect(build(files, client)).rejects.toThrow('wrote 3 parts of data for /');
		const { warnings } = await build(files, pages, { strict: false });
		expect(warnings.join()).toContain('with 3 parts');
	});

	it("stops when it does not recognize SvelteKit's script", async () => {
		const edit = (html: string) => html.replace('kit.start(', 'kit.begin(');
		const pages = { '/': { prerendered: ['/'], edit } };
		await expect(build(files, pages)).rejects.toThrow('was not recognized');
		// Without PHP files there is nothing to put into the page.
		await build({ '+page.svelte': '' }, pages);
	});

	it('stops when two files of a page declare the same function', async () => {
		const both = (layout: string, own: string) =>
			build(
				page('return [];', {
					'+layout.server.php': load('return [];') + layout,
					'+page.server.php': own
				}),
				home
			);
		const own = load('return [];') + 'function format($x) {}';
		await expect(both('function Format() {}', own)).rejects.toThrow(
			'/+layout.server.php and /+page.server.php both declare the function format()'
		);
		// These get along: a method, a function made under a condition, and one in a namespace.
		await both('class A { static function format() {} }', own);
		await both("if (!function_exists('format')) { function format() {} }", own);
		await both('', own.replace('<?php', '<?php\nnamespace App;'));
		await both('function format() {}', own.replace('<?php', '<?php\nnamespace App;'));
	});

	it('names the pages whose PHP load the client does not know about', async () => {
		const about = async (
			options: Parameters<typeof build>[2],
			pages: Record<string, Page> = home
		) =>
			(await build({ ...files, '+page.server.ts': '' }, pages, options)).warnings.filter((text) =>
				text.includes('phpLoads()')
			);
		expect(await about({})).toEqual([]);
		expect(await about({ plugin: false })).toHaveLength(1);
		expect(await about({ kitVersion: 2 })).toHaveLength(1);
		// A load of SvelteKit's own at the same place makes the client ask as well. Whether a page has
		// one shows in what was rendered, or else its file has to do.
		const loaded = { '/': { prerendered: ['/'], nodes: [null, { a: 1 }] } };
		expect(await about({ kitVersion: 2 }, loaded)).toEqual([]);
		expect(await about({ kitVersion: 2 }, { '/': {} })).toEqual([]);

		const unaware = async (files: Record<string, string>) =>
			(await build(files, { '/': {} }, { plugin: false })).warnings.join();
		expect(await unaware(files)).toContain('phpLoads()');
		// There is nothing to ask for when PHP only answers forms.
		const form = { '+page.svelte': '', '+page.server.php': '<?php function action_default() {}' };
		expect(await unaware(form)).not.toContain('phpLoads()');
	});

	it('has a rule for its data on Apache only where PHP has data', async () => {
		expect((await build(files, home)).read('.htaccess')).toContain('__data.php');
		const plain = await build({ '+page.svelte': '' }, home);
		expect(plain.read('.htaccess')).not.toContain('__data.php');
	});

	it('names PHP files that no page needs, and files that nothing runs', async () => {
		const { warnings, has } = await build(
			{
				'+page.svelte': '',
				'+page.server.ts': '',
				'old/+page.server.php': load('return [];'),
				'old/+layout.php': '<?php',
				'live/+page.svelte': '',
				'live/+page.server.ts': '',
				'api/+server.ts': '',
				// Without a component there is no page.
				'api/+page.server.php': load('return [];')
			},
			{ '/': { prerendered: ['/'], nodes: [null, { a: 1 }] }, '/live': {}, '/api': {} },
			{ fallback: false }
		);
		const about = (text: string) => warnings.find((warning) => warning.includes(text));
		expect(about('No page needs these files')).toContain('- /old/+page.server.php');
		expect(about('No page needs these files')).toContain('- /api/+page.server.php');
		expect(has('api/index.php')).toBe(false);
		expect(about('/old/+layout.php is not used')).toBeTruthy();
		expect(about('Nothing runs these files')).toContain('- /live/+page.server.ts');
		expect(about('Nothing runs these files')).toContain('- /api/+server.ts');
		// This one had its turn while the page was rendered.
		expect(about('Nothing runs these files')).not.toContain('- /+page.server.ts');
		expect(about('Nothing answers at the addresses')).toContain('- /live');
	});

	it('has nothing to say about an app that fits', async () => {
		const proxy = "import { getPhpData } from '$lib/server/php-dev';";
		const { warnings, notes } = await build(
			page('return [];', { '+page.server.ts': proxy, 'about/+page.svelte': '' }),
			{ '/': {}, '/about': { prerendered: ['/about'] } }
		);
		expect(warnings).toEqual([]);
		// The JavaScript only passes requests on to PHP in development, so it is no rival.
		expect(notes.join()).not.toContain('Precedence');
		const both = await build(page('return [];', { '+page.server.ts': '' }), { '/': {} });
		expect(both.notes.join()).toContain('ignoring /+page.server.ts');
	});

	it('names options that no longer do anything', async () => {
		const options = { precomputeHydration: true } as Parameters<typeof build>[2];
		const { warnings } = await build({ '+page.svelte': '' }, home, options);
		expect(warnings.join()).toContain('do nothing now: precomputeHydration.');
	});
});

describe('parameter matchers', () => {
	it('uses the PHP files of the route that SvelteKit rendered a page with', async () => {
		const { inline } = await serve(
			{
				'[lang=lang]/+page.svelte': '',
				'[lang=lang]/+page.server.php': load("return ['lang' => $event['params']['lang']];"),
				'[slug]/+page.svelte': '',
				'[slug]/+page.server.php': load("return ['slug' => $event['params']['slug']];")
			},
			{
				'/[lang=lang]': { prerendered: ['/de'], ids: [0, 2] },
				'/[slug]': { prerendered: ['/about'], ids: [0, 3] }
			}
		);
		expect(await inline('/de')).toEqual([null, { lang: 'de' }]);
		expect(await inline('/about')).toEqual([null, { slug: 'about' }]);
	});

	it('leaves the check of the value to PHP for pages with parameters', async () => {
		const files = {
			'[id=number]/+page.svelte': '',
			'[id=number]/+page.server.php': load('return [];')
		};
		const { warnings } = await build(files, { '/[id=number]': {} });
		expect(warnings.join()).toMatch(/Parameter matchers are JavaScript [^]+\n- \/\[id=number\]/);
	});

	it('stops the build when a page does not tell which route that was', async () => {
		const routes = { '[lang=lang]/+page.svelte': '', '[slug]/+page.svelte': '' };
		const guard = { '[slug]/+layout.server.php': load('return [];') };
		const pages = (page: object) => ({
			'/[lang=lang]': {},
			'/[slug]': { prerendered: ['/about'], ids: [0, 3], ...page }
		});
		for (const page of [{ ssr: false }, { csr: false }]) {
			await expect(build({ ...routes, ...guard }, pages(page))).rejects.toThrow(
				'which one it belongs to: /[lang=lang], /[slug].'
			);
			// It makes no difference as long as neither of them has PHP files.
			await build(routes, pages(page));
		}
		await build({ ...routes, ...guard }, pages({}));
	});
});
