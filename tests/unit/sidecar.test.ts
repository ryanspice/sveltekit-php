import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { connect } from 'node:net';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { nodeHandler, writeSidecar } from '../../adapter/src/build/sidecar.ts';
import type { Builder } from '../../adapter/src/types.ts';
import { fixture, port, start } from '../helpers/runtime-security.ts';

/** Stands in for SvelteKit's part of the server. What happens in it shows in files. */
const APP = `import { writeFileSync } from 'node:fs';
const mark = (name, text = 'yes') => writeFileSync(new URL('./' + name + '.marker', import.meta.url), text);
let read;
const answers = {
	missing: () => new Response(null, { status: 204 }),
	cookies: () => new Response('ok', { headers: [['set-cookie', 'a=1'], ['set-cookie', 'b=2; Path=/']] }),
	file: async () => new Response(await read('asset.txt')),
	delay: async () => {
		await new Promise((resolve) => setTimeout(resolve, 6000));
		return new Response('finished');
	},
	fail: () => { throw new Error('secret detail'); },
	wait: (request) => new Promise(() => request.signal.addEventListener('abort', () => mark('aborted'))),
	break: () => new Response(new ReadableStream({
		start: (controller) => controller.enqueue(new TextEncoder().encode('first part')),
		async pull(controller) {
			await new Promise((resolve) => setTimeout(resolve, 100));
			controller.error(new Error('broken stream'));
		}
	})),
	large() {
		let count = 0;
		return new Response(new ReadableStream({
			pull(controller) {
				controller.enqueue(new Uint8Array(65536));
				if (++count === 2000) controller.close();
			},
			cancel: () => mark('cancelled', String(count))
		}));
	}
};
export const server = {
	init: async (options) => void (read = options.read),
	respond: async (request, { getClientAddress }) => {
		const url = new URL(request.url);
		const answer = answers[url.pathname.split('/').at(-1)];
		if (answer) return answer(request);
		const body = await request.text();
		mark('dispatched', request.method);
		return Response.json({
			url: request.url, method: request.method, body, address: getClientAddress(),
			headers: Object.fromEntries(request.headers)
		});
	}
};
`;

async function files(paths = {}) {
	const owned = fixture();
	const put = (name: string, text: string) => writeFileSync(path.join(owned.root, name), text);
	put('package.json', '{"type":"module"}');
	put('instance.js', APP);
	put('asset.txt', 'from a file');
	put('handler.mjs', await nodeHandler({ base: '', origin: '', ...paths }, true));
	const marker = (name: string) => {
		const file = path.join(owned.root, `${name}.marker`);
		return existsSync(file) ? readFileSync(file, 'utf8') : null;
	};
	return { ...owned, marker };
}

async function run(
	env: NodeJS.ProcessEnv = {},
	paths: Partial<Parameters<typeof nodeHandler>[0]> = {}
) {
	const site = await files(paths);
	const origin = `http://127.0.0.1:${await port()}`;
	const child = await start(site, process.execPath, ['handler.mjs'], origin, {
		PORT: origin.split(':').at(-1),
		...env
	});
	let log = '';
	child.stderr!.on('data', (data) => (log += data));
	const json = async (address: string, init?: RequestInit) =>
		(await fetch(origin + address, init)).json();
	return { ...site, origin, json, log: () => log };
}

/** Send a request that `fetch` would tidy up or refuse, and read the answer up to its end or `last`. */
const sendRaw = (origin: string, text: string, last?: string) =>
	new Promise<string>((resolve, reject) => {
		let answer = '';
		const socket = connect(Number(new URL(origin).port), '127.0.0.1', () => socket.write(text));
		socket
			.setEncoding('utf8')
			.on('data', (part) => {
				answer += part;
				if (last && answer.endsWith(last)) socket.end();
			})
			.on('close', () => resolve(answer))
			.on('error', reject);
	});

