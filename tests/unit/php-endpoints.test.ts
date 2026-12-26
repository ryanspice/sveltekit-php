import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readServerFiles } from '../../adapter/src/build/server-files.ts';
import { build, serve } from '../helpers/php-site.ts';
import { fixture } from '../helpers/runtime-security.ts';

const handlers = (source: string) => `<?php\n${source}\n`;
const echo = handlers(`
function GET(array $event) { return ['body' => ['method' => $event['method']]]; }
function POST(array $event) { return ['body' => ['raw' => $event['request']->rawBody]]; }
function DELETE() { return ['status' => 204]; }
`);

describe('the answer of a PHP endpoint', () => {
	it('is what its function returns or throws', async () => {
		const { ask, json } = await serve({
			'text/+server.php': handlers(
				"function GET() { return ['status' => 201, 'headers' => ['Content-Type' => 'text/csv', 'X-Two' => ['a', 'b']], 'body' => \"a;b\\n\"]; }"
			),
			'json/+server.php': handlers(
				"function GET() { return ['body' => ['html' => '</script>', 'é' => null], 'headers' => ['Content-Type' => 'application/problem+json']]; }"
			),
			'object/+server.php': handlers('function GET() { return ["body" => new stdClass()]; }'),
			'empty/+server.php': handlers('function GET() {}'),
			'echo/+server.php': handlers("function GET() { header('X-Own: 1'); echo 'printed'; }"),
			'cookies/+server.php': handlers(`
function GET(array $event) {
	$event['cookies']->set('a', '1');
	$event['cookies']->set('b', '2', ['httpOnly' => false, 'sameSite' => 'none', 'secure' => true, 'path' => '/x', 'domain' => 'a.example']);
	$event['cookies']->set('c', '3', ['sameSite' => false, 'expires' => new DateTime('@2000000000')]);
	return ['headers' => ['Set-Cookie' => 'd=4']];
}`),
			'moved/+server.php': handlers("function GET() { sk_redirect(308, '/new'); }"),
			'error/+server.php': handlers(
				"function GET() { header('Cache-Control: public'); sk_error(422, ['message' => 'no', 'field' => 'a']); }"
			),
			'broken/+server.php': handlers("function GET() { throw new Exception('secret'); }"),
			'careless/+server.php': handlers("function GET() { return ['body' => ['a' => $none]]; }")
		});
		const text = await ask('/text');
		expect(text).toMatchObject({ status: 201, text: 'a;b\n' });
		expect(text.headers.get('content-type')).toMatch(/^text\/csv/);
		expect(text.headers.get('x-two')).toBe('a, b');

		const json_ = await ask('/json');
		expect(json_.headers.get('content-type')).toBe('application/problem+json');
		expect(json_.text).toBe('{"html":"\\u003C/script\\u003E","é":null}');
		expect(await ask('/object')).toMatchObject({ status: 200, text: '{}' });
		expect(await ask('/empty')).toMatchObject({ status: 200, text: '' });
		const printed = await ask('/echo');
		expect([printed.text, printed.headers.get('x-own')]).toEqual(['printed', '1']);

		expect((await ask('/cookies')).headers.getSetCookie()).toEqual([
			'a=1; path=/; HttpOnly; SameSite=Lax',
			'b=2; path=/x; domain=a.example; secure; SameSite=None',
			expect.stringMatching(
				/^c=3; expires=Wed, 18[ -]May[ -]2033 03:33:20 GMT; Max-Age=\d+; path=\/; HttpOnly$/
			),
			'd=4'
		]);
		expect(await ask('/moved')).toMatchObject({ status: 308, location: '/new' });

		const error = { status: 422, message: 'no', field: 'a' };
		const failed = await ask('/error');
		expect(failed.status).toBe(422);
		expect(failed.headers.get('cache-control')).toBe('private, no-store');
		// SvelteKit sends the error itself. Version 1 of the adapter wrapped it, so both can be read.
		expect(await json('/error')).toEqual({ ...error, type: 'error', error });
		const broken = await ask('/broken');
		expect([broken.status, JSON.parse(broken.text).message]).toEqual([500, 'Internal Error']);
		// PHP has a warning about this, which is only for the log.
		expect(await ask('/careless')).toMatchObject({ status: 200, text: '{"a":null}' });
	});

	it('only lets a site with HTTPS send its cookies over HTTPS', async () => {
		const { ask } = await serve(
			{ 'x/+server.php': handlers("function GET($event) { $event['cookies']->set('a', '1'); }") },
			{},
			{ env: { SK_ORIGIN: 'https://app.example' } }
		);
		expect((await ask('/x')).headers.get('set-cookie')).toBe(
			'a=1; path=/; secure; HttpOnly; SameSite=Lax'
		);
	});

	it('is for the methods that it has functions for', async () => {
		const { ask, request, json, out } = await serve({
			'echo/+server.php': echo,
			'own/+server.php': handlers(`
function GET() { return ['body' => 'get']; }
function HEAD() { return ['headers' => ['X-Own' => 'head']]; }
function OPTIONS() { return ['status' => 200, 'body' => 'options']; }`),
			'none/+server.php': handlers('function POST() { return ["body" => "post"]; }')
		});
		expect(await json('/echo')).toEqual({ method: 'GET' });
		const head = await request('/echo', { method: 'HEAD' });
		expect([head.status, head.headers.get('content-type'), await head.text()]).toEqual([
			200,
			'application/json',
			''
		]);
		expect((await request('/own', { method: 'HEAD' })).headers.get('x-own')).toBe('head');
		expect((await ask('/own', { method: 'OPTIONS' })).text).toBe('options');
		expect(await ask('/echo', { method: 'DELETE' })).toMatchObject({ status: 204, text: '' });

		for (const method of ['PUT', 'OPTIONS']) {
			const { status, headers, text } = await ask('/echo', { method });
			expect([status, headers.get('allow'), text], method).toEqual([
				405,
				'GET, POST, DELETE, HEAD',
				`${method} method not allowed`
			]);
		}
		expect((await ask('/none')).headers.get('allow')).toBe('POST');

		// A method can be any word. PHP has functions with such names, and they are not for visitors.
		for (const method of ['PHPINFO', 'print_r', 'sk_abort', 'get']) {
			const source = `$_SERVER = ['REQUEST_METHOD' => '${method}', 'REQUEST_URI' => '/echo'] + $_SERVER;
register_shutdown_function(fn() => print(':' . http_response_code()));
require 'echo/index.php';`;
			const answer = execFileSync('php', ['-n', '-r', source], { cwd: out, encoding: 'utf8' });
			expect(answer).toBe(`${method} method not allowed:405`);
		}
	});

	it('does not contain what its file prints while it is loaded', async () => {
		const { ask } = await serve({
			'a/+server.php': "\n\n<?php echo 'loaded'; function GET() { return ['body' => 'x']; }\n?>\n\n"
		});
		expect((await ask('/a')).text).toBe('x');
	});
});

