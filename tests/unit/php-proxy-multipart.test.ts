import { describe, expect, it } from 'vitest';
import { request as httpRequest } from 'node:http';
import { cpSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { transports } from '../helpers/php-curl';
import { fixture, port, start } from '../helpers/runtime-security';

async function proxyFixture(
	base = '',
	transport = 'stream',
	ini: string[] = [],
	env: NodeJS.ProcessEnv = {},
	before = ''
) {
	const f = fixture();
	writeFileSync(
		path.join(f.root, 'capture.mjs'),
		`
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { appendFileSync } from 'node:fs';
createServer(async (req,res) => {
 if (req.url === '/__health') { res.end('ok'); return; }
 if (req.url === '/stall' || req.url === '/short' || req.url === '/empty') {
  res.setHeader('X-Upstream-Only', 'queued');
  res.setHeader('Connection', 'close');
  if (req.url === '/empty') { res.statusCode = 204; res.end(); return; }
  res.setHeader('Content-Length', '4');
  res.flushHeaders();
  if (req.url === '/short') { res.end(); return; }
  const timer = setTimeout(() => res.end('late'), 3500);
  res.on('close', () => clearTimeout(timer));
  return;
 }
 appendFileSync(new URL('./dispatched.marker', import.meta.url), 'executed');
 const request = new Request('http://capture.test'+req.url,{method:req.method,headers:req.headers,body:Readable.toWeb(req),duplex:'half'});
 try {
  const wire = Buffer.from(await request.clone().arrayBuffer()).toString('base64');
  let body;
  if (req.url.includes('/raw')) body = { raw:Buffer.from(await request.arrayBuffer()).toString('base64') };
  else { body=[]; for(const [name,value] of await request.formData()) body.push([name,typeof value==='string'?value:{filename:value.name,type:value.type,size:value.size,base64:Buffer.from(await value.arrayBuffer()).toString('base64')}]); }
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({body,wire,url:req.url,contentType:req.headers['content-type'],contentLength:req.headers['content-length'],origin:req.headers.origin,forwarded:req.rawHeaders.join('|').match(/x-forwarded-[^|]+[|][^|]+/gi)}));
 } catch(error) { res.statusCode=500;res.end(String(error)); }
}).listen(Number(process.env.PORT),'127.0.0.1');`
	);
	const upstream = `http://127.0.0.1:${await port()}`;
	await start(f, process.execPath, ['capture.mjs'], upstream, { PORT: upstream.split(':').at(-1) });
	cpSync('adapter/src/runtime/php', path.join(f.root, '_runtime'), { recursive: true });
	writeFileSync(
		path.join(f.root, 'index.php'),
		`<?php
header('X-Test-Transport: ' . (function_exists('curl_init') ? 'curl' : 'stream'));
require __DIR__ . '/_runtime/proxy.php';
${before}
sk_proxy('${base}');
`
	);
	const origin = `http://127.0.0.1:${await port()}`;
	const args = [
		'-n',
		'-d',
		'display_errors=0',
		...transports[transport],
		...ini.flatMap((value) => ['-d', value]),
		'-S',
		origin.slice(7),
		'-t',
		f.root,
		'index.php'
	];
	await start(f, 'php', args, origin, {
		PHP_SIDECAR_URL: upstream,
		SK_ORIGIN: origin,
		MAX_BODY_BYTES: '10485760',
		...env
	});
	return { ...f, origin, base, transport };
}

type Part = { name: string; value: string | Buffer; filename?: string; type?: string };
function multipart(parts: Part[], boundary = 'test-boundary', closing = true) {
	const chunks: Buffer[] = [];
	for (const part of parts) {
		chunks.push(
			Buffer.from(
				`--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"${part.filename !== undefined ? `; filename="${part.filename}"` : ''}\r\n${part.type ? `Content-Type: ${part.type}\r\n` : ''}\r\n`
			)
		);
		chunks.push(Buffer.from(part.value));
		chunks.push(Buffer.from('\r\n'));
	}
	if (closing) chunks.push(Buffer.from(`--${boundary}--\r\n`));
	return Buffer.concat(chunks);
}
async function post(
	f: Awaited<ReturnType<typeof proxyFixture>>,
	body: Buffer,
	contentType = 'multipart/form-data; boundary=test-boundary',
	route = '/upload'
) {
	return fetch(f.origin + f.base + route, {
		method: 'POST',
		headers: { 'Content-Type': contentType, Origin: f.origin },
		body: new Uint8Array(body)
	});
}

describe('PHP proxy path forwarding', () => {
	it('forwards a leading double slash to the sidecar as a single-slash path', async () => {
		const f = await proxyFixture();
		// POST with the canonical origin: the capture sidecar cannot build a Request for GET bodies.
		const response = await fetch(f.origin + '//probe/raw/x', {
			method: 'POST',
			headers: { 'Content-Type': 'text/plain', Origin: f.origin },
			body: 'probe'
		});
		const text = await response.text();
		expect(response.status, text).toBe(200);
		expect(JSON.parse(text).url).toBe('/probe/raw/x');
	});

	it.each(Object.keys(transports))(
		'replaces what the visitor says about the way of the request, with %s',
		async (transport) => {
			const f = await proxyFixture('/shop', transport);
			const response = await fetch(f.origin + '/shop/raw', {
				method: 'POST',
				headers: {
					Origin: f.origin,
					'X-Forwarded-For': '203.0.113.1',
					'X-Forwarded-Host': 'attacker.example',
					'X-Forwarded-Proto': 'https',
					'X-Forwarded-Port': '1'
				},
				body: 'probe'
			});
			expect((await response.json()).forwarded).toEqual([
				'X-Forwarded-For|127.0.0.1',
				'X-Forwarded-Proto|http',
				`X-Forwarded-Host|${f.origin.slice(7)}`,
				'X-Forwarded-Prefix|/shop'
			]);
		}
	);
});

describe('PHP proxy response failures', () => {
	it.each(Object.keys(transports))(
		'reports failures before the first byte over %s',
		async (transport) => {
			const f = await proxyFixture('', transport, [], { PROXY_TIMEOUT_MS: '500' });
			const stall = await fetch(f.origin + '/stall');
			expect(stall.status).toBe(504);
			expect(await stall.text()).toBe('Gateway Timeout');
			expect(stall.headers.get('x-upstream-only')).toBeNull();
			const short = await fetch(f.origin + '/short');
			expect(short.status).toBe(502);
			expect(short.headers.get('x-upstream-only')).toBeNull();
			expect(await short.text()).toContain('Bad Gateway');
			const empty = await fetch(f.origin + '/empty');
			expect(empty.headers.get('x-test-transport')).toBe(transport);
			expect([empty.status, await empty.text()]).toEqual([204, '']);
			expect((await fetch(f.origin + '/short', { method: 'HEAD' })).status).toBe(200);
			expect(await (await fetch(f.origin + '/__health')).text()).toBe('ok');
		}
	);
});

describe('PHP multipart proxy forwarding', () => {
	for (const transport of Object.keys(transports)) {
		for (const base of ['', '/sites/demo']) {
			it(`${transport} ${base || '/'} preserves parsed fields, nested arrays, binary uploads and empty filenames`, async () => {
				const f = await proxyFixture(base, transport);
				const bytes = Buffer.from([0, 255, 13, 10, 128, 1]);
				const response = await post(
					f,
					multipart([
						{ name: 'title', value: 'A title' },
						{ name: 'tags[]', value: 'one' },
						{ name: 'tags[]', value: 'two' },
						{ name: 'profile[name]', value: 'nested' },
						{
							name: 'uploads[docs][]',
							filename: 'binary.bin',
							type: 'application/octet-stream',
							value: bytes
						},
						{ name: 'uploads[docs][]', filename: 'other.txt', type: 'text/plain', value: 'text' },
						{ name: 'empty', filename: '', type: 'application/octet-stream', value: '' }
					])
				);
				expect(response.status, await response.clone().text()).toBe(200);
				expect(response.headers.get('x-test-transport')).toBe(transport);
				const data = await response.json();
				expect(data.url).toBe(base + '/upload');
				expect(data.origin).toBe(f.origin);
				expect(data.contentType).toMatch(/^multipart\/form-data; boundary=sk-proxy-/);
				expect(data.body).toContainEqual(['tags[]', 'one']);
				expect(data.body).toContainEqual(['tags[]', 'two']);
				expect(data.body).toContainEqual(['profile[name]', 'nested']);
				expect(data.body).toContainEqual([
					'uploads[docs][]',
					{
						filename: 'binary.bin',
						type: 'application/octet-stream',
						size: bytes.length,
						base64: bytes.toString('base64')
					}
				]);
				expect(data.body).toContainEqual([
					'empty',
					{ filename: '', type: 'application/octet-stream', size: 0, base64: '' }
				]);
			});
		}
	}
	it('forwards available raw multipart bytes unchanged when PHP parsing is disabled', async () => {
		const f = await proxyFixture('', 'stream', ['enable_post_data_reading=0']);
		const body = multipart([
			{ name: 'same', value: 'one' },
			{ name: 'same', value: 'two' }
		]);
		const response = await post(f, body, undefined, '/raw');
		expect(response.status).toBe(200);
		const data = await response.json();
		expect(data.body.raw).toBe(body.toString('base64'));
		expect(data.contentType).toBe('multipart/form-data; boundary=test-boundary');
		expect(Number(data.contentLength)).toBe(body.length);
	});
	it('keeps ordinary binary raw bodies byte exact', async () => {
		const f = await proxyFixture();
		const body = Buffer.from([0, 255, 1, 13, 10]);
		const response = await post(f, body, 'application/octet-stream', '/raw');
		expect((await response.json()).body.raw).toBe(body.toString('base64'));
	});
	it('parses supported INI size quantities without PHP 8.2 helpers', async () => {
		const f = await proxyFixture(
			'',
			'stream',
			[],
			{},
			`if ($_SERVER['REQUEST_URI'] === '/quantity') { header('Content-Type: application/json'); echo json_encode(array_map('sk_proxy_ini_bytes', ['0', '-1', '1K', '2M', '3G', '999999999999999999999G'])); exit; }`
		);
		const response = await fetch(f.origin + '/quantity');
		expect(await response.json()).toEqual([
			0,
			0,
			1024,
			2097152,
			3221225472,
			Number('9223372036854775807')
		]);
	});
	it('escapes parsed field and filename header parameters without changing file bytes', async () => {
		const before = `if (isset($_FILES['file'])) { $_POST["field\\"\\\\\\r\\nInjected"] = 'literal'; $_FILES['file']['name'] = "quote\\"slash\\\\\\r\\n.bin"; }`;
		const f = await proxyFixture('', 'stream', [], {}, before);
		const response = await post(
			f,
			multipart([
				{ name: 'file', filename: 'safe.bin', type: 'application/octet-stream', value: 'bytes' }
			])
		);
		expect(response.status, await response.clone().text()).toBe(200);
		const data = await response.json();
		// Multipart parsers may decode quoted parameter escapes. Assert the wire
		// framing directly so decoding cannot mask an injected header or boundary.
		const wire = Buffer.from(data.wire, 'base64').toString('utf8');
		expect(wire).toContain('name="field%22%5C%0D%0AInjected"\r\n\r\nliteral');
		expect(wire).toContain('filename="quote%22slash%5C%0D%0A.bin"\r\n');
		expect(data.body).toContainEqual([
			'file',
			expect.objectContaining({
				type: 'application/octet-stream',
				size: 5,
				base64: Buffer.from('bytes').toString('base64')
			})
		]);
	});
	for (const size of [8, 64]) {
		it(`bounds a ${size}-byte chunked body without Content-Length before upstream dispatch`, async () => {
			const f = await proxyFixture('', 'stream', [], { MAX_BODY_BYTES: '32' });
			const bytes = Buffer.alloc(size, 65);
			const response = await new Promise<{ status: number; body: string }>((resolve, reject) => {
				const request = httpRequest(
					f.origin + '/raw',
					{
						method: 'POST',
						headers: { 'Content-Type': 'application/octet-stream', Origin: f.origin }
					},
					(res) => {
						let body = '';
						res.setEncoding('utf8');
						res.on('data', (part) => {
							body += part;
						});
						res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
						res.on('error', reject);
					}
				);
				request.on('error', reject);
				request.write(bytes.subarray(0, size / 2));
				request.end(bytes.subarray(size / 2));
			});
			expect(response.status, response.body).toBe(size <= 32 ? 200 : 413);
			expect(existsSync(path.join(f.root, 'dispatched.marker'))).toBe(size <= 32);
			if (size <= 32) expect(JSON.parse(response.body).body.raw).toBe(bytes.toString('base64'));
		});
	}
	it('requires a known size only when PHP has already consumed the multipart body', async () => {
		const noLength = "unset($_SERVER['CONTENT_LENGTH']);";
		const body = multipart([{ name: 'name', value: 'demo' }]);
		const parsed = await proxyFixture('', 'stream', [], {}, noLength);
		expect((await post(parsed, body)).status).toBe(411);
		expect(existsSync(path.join(parsed.root, 'dispatched.marker'))).toBe(false);

		const raw = await proxyFixture(
			'',
			'stream',
			['enable_post_data_reading=0'],
			{
				MAX_BODY_BYTES: String(body.length)
			},
			noLength
		);
		expect((await post(raw, Buffer.concat([body, Buffer.from('!')]))).status).toBe(413);
		expect(existsSync(path.join(raw.root, 'dispatched.marker'))).toBe(false);
		expect((await post(raw, body)).status).toBe(200);
	});
	it('rejects an empty raw multipart request when PHP parsing is disabled', async () => {
		const f = await proxyFixture('', 'stream', ['enable_post_data_reading=0']);
		const response = await post(f, Buffer.alloc(0));
		expect(response.status).toBe(400);
		expect(existsSync(path.join(f.root, 'dispatched.marker'))).toBe(false);
	});
	it('rejects an empty multipart POST instead of synthesizing a valid form', async () => {
		const f = await proxyFixture();
		const response = await post(f, Buffer.alloc(0));
		expect(response.status).toBe(400);
		expect(existsSync(path.join(f.root, 'dispatched.marker'))).toBe(false);
	});
	it('rejects an empty non-POST multipart request before upstream dispatch', async () => {
		const f = await proxyFixture();
		const response = await fetch(f.origin + '/upload', {
			method: 'PUT',
			headers: { 'Content-Type': 'multipart/form-data; boundary=test-boundary', Origin: f.origin },
			body: Buffer.alloc(0)
		});
		expect(response.status).toBe(400);
		expect(existsSync(path.join(f.root, 'dispatched.marker'))).toBe(false);
	});
	it('rejects a parsed file whose temporary path is not an actual uploaded file', async () => {
		const before = `if ($_SERVER['REQUEST_METHOD'] === 'POST') $_FILES = ['file' => ['name' => 'unsafe.txt', 'type' => 'text/plain', 'tmp_name' => __FILE__, 'error' => UPLOAD_ERR_OK, 'size' => 123]];`;
		const f = await proxyFixture('', 'stream', [], {}, before);
		const response = await post(f, multipart([{ name: 'field', value: 'one' }]));
		expect(response.status).toBe(400);
		expect(existsSync(path.join(f.root, 'dispatched.marker'))).toBe(false);
	});
	it('rejects an explicit zero proxy limit instead of using the default', async () => {
		const f = await proxyFixture('', 'stream', [], { MAX_BODY_BYTES: '0' });
		const response = await post(f, multipart([{ name: 'field', value: 'one' }]));
		expect(response.status).toBe(500);
		expect(await response.text()).toBe('Invalid MAX_BODY_BYTES');
		expect(existsSync(path.join(f.root, 'dispatched.marker'))).toBe(false);
	});
	for (const scenario of [
		'proxy-limit',
		'rebuilt-limit',
		'post-limit',
		'upload-limit',
		'input-vars',
		'partial-upload',
		'missing-boundary'
	]) {
		it(`rejects ${scenario} before the Node request handler`, async () => {
			const ini =
				scenario === 'post-limit'
					? ['post_max_size=100']
					: scenario === 'upload-limit'
						? ['upload_max_filesize=4']
						: scenario === 'input-vars'
							? ['max_input_vars=1']
							: [];
			const env = { MAX_BODY_BYTES: scenario === 'proxy-limit' ? '32' : '10485760' };
			let body = multipart([
				{ name: 'one', value: 'one' },
				{ name: 'two', value: 'two' }
			]);
			let type = 'multipart/form-data; boundary=test-boundary';
			if (scenario === 'upload-limit' || scenario === 'partial-upload')
				body = multipart(
					[
						{
							name: 'file',
							filename: 'binary.bin',
							type: 'application/octet-stream',
							value: Buffer.alloc(32)
						}
					],
					'test-boundary',
					scenario !== 'partial-upload'
				);
			if (scenario === 'missing-boundary') type = 'multipart/form-data';
			if (scenario === 'rebuilt-limit') {
				body = multipart([{ name: 'one', value: 'one' }], 'b');
				type = 'multipart/form-data; boundary=b';
				env.MAX_BODY_BYTES = String(body.length + 10);
			}
			const f = await proxyFixture('', 'stream', ini, env);
			const response = await post(f, body, type);
			expect(response.status, await response.clone().text()).toBe(
				['proxy-limit', 'rebuilt-limit', 'post-limit', 'upload-limit'].includes(scenario)
					? 413
					: 400
			);
			expect(existsSync(path.join(f.root, 'dispatched.marker'))).toBe(false);
		});
	}
});