describe('the settings of the Node server', () => {
	it.each([
		['PORT', ['x', '-1', '1.5', '65536']],
		['SK_BODY_SIZE_LIMIT', ['0', '1.5', '10M']],
		['SK_XFF_DEPTH', ['0', '1.5', 'x']],
		[
			'SK_ORIGIN',
			[
				'app.example',
				'ftp://app.example',
				'https://app.example/path',
				'https://user@app.example',
				'https://app.example/?a=1',
				'https://app.example/#a',
				'https://a.example, https://b.example'
			]
		]
	])('stop it from starting when %s makes no sense', async (name, values) => {
		const { root } = await files();
		for (const value of values) {
			const { status, stderr } = spawnSync(process.execPath, ['handler.mjs'], {
				cwd: root,
				env: { ...process.env, PORT: '0', SK_ORIGIN: '', SK_SIDECAR_HOST: '', [name]: value },
				encoding: 'utf8',
				timeout: 30_000
			});
			expect([status, stderr.includes(`Invalid ${name}`)], value).toEqual([1, true]);
		}
	});

	it('come from the config of SvelteKit where the host has none', async () => {
		const origin = 'https://built.example';
		const built = await run({}, { origin });
		expect((await built.json('/route')).url).toBe('https://built.example/route');
		const set = await run({ SK_ORIGIN: 'https://host.example' }, { origin });
		expect((await set.json('/route')).url).toBe('https://host.example/route');
	});
});