describe('a guard at the top of an endpoint', () => {
	it('redirects, or ends the request with an error', async () => {
		const { ask } = await serve({
			'api/+server.php': handlers(`
$key = $_GET['key'] ?? null;
if ($key === null) sk_error(401, 'Sign in');
if ($key === 'old') sk_redirect(308, '/new');
if ($key === 'broken') throw new RuntimeException('secret');
function GET() { return ['body' => 'inside']; }`)
		});
		const stopped = await ask('/api');
		const error = { status: 401, message: 'Sign in' };
		expect([stopped.status, JSON.parse(stopped.text)]).toEqual([
			401,
			{ ...error, type: 'error', error }
		]);
		expect(await ask('/api?key=old')).toMatchObject({ status: 308, location: '/new' });
		const broken = await ask('/api?key=broken');
		expect([broken.status, broken.text.includes('secret')]).toEqual([500, false]);
		expect((await ask('/api?key=1')).text).toBe('inside');
	});
});

describe('the event of a PHP endpoint', () => {
	it('has the request, with headers under the names that were sent', async () => {
		const { request, origin } = await serve(
			{
				'items/[id]/+server.php': handlers(`
function POST(array $event) {
	$request = $event['request'];
	return ['body' => [
		'id' => $event['params']['id'],
		'route' => $event['route']->id,
		'raw' => $request->rawBody,
		'text' => $request->text(),
		'json' => $request->json(),
		'called' => ($request->json)(),
		'body' => $request->body,
		'header' => $request->header('x-SIGNATURE'),
		'isArray' => is_array($request->headers),
		'names' => array_values(array_intersect(array_map('strtolower', array_keys($request->headers)), ['x-signature'])),
		'url' => $request->url,
		'server' => $event['server']['REQUEST_METHOD'],
		'helpers' => [sk_request_body(), sk_json_body()],
		'address' => ($event['getClientAddress'])()
	]];
}`)
			},
			{},
			{ base: '/shop' }
		);
		const response = await request('/items/a%2Fb?x=1', {
			method: 'POST',
			headers: { 'content-type': 'application/json', 'X-Signature': 'abc' },
			body: '{"a":[1]}'
		});
		expect(await response.json()).toEqual({
			id: 'a/b',
			route: '/items/[id]',
			raw: '{"a":[1]}',
			text: '{"a":[1]}',
			json: { a: [1] },
			called: { a: [1] },
			body: { a: [1] },
			header: 'abc',
			isArray: true,
			names: ['x-signature'],
			url: `${origin}/shop/items/a%2Fb?x=1`,
			server: 'POST',
			helpers: ['{"a":[1]}', { a: [1] }],
			address: '127.0.0.1'
		});
	});

	it('has the fields of a form that was not sent with POST', async () => {
		const { request, origin } = await serve({
			'a/+server.php': handlers(
				"function PUT(array $event) { return ['body' => $event['request']->formData()]; }"
			)
		});
		const body = new URLSearchParams({ a: '1', 'b[]': '2' });
		const response = await request('/a', { method: 'PUT', body, headers: { origin } });
		expect(await response.json()).toEqual({ a: '1', b: ['2'] });
	});
});

