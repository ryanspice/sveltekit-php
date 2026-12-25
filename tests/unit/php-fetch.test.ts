import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { transports } from '../helpers/php-curl.ts';
import { serve } from '../helpers/php-site.ts';

/** `?url=…&method=…` makes the endpoint fetch that, and tell what it got. */
const files = {
	'fetch/+server.php': `<?php
function GET(array $event) {
	$query = $event['query'];
	$options = array_filter(['method' => $query['method'] ?? null, 'body' => isset($query['json']) ? ['a' => 1] : ($query['body'] ?? null), 'headers' => ['X-One' => '1', 'X-Two: 2']]);
	$response = ($event['fetch'])($query['url'], $options);
	return ['body' => [
		'ok' => $response->ok(),
		'status' => $response->status(),
		'text' => $response->text(),
		'json' => $response->json(),
		'headers' => $response->headers()
	]];
}
`,
	'own/+server.php': "<?php function GET() { return ['body' => ['own' => true]]; }"
};

let server: Server;
let remote = '';
beforeAll(async () => {
	server = createServer((request, response) => {
		if (request.url === '/slow') return;
		const chunks: Buffer[] = [];
		request.on('data', (chunk) => chunks.push(chunk));
		request.on('end', () => {
			const location = { '/moved': '/x', '/away': 'file:///etc/passwd' }[request.url!] ?? '';
			response.writeHead(location ? 302 : 201, {
				'Content-Type': 'application/json',
				...(location && { Location: location })
			});
			const { method, url, headers } = request;
			const [one, two, type] = ['x-one', 'x-two', 'content-type'].map((name) => headers[name]);
			const body = Buffer.concat(chunks).toString();
			response.end(JSON.stringify({ method, url, one, two, type, body }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	remote = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
	server.closeAllConnections();
	server.close();
});

async function start(php: string[], env: NodeJS.ProcessEnv = {}) {
	const { json, origin } = await serve(files, {}, { env, php });
	const get = (url: string, more: Record<string, string> = {}) =>
		json('/fetch?' + new URLSearchParams({ url, ...more }));
	return { get, origin };
}

describe.each(Object.entries(transports))('sk_fetch with %s', (_, php) => {
	it('sends a request and returns the answer, whatever its status', async () => {
		const { get } = await start(php);
		const answer = await get(`${remote}/x?y=1`, { method: 'post', body: 'data' });
		expect(answer).toMatchObject({
			ok: true,
			status: 201,
			json: { method: 'POST', url: '/x?y=1', one: '1', two: '2', body: 'data' }
		});
		expect(answer.headers).toContain('Content-Type: application/json');
		const sent = await get(remote, { method: 'POST', json: '1' });
		expect(sent.json).toMatchObject({ type: 'application/json', body: '{"a":1}' });
		// A redirect could lead to a place that the app would not ask by itself.
		for (const address of ['/moved', '/away']) {
			const moved = await get(remote + address);
			expect([moved.status, moved.ok, moved.json.url]).toEqual([302, false, address]);
		}
	});

	it('only opens addresses on the web', async () => {
		const { get } = await start(php);
		for (const url of [
			'router.php',
			'./router.php',
			'file:///etc/passwd',
			'php://filter/read=convert.base64-encode/resource=router.php',
			'data:text/plain,hello',
			'phar://x.phar',
			'ftp://127.0.0.1/x',
			'//127.0.0.1/x',
			' http://127.0.0.1/'
		]) {
			expect(await get(url), url).toEqual({
				ok: false,
				status: 0,
				text: '',
				json: null,
				headers: ['x-sveltekit-php-fetch-error: unsupported-url']
			});
		}
	});

	it('reaches the site itself by a path, but only at the origin that was configured', async () => {
		// PHP's own server answers one request at a time, so another server stands in for the site.
		const configured = await start(php, { SK_ORIGIN: remote });
		expect(await configured.get('/own?a=1')).toMatchObject({ json: { url: '/own?a=1' } });
		const { get } = await start(php, { SK_ORIGIN: '' });
		expect((await get('/own')).headers).toEqual(['x-sveltekit-php-fetch-error: unsupported-url']);
	});

	it('gives up in time, without telling the visitor why', async () => {
		const { get } = await start(php, { SK_FETCH_TIMEOUT_MS: '200' });
		const started = Date.now();
		const slow = await get(`${remote}/slow`);
		expect(Date.now() - started).toBeLessThan(3000);
		const closed = await get('http://127.0.0.1:1/secret-path');
		for (const { status, headers } of [slow, closed]) {
			expect(status).toBe(0);
			expect(headers).toEqual([
				expect.stringMatching(/^x-sveltekit-php-fetch-error: transport-(?:failed|unavailable)$/)
			]);
		}
	});
});