describe('a request to the Node server', () => {
	it('has the base path, which a proxy may have taken off', async () => {
		const { origin, json } = await run({}, { base: '/base' });
		for (const [address, full] of [
			['/route?a=1', '/base/route?a=1'],
			['/base/route?a=1', '/base/route?a=1'],
			['/base', '/base'],
			['/', '/base/'],
			['/basement', '/base/basement']
		]) {
			expect((await json(address)).url, address).toBe(origin + full);
		}
		for (const address of ['/__health', '/base/__health', '/__ready?x', '/base/__ready']) {
			expect(await json(address), address).toMatchObject({ ok: true, mode: 'js-ssr' });
		}
		expect((await json('/other/__health')).url).toBe(`${origin}/base/other/__health`);
	});

	it('is refused when its address could lead to another host', async () => {
		const { origin, marker } = await run();
		for (const address of [
			'//attacker.example/x',
			'/\\attacker.example',
			'http://attacker.example/x',
			'*'
		]) {
			const answer = await sendRaw(
				origin,
				`GET ${address} HTTP/1.1\r\nHost: app.example\r\nConnection: close\r\n\r\n`
			);
			expect(answer, address).toMatch(/^HTTP\/1\.1 400 [^]+Bad Request/);
		}
		expect(marker('dispatched')).toBe(null);
	});

	it('is refused when SvelteKit cannot have its method, and the log stays empty', async () => {
		const { origin, marker, log } = await run();
		const answer = await sendRaw(
			origin,
			'TRACE / HTTP/1.1\r\nHost: app.example\r\nConnection: close\r\n\r\n'
		);
		expect(answer).toMatch(/^HTTP\/1\.1 400 [^]+Bad Request/);
		expect([marker('dispatched'), log()]).toEqual([null, '']);
	});

	it('only keeps what a trusted proxy says about the visitor', async () => {
		const headers = {
			Forwarded: 'for=203.0.113.1',
			'X-Forwarded-Prefix': '/x',
			'X-Forwarded-For': '203.0.113.1',
			'X-Other': 'stays'
		};
		const direct = await run({ SK_ORIGIN: 'https://app.example' });
		const answer = await direct.json('/', { headers });
		expect(answer.address).toBe('127.0.0.1');
		expect(answer.headers).toMatchObject({ host: 'app.example', 'x-other': 'stays' });
		expect(Object.keys(answer.headers).filter((name) => name.includes('forwarded'))).toEqual([]);

		// The same address, as sockets for both versions of IP write it.
		const proxied = await run({
			SK_SIDECAR_HOST: '::ffff:127.0.0.1',
			SK_ORIGIN: 'https://app.example',
			SK_TRUSTED_PROXY_HEADERS: 'true'
		});
		const trusted = await proxied.json('/', { headers });
		expect(trusted.address).toBe('203.0.113.1');
		expect(trusted.headers).toMatchObject({ 'x-forwarded-prefix': '/x' });
		const unknown = await proxied.json('/', { headers: { 'X-Forwarded-For': 'unknown' } });
		expect(unknown.address).toMatch(/127\.0\.0\.1$/);
	});

	it('for the data of a page is a GET even when it is a HEAD', async () => {
		const { origin, marker } = await run();
		const response = await fetch(`${origin}/page/__data.json`, { method: 'HEAD' });
		expect([response.status, await response.text()]).toEqual([200, '']);
		expect(Number(response.headers.get('content-length') ?? 0)).toBe(0);
		expect(marker('dispatched')).toBe('GET');
	});

	it('gets its answer when its body is too large, before and after sending all of it', async () => {
		const { origin, marker } = await run({ SK_BODY_SIZE_LIMIT: '4' });
		const head = 'POST / HTTP/1.1\r\nHost: app.example\r\n';
		const parts = `${head}Transfer-Encoding: chunked\r\n\r\n`;
		const text = 'Payload Too Large';
		const refused = /^HTTP\/1\.1 413 [^]+\r\n\r\nPayload Too Large$/;
		expect(await sendRaw(origin, `${parts}5\r\n12345\r\n`, text)).toMatch(refused);

		const large = 'a'.repeat(4_000_000);
		const size = `Content-Length: ${large.length}\r\nConnection: close\r\n\r\n`;
		expect(await sendRaw(origin, head + size + large)).toMatch(refused);
		expect(marker('dispatched')).toBe(null);

		// The connection can take another request afterwards.
		const body = `${large.length.toString(16)}\r\n${large}\r\n0\r\n\r\n`;
		const next = 'GET /route HTTP/1.1\r\nHost: app.example\r\nConnection: close\r\n\r\n';
		const both = /^HTTP\/1\.1 413 [^]+\r\n\r\nPayload Too LargeHTTP\/1\.1 200 /;
		expect(await sendRaw(origin, parts + body + next)).toMatch(both);
	});

	it('is over when the rest of such a body stops coming, but not when it is slow', async () => {
		const { origin, json, log } = await run({ SK_BODY_SIZE_LIMIT: '4' });
		/** Sends this many of the seven parts of the body, one every second. */
		const send = (count: number) =>
			new Promise<{ answer: string; seconds: number }>((resolve, reject) => {
				const started = performance.now();
				let answer = '';
				const socket = connect(Number(new URL(origin).port), '127.0.0.1', async () => {
					const head = 'POST / HTTP/1.1\r\nHost: app.example\r\nConnection: close\r\n';
					socket.write(`${head}Content-Length: 35\r\n\r\n`);
					for (let i = 0; i < count; i++) {
						if (i) await new Promise((next) => setTimeout(next, 1000));
						socket.write('12345');
					}
				});
				socket
					.on('data', (part) => (answer += part))
					.on('close', () => resolve({ answer, seconds: (performance.now() - started) / 1000 }))
					.on('error', reject);
			});
		// The drain timeout belongs to the rejected request, even if Node has already
		// dispatched a second request on the same socket.
		const head = 'POST / HTTP/1.1\r\nHost: app.example\r\n';
		const fixed = head + 'Content-Length: 5\r\n\r\n12345';
		const chunked = head + 'Transfer-Encoding: chunked\r\n\r\n5\r\n12345\r\n0\r\n\r\n';
		const next = 'GET /delay HTTP/1.1\r\nHost: app.example\r\nConnection: close\r\n\r\n';
		const [stopped, slow, afterFixed, afterChunked, stalled] = await Promise.all([
			send(1),
			send(7),
			sendRaw(origin, fixed + next),
			sendRaw(origin, chunked + next),
			sendRaw(origin, fixed + head + 'Content-Length: 35\r\n\r\n12345')
		]);
		for (const answer of [afterFixed, afterChunked]) {
			expect(answer).toMatch(/Payload Too LargeHTTP\/1\.1 200 [^]+finished/);
		}
		expect(stalled.match(/HTTP\/1\.1 413/g)).toHaveLength(2);
		for (const { answer } of [stopped, slow]) {
			expect(answer).toMatch(/^HTTP\/1\.1 413 [^]+\r\n\r\nPayload Too Large$/);
		}
		expect(stopped.seconds).toBeGreaterThan(4.5);
		expect(slow.seconds).toBeGreaterThan(5.5);
		expect((await json('/', { method: 'POST', body: '1' })).body).toBe('1');
		expect(log()).toBe('');
	});

	it('does not reach the app when its body breaks off', async () => {
		const { origin, marker, json, log } = await run();
		await new Promise<void>((resolve) => {
			const socket = connect(Number(new URL(origin).port), '127.0.0.1', () => {
				socket.write('POST / HTTP/1.1\r\nHost: app.example\r\nContent-Length: 10\r\n\r\n12345');
				setTimeout(() => socket.destroy(), 100);
			});
			socket.on('close', () => resolve());
		});
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect([marker('dispatched'), log()]).toEqual([null, '']);
		expect((await json('/', { method: 'POST', body: '1' })).body).toBe('1');
	});
});