describe('requests to a PHP endpoint from other sites', () => {
	const files = { 'hook/+server.php': echo };
	const form = 'application/x-www-form-urlencoded';

	it('are refused when they are forms, which a browser sends without asking first', async () => {
		const { request, origin } = await serve(files);
		const send = async (headers: Record<string, string>, method = 'POST') =>
			(await request('/hook', { method, headers, body: 'a=1' })).status;
		const types = [form, 'multipart/form-data; boundary=x', 'text/plain', 'TEXT/Plain;x=1'];
		for (const type of [...types, 'text/ping']) {
			expect(await send({ origin: 'https://other.example', 'content-type': type }), type).toBe(403);
			expect(await send({ origin: 'null', 'content-type': type }), type).toBe(403);
			expect(await send({ origin, 'content-type': type }), type).toBe(200);
		}
		// Without a type a browser does not ask first either. `fetch` adds one to a text.
		const bytes = { method: 'POST', body: new Uint8Array([97]) };
		const other = { origin: 'https://other.example' };
		expect((await request('/hook', { ...bytes, headers: other })).status).toBe(403);
		expect((await request('/hook', { ...bytes, headers: { origin } })).status).toBe(200);
		// Webhooks and scripts send no Origin header. A browser always does.
		expect(await send({ 'content-type': form })).toBe(200);
		// Browsers ask before they send these, and an endpoint may want to say yes.
		expect(
			await send({ origin: 'https://other.example', 'content-type': 'application/json' })
		).toBe(200);
		expect(await send({ origin: 'https://other.example', 'content-type': form }, 'DELETE')).toBe(
			204
		);
	});

	it('are welcome from sites that the config of SvelteKit trusts', async () => {
		const send = async (site: Awaited<ReturnType<typeof serve>>, origin: string) =>
			(await site.submit('/hook', { a: '1' }, { headers: { origin } })).status;
		const some = await serve(files, {}, { csrf: { trustedOrigins: ['https://pay.example'] } });
		expect(await send(some, 'https://pay.example')).toBe(200);
		expect(await send(some, 'https://other.example')).toBe(403);
		const every = await serve(files, {}, { csrf: { trustedOrigins: ['*'] } });
		expect(await send(every, 'https://other.example')).toBe(200);
	});

	it('are recognized by the Host header when SK_ORIGIN is not set', async () => {
		const { raw, origin } = await serve(files, {}, { env: { SK_ORIGIN: '' } });
		const send = async (from: string, host = new URL(origin).host) => {
			const headers = { host, origin: from, 'content-type': form };
			return (await raw('/hook', { method: 'POST', headers, body: 'a=1' })).status;
		};
		expect(await send(origin)).toBe(200);
		// A proxy in front of PHP may have ended HTTPS, and name its own port.
		expect(await send(origin.replace('http:', 'https:'))).toBe(200);
		expect(await send('https://shop.example', 'shop.example:443')).toBe(200);
		expect(await send('http://127.0.0.1:9')).toBe(403);
		expect(await send('https://other.example')).toBe(403);
	});

	it('are cut off at SK_BODY_SIZE_LIMIT before the endpoint is loaded', async () => {
		const { request, raw, has } = await serve(
			{
				'hook/+server.php': handlers(
					"touch(__DIR__ . '/ran'); function POST() { return ['body' => 'ok']; }"
				)
			},
			{},
			{ env: { SK_BODY_SIZE_LIMIT: '4' } }
		);
		const large = await request('/hook', { method: 'POST', body: '12345' });
		// This one does not say how long it is.
		const chunked = { method: 'POST', headers: { 'transfer-encoding': 'chunked' } };
		const stream = await raw('/hook', { ...chunked, body: '12345' });
		expect([large.status, stream.status, has('_protected/ran')]).toEqual([413, 413, false]);
		expect((await raw('/hook', { ...chunked, body: '1234' })).status).toBe(200);
		expect((await request('/hook', { method: 'POST', body: '1234' })).status).toBe(200);
	});

	it('count the multipart envelope and reject PHP upload errors before loading the endpoint', async () => {
		const encode = (text: string) =>
			[
				'--demo',
				'Content-Disposition: form-data; name="entries[doc]"; filename="file.txt"',
				'Content-Type: text/plain',
				'',
				text,
				'--demo--',
				''
			].join('\r\n');
		const endpoint = {
			'hook/+server.php': handlers(
				"touch(__DIR__ . '/ran'); function POST() { return ['body' => 'ok']; }"
			)
		};
		const site = await serve(
			endpoint,
			{},
			{ env: { SK_BODY_SIZE_LIMIT: String(encode('1234').length) } }
		);
		const headers = { 'content-type': 'multipart/form-data; boundary=demo' };
		const send = (text: string) =>
			site.request('/hook', { method: 'POST', headers, body: encode(text) });
		expect((await send('12345')).status).toBe(413);
		const streamed = await site.raw('/hook', {
			method: 'POST',
			headers: { ...headers, 'transfer-encoding': 'chunked' },
			body: encode('12345')
		});
		// PHP may keep the raw bytes, or parse the form and lose its original size.
		expect([411, 413]).toContain(streamed.status);
		expect(site.has('_protected/ran')).toBe(false);
		expect((await send('1234')).status).toBe(200);

		const limited = await serve(endpoint, {}, { php: ['-d', 'upload_max_filesize=3'] });
		expect(
			(await limited.request('/hook', { method: 'POST', headers, body: encode('1234') })).status
		).toBe(413);
		expect(limited.has('_protected/ran')).toBe(false);
		expect(
			(await limited.request('/hook', { method: 'POST', headers, body: encode('123') })).status
		).toBe(200);
	});

	it('are cut off at the limit of PHP, which would drop the fields of a form', async () => {
		const { submit } = await serve(
			files,
			{},
			{ php: ['-d', 'post_max_size=1K', '-d', 'display_errors=0'] }
		);
		expect((await submit('/hook', { a: 'x'.repeat(2000) })).status).toBe(413);
		expect((await submit('/hook', { a: 'x' })).status).toBe(200);
	});
});

