import { describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fixture, start, port } from '../helpers/runtime-security';
import { nodeHandler } from '../../adapter/src/build/sidecar.ts';

/** An entry that passes every request on to Node. */
function installProxy(root: string) {
	mkdirSync(root);
	cpSync('adapter/src/runtime/php', path.join(root, '_runtime'), { recursive: true });
	writeFileSync(
		path.join(root, 'index.php'),
		"<?php require __DIR__ . '/_runtime/proxy.php'; sk_proxy('');"
	);
}

describe('private sidecar request boundary', () => {
	async function sidecarFixture(env: NodeJS.ProcessEnv = {}) {
		const f = fixture();
		writeFileSync(path.join(f.root, 'package.json'), '{"type":"module"}');
		writeFileSync(
			path.join(f.root, 'instance.js'),
			`import { appendFileSync } from 'node:fs';
export const server = { init: async () => {}, respond: async (request, options) => {
appendFileSync(new URL('./dispatched.marker', import.meta.url), 'executed');
return Response.json({ url: request.url, address: options.getClientAddress(), body: await request.text(), forwarded: request.headers.get('x-forwarded-host'), tag: request.headers.get('if-none-match') }, { headers: { 'Keep-Alive': 'timeout=99', 'X-App': '1' } });
} };`
		);
		writeFileSync(
			path.join(f.root, 'handler.mjs'),
			await nodeHandler({ base: '', origin: '' }, true)
		);
		const origin = `http://127.0.0.1:${await port()}`;
		await start(f, process.execPath, ['handler.mjs'], origin, {
			PORT: origin.split(':').at(-1),
			...env
		});
		return { ...f, origin };
	}
	it('rejects non-loopback startup without a configured canonical origin', async () => {
		await expect(sidecarFixture({ SK_SIDECAR_HOST: '0.0.0.0' })).rejects.toThrow(
			'SK_ORIGIN is required'
		);
	}, 15000);
	it('ignores spoofed forwarding by default and uses a configured public origin', async () => {
		const f = await sidecarFixture({ SK_ORIGIN: 'https://app.example' });
		const response = await fetch(f.origin + '/route', {
			headers: {
				'X-Forwarded-Host': 'attacker.example',
				'X-Forwarded-Proto': 'https',
				'X-Forwarded-For': '203.0.113.1'
			}
		});
		const data = await response.json();
		expect(data.url).toBe('https://app.example/route');
		expect(data.address).toBe('127.0.0.1');
		expect(data.forwarded).toBe(null);
	}, 15000);
	it('requires both opt-in and an allowed proxy address, parsing client IPs from the trusted depth', async () => {
		const f = await sidecarFixture({ SK_TRUSTED_PROXY_HEADERS: 'true', SK_XFF_DEPTH: '2' });
		const response = await fetch(f.origin + '/route', {
			headers: {
				'X-Forwarded-Host': 'app.example',
				'X-Forwarded-Proto': 'https',
				'X-Forwarded-For': '203.0.113.8, 198.51.100.2, 127.0.0.2'
			}
		});
		const data = await response.json();
		expect(data.url).toBe('https://app.example/route');
		expect(data.address).toBe('198.51.100.2');
	}, 15000);
	it('ignores forwarding from an address absent from the explicit proxy allowlist', async () => {
		const f = await sidecarFixture({
			SK_TRUSTED_PROXY_HEADERS: 'true',
			SK_TRUSTED_PROXY_IPS: '192.0.2.1'
		});
		const response = await fetch(f.origin + '/route', {
			headers: { 'X-Forwarded-Host': 'attacker.example', 'X-Forwarded-Proto': 'https' }
		});
		expect((await response.json()).url).toBe(f.origin + '/route');
	}, 15000);
	it('preserves the configured public origin through PHP while replacing spoofed forwarding', async () => {
		const f = await sidecarFixture({ SK_ORIGIN: 'https://public.example' });
		const publicRoot = path.join(f.root, 'public');
		installProxy(publicRoot);
		const phpOrigin = `http://127.0.0.1:${await port()}`;
		await start(
			f,
			'php',
			['-n', '-S', phpOrigin.slice(7), '-t', publicRoot, path.join(publicRoot, 'index.php')],
			phpOrigin,
			{ PHP_SIDECAR_URL: f.origin, SK_ORIGIN: 'https://public.example' }
		);
		const response = await fetch(phpOrigin + '/live', {
			method: 'POST',
			headers: {
				Origin: 'https://public.example',
				'X-Forwarded-Host': 'attacker.example',
				'X-Forwarded-For': '203.0.113.1',
				'If-None-Match': '"page-gzip"'
			},
			body: 'proxy-body'
		});
		expect(response.status).toBe(200);
		const data = await response.json();
		expect(data.url).toBe('https://public.example/live');
		expect(data.body).toBe('proxy-body');
		expect(data.address).toBe('127.0.0.1');
		expect(data.tag).toBe('"page"');
		// What is about the connection between the two servers stays there.
		expect([response.headers.get('x-app'), response.headers.get('keep-alive')]).toEqual([
			'1',
			null
		]);
	}, 15000);
	it('only passes requests on to this machine, unless that is allowed', async () => {
		const f = fixture();
		const publicRoot = path.join(f.root, 'public');
		installProxy(publicRoot);
		const phpOrigin = `http://127.0.0.1:${await port()}`;
		await start(
			f,
			'php',
			['-n', '-S', phpOrigin.slice(7), '-t', publicRoot, path.join(publicRoot, 'index.php')],
			phpOrigin,
			{ PHP_SIDECAR_URL: 'http://192.0.2.1:3000', PROXY_TIMEOUT_MS: '100' }
		);
		const response = await fetch(phpOrigin + '/live');
		expect([response.status, await response.text()]).toEqual([
			500,
			'Configuration Error: Invalid sidecar origin'
		]);
	}, 15000);
	it('refuses Host-only origin on the PHP proxy when SK_ORIGIN is unset', async () => {
		const f = await sidecarFixture({ SK_ORIGIN: 'https://public.example' });
		const publicRoot = path.join(f.root, 'public');
		installProxy(publicRoot);
		const phpOrigin = `http://127.0.0.1:${await port()}`;
		await start(
			f,
			'php',
			['-n', '-S', phpOrigin.slice(7), '-t', publicRoot, path.join(publicRoot, 'index.php')],
			phpOrigin,
			{ PHP_SIDECAR_URL: f.origin }
		);
		const rejected = await fetch(phpOrigin + '/live', {
			method: 'POST',
			headers: { Origin: phpOrigin },
			body: 'x=1'
		});
		expect(rejected.status).toBe(400);
		expect(existsSync(path.join(f.root, 'dispatched.marker'))).toBe(false);
	}, 15000);
	it('rejects cross-site state-changing origins on the PHP proxy before forwarding', async () => {
		const f = await sidecarFixture({ SK_ORIGIN: 'https://public.example' });
		const publicRoot = path.join(f.root, 'public');
		installProxy(publicRoot);
		const phpOrigin = `http://127.0.0.1:${await port()}`;
		await start(
			f,
			'php',
			['-n', '-S', phpOrigin.slice(7), '-t', publicRoot, path.join(publicRoot, 'index.php')],
			phpOrigin,
			{ PHP_SIDECAR_URL: f.origin, SK_ORIGIN: 'https://public.example' }
		);
		for (const method of ['POST', 'PUT', 'DELETE'] as const) {
			const rejected = await fetch(phpOrigin + '/live', {
				method,
				headers: { Origin: 'https://attacker.example' },
				body: 'x=1'
			});
			expect(rejected.status, method).toBe(403);
		}
		expect(existsSync(path.join(f.root, 'dispatched.marker'))).toBe(false);
		const getResponse = await fetch(phpOrigin + '/live');
		expect(getResponse.status).toBe(200);
	}, 15000);
	it('rejects oversized declared and streamed bodies before dispatch', async () => {
		const f = await sidecarFixture({ SK_BODY_SIZE_LIMIT: '4' });
		const declared = await fetch(f.origin + '/route', { method: 'POST', body: '12345' });
		expect(declared.status).toBe(413);
		const streamed = await fetch(f.origin + '/route', {
			method: 'POST',
			body: new ReadableStream({
				start(controller) {
					controller.enqueue(new TextEncoder().encode('12345'));
					controller.close();
				}
			}),
			duplex: 'half'
		} as RequestInit);
		expect(streamed.status).toBe(413);
		expect(existsSync(path.join(f.root, 'dispatched.marker'))).toBe(false);
		const accepted = await fetch(f.origin + '/route', { method: 'POST', body: '1234' });
		expect(accepted.status).toBe(200);
		expect((await accepted.json()).body).toBe('1234');
	}, 15000);
});