describe('an answer of the Node server', () => {
	it('has every cookie, and no body where there is none', async () => {
		const { origin } = await run();
		const cookies = await fetch(`${origin}/cookies`);
		expect(cookies.headers.getSetCookie()).toEqual(['a=1', 'b=2; Path=/']);
		const missing = await fetch(`${origin}/missing`);
		expect([missing.status, await missing.text()]).toEqual([204, '']);
		expect(await (await fetch(`${origin}/file`)).text()).toBe('from a file');
	});

	it('is not computed any further when nobody wants it', async () => {
		const { origin, marker, log } = await run();
		const left = new AbortController();
		const waiting = fetch(`${origin}/wait`, { signal: left.signal }).catch(() => 'left');
		await new Promise((resolve) => setTimeout(resolve, 100));
		left.abort();
		expect(await waiting).toBe('left');
		await vi.waitFor(() => expect(marker('aborted')).toBe('yes'));

		await fetch(`${origin}/large`, { method: 'HEAD' });
		await vi.waitFor(() => expect(marker('cancelled')).not.toBe(null));
		expect(Number(marker('cancelled'))).toBeLessThan(5);

		// This visitor reads nothing for a while, and then leaves.
		await new Promise<void>((resolve, reject) => {
			const request = http.get(`${origin}/large`, (response) => {
				response.pause();
				setTimeout(() => response.destroy(), 300);
				response.on('close', () => resolve());
			});
			request.on('error', reject);
		});
		await vi.waitFor(() => expect(Number(marker('cancelled'))).toBeGreaterThan(5));
		expect(Number(marker('cancelled'))).toBeLessThan(1500);
		expect(log()).not.toContain('MaxListenersExceededWarning');
	});

	it('does not tell what went wrong, but the log does', async () => {
		const { origin, json, log } = await run();
		const failed = await fetch(`${origin}/fail`);
		expect([failed.status, await failed.text()]).toEqual([500, 'Internal Server Error']);
		await vi.waitFor(() => expect(log()).toContain('secret detail'));

		// It is too late for another status here, so the connection ends.
		const broken = await fetch(`${origin}/break`);
		expect(broken.status).toBe(200);
		await expect(broken.text()).rejects.toThrow();
		await vi.waitFor(() => expect(log()).toContain('broken stream'));
		expect((await json('/route')).url).toBe(`${origin}/route`);
	});
});

describe('instrumentation', () => {
	it('starts before the server, with what SvelteKit has to set up for it', async () => {
		const write = async (initializer?: string) => {
			const { root } = fixture();
			const instrument = vi.fn();
			const builder = {
				mkdirp() {},
				writeServer() {},
				generateServerInstance() {},
				hasServerInstrumentationFile: () => true,
				instrument,
				...(initializer && { createInstrumentationInitializer: () => initializer })
			};
			await writeSidecar(builder as unknown as Builder, root, { base: '', origin: '' });
			const [options] = instrument.mock.calls[0];
			return { ...options, entrypoint: path.relative(root, options.entrypoint) };
		};
		expect(await write()).not.toHaveProperty('initializer');
		expect(await write('setup();')).toMatchObject({
			entrypoint: 'handler.mjs',
			initializer: 'setup();'
		});
	});
});