describe('an endpoint at the address of a page', () => {
	const files = {
		'about/+page.svelte': '',
		'about/+server.php': echo,
		'form/+page.svelte': '',
		'form/+page.server.php': handlers("function action_default() { return ['form' => 1]; }"),
		'form/+server.php': echo,
		'live/[id]/+page.svelte': '',
		'live/[id]/+server.php': echo
	};
	const pages = {
		'/about': { prerendered: ['/about'] },
		'/form': { prerendered: ['/form'] },
		'/live/[id]': {}
	};

	it('answers what the page does not, by the Accept header', async () => {
		const { ask, request } = await serve(files, pages);
		for (const [accept, isPage] of [
			['application/json', false],
			['text/html', true],
			['*/*', false],
			['text/html;q=0.4, application/json;q=0.9', false],
			['application/json;q=0.4, text/html;q=0.9', true],
			['text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', true],
			['TEXT/HTML', true],
			['text/html;q=0', false],
			['text/html;q=0, application/json;q=0.5', false],
			['image/png', false]
		] as const) {
			for (const address of ['/about', '/about/', '/live/7']) {
				const { status, headers, text } = await ask(address, { headers: { accept } });
				const name = `${address} ${accept}`;
				expect([status, headers.get('vary')], name).toEqual([200, 'Accept']);
				expect(text.includes('<!doctype html>'), name).toBe(isPage);
				expect(headers.get('content-type'), name).toMatch(isPage ? /^text\/html/ : /json$/);
			}
		}
		const head = await request('/about', {
			method: 'HEAD',
			headers: { accept: 'application/json' }
		});
		expect([head.status, head.headers.get('content-type')]).toEqual([200, 'application/json']);
	});

	it('still depends on the Accept header when it names others', async () => {
		const { ask } = await serve(
			{
				'about/+page.svelte': '',
				'about/+server.php': handlers(
					"function GET() { return ['body' => [], 'headers' => ['Vary' => 'Accept-Language']]; }"
				)
			},
			{ '/about': { prerendered: ['/about'] } }
		);
		const { headers } = await ask('/about', { headers: { accept: 'application/json' } });
		expect(headers.get('vary')).toBe('Accept, Accept-Language');
	});

	it('shares POST with the actions of the page', async () => {
		const { submit, ask } = await serve(files, pages);
		// `use:enhance` marks what is for the page.
		expect(JSON.parse((await submit('/form', {}, { enhance: true })).text)).toMatchObject({
			type: 'success',
			data: '[{"form":1},1]'
		});
		const json = await submit('/form', { a: '1' }, { headers: { accept: 'application/json' } });
		expect(JSON.parse(json.text)).toEqual({ raw: 'a=1' });
		expect((await submit('/form', { a: '1' })).text).toContain('form: {"form":1}');
		// Only the endpoint knows these.
		expect(
			(await ask('/form', { method: 'DELETE', headers: { accept: 'text/html' } })).status
		).toBe(204);
		expect((await ask('/form', { method: 'PUT', headers: { accept: 'text/html' } })).status).toBe(
			405
		);
	});

	it('keeps the page private to itself', async () => {
		const { ask } = await serve(files, pages);
		for (const address of ['/about/_page.php', '/about/_PAGE.php', '/form/_page.php']) {
			expect((await ask(address)).status, address).toBe(403);
		}
	});

	it('does the same in js-ssr mode, where Node answers for the page', async () => {
		const { json, submit } = await serve(
			files,
			{ '/about': {}, '/form': {}, '/live/[id]': {} },
			{ mode: 'js-ssr' }
		);
		const html = { headers: { accept: 'text/html' } };
		const jsonOnly = { headers: { accept: 'application/json' } };
		for (const address of ['/about', '/live/7']) {
			expect(await json(address, html), address).toMatchObject({ node: address });
			expect(await json(address, jsonOnly), address).toEqual({ method: 'GET' });
		}
		expect(JSON.parse((await submit('/form', {}, { enhance: true })).text)).toMatchObject({
			node: '/form',
			method: 'POST'
		});
	});
});

describe('PHP and JavaScript endpoints at the same address', () => {
	it('are settled by the mode', async () => {
		const files = { 'api/+server.php': echo, 'api/+server.ts': 'export const GET = () => {}' };
		const pages = { '/api': {} };
		const { json, notes } = await serve(files, pages);
		expect(await json('/api')).toEqual({ method: 'GET' });
		expect(notes).toContain(
			'Mode php-static: Precedence -> Using /api/+server.php, ignoring /api/+server.ts'
		);

		const ssr = await serve(files, pages, { mode: 'js-ssr' });
		expect(await ssr.json('/api')).toMatchObject({ node: '/api' });
		expect(ssr.notes).toContain(
			'Mode js-ssr: Precedence -> Using /api/+server.ts, ignoring /api/+server.php'
		);
	});

	it('does not replace what SvelteKit answered at build time', async () => {
		const { ask, warnings } = await serve(
			{ 'feed.xml/+server.php': echo },
			{},
			{ answers: { '/feed.xml': '<feed/>' } }
		);
		expect((await ask('/feed.xml')).text).toBe('<feed/>');
		expect(warnings.join()).toContain('/feed.xml/+server.php does not run');
	});

	it('stops the build when two PHP files have one address, or a name that hides other files', async () => {
		await expect(
			build({ '(a)/api/+server.php': echo, '(b)/api/+server.php': echo })
		).rejects.toThrow('have the same address, /api');
		for (const route of [
			'_app/x',
			'_runtime',
			'server',
			'api/_protected',
			'data.server.js',
			'x/index.php'
		]) {
			await expect(build({ [`${route}/+server.php`]: echo }), route).rejects.toThrow(`/${route}`);
		}
		await build({ 'api/server/+server.php': echo, '.well-known/x/+server.php': echo });
	});
});

describe('names of PHP files in the output', () => {
	it('are different for files whose routes look alike', async () => {
		const answer = (text: string) => handlers(`function GET() { return ['body' => '${text}']; }`);
		const { ask } = await serve({
			'a/b/+server.php': answer('a/b'),
			'a__b/+server.php': answer('a__b'),
			'A/B2/+server.php': answer('A/B2'),
			'.well-known/thing/+server.php': answer('well-known')
		});
		for (const address of ['/a/b', '/a__b', '/A/B2']) {
			expect((await ask(address)).text, address).toBe(address.slice(1));
		}
		expect((await ask('/.well-known/thing')).text).toBe('well-known');
	});

	it('are different for file systems that ignore letter case', async () => {
		const { root } = fixture();
		mkdirSync(path.join(root, 'blog'));
		for (const folder of ['blog', 'Blog']) {
			mkdirSync(path.join(root, folder), { recursive: true });
			writeFileSync(path.join(root, folder, '+server.php'), echo);
		}
		const files = new Map(['blog', 'Blog'].map((folder) => [folder, ['+server.php']]));
		const { php } = await readServerFiles(root, files, 'php-static');
		const names = [...php.values()].map(({ copy }) => copy);
		expect(names).toEqual(['blog___server.php', 'Blog___server_2.php']);
	});
});
