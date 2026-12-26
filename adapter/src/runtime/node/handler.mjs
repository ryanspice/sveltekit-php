/* global base, builtOrigin, server */
// The app's server for js-ssr mode. PHP passes requests on to it. The build adds the lines that
// define `server`, SvelteKit's part of the app, and `base` and `builtOrigin`, which are `paths.base`
// and `paths.origin` in its config.
import { createReadStream } from 'node:fs';
import http from 'node:http';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.SK_SIDECAR_HOST || '127.0.0.1';
const BODY_SIZE_LIMIT = Number(process.env.SK_BODY_SIZE_LIMIT || 10485760);
const PROXY_DEPTH = Number(process.env.SK_XFF_DEPTH || 1);
const PROXIES = (process.env.SK_TRUSTED_PROXY_IPS || '127.0.0.1,::1')
	.split(',')
	.map((ip) => ip.trim());
const ORIGIN = normalizeOrigin(process.env.SK_ORIGIN || builtOrigin);
const DEBUG = /^(?:1|true|yes|on)$/i.test(process.env.SK_DEBUG ?? process.env.ADAPTER_DEBUG ?? '');

if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) throw new Error('Invalid PORT');
if (!Number.isSafeInteger(BODY_SIZE_LIMIT) || BODY_SIZE_LIMIT < 1)
	throw new Error('Invalid SK_BODY_SIZE_LIMIT');
if (!Number.isSafeInteger(PROXY_DEPTH) || PROXY_DEPTH < 1) throw new Error('Invalid SK_XFF_DEPTH');
if (process.env.SK_ORIGIN && !ORIGIN) throw new Error('Invalid SK_ORIGIN');
if (!['127.0.0.1', '::1', 'localhost'].includes(HOST) && !ORIGIN) {
	throw new Error('SK_ORIGIN is required for non-loopback sidecar binding');
}

/** @param {unknown} value */
function normalizeOrigin(value) {
	// eslint-disable-next-line no-control-regex -- No address has control characters in it.
	if (typeof value !== 'string' || /[\\\x00-\x20\x7f,]/.test(value) || !URL.canParse(value))
		return null;
	const url = new URL(value);
	const isOrigin =
		/^https?:$/.test(url.protocol) &&
		!(url.username || url.password || url.search || url.hash) &&
		url.pathname === '/';
	return isOrigin ? url.origin : null;
}

/** An error with the status and text of the answer. */
const reject = (/** @type {number} */ status, /** @type {string} */ message) =>
	Object.assign(new Error(message), { status });

/** Whether the request came through a proxy whose word on the visitor counts. @param {http.IncomingMessage} req */
const isFromProxy = (req) =>
	process.env.SK_TRUSTED_PROXY_HEADERS === 'true' &&
	PROXIES.includes((req.socket.remoteAddress ?? '').replace(/^::ffff:/, ''));

/** @param {http.IncomingMessage} req */
async function readBody(req) {
	const length = req.headers['content-length'];
	if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > BODY_SIZE_LIMIT)) {
		throw reject(413, 'Payload Too Large');
	}
	const chunks = [];
	let size = 0;
	try {
		// Leaving this loop must not close the connection, which still has to carry the answer.
		for await (const chunk of req.iterator({ destroyOnReturn: false })) {
			size += chunk.length;
			if (size > BODY_SIZE_LIMIT) break;
			chunks.push(chunk);
		}
	} catch {
		throw reject(400, 'Bad Request');
	}
	if (size > BODY_SIZE_LIMIT) throw reject(413, 'Payload Too Large');
	return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, size);
}

/**
 * The request as SvelteKit wants it.
 * @param {http.IncomingMessage} req
 * @param {AbortSignal} signal
 */
async function toRequest(req, signal) {
	const proxied = isFromProxy(req);
	const header = (/** @type {string} */ name) => (proxied && req.headers[name]) || undefined;
	const host = header('x-forwarded-host') ?? req.headers.host;
	const site = ORIGIN ?? normalizeOrigin(`${header('x-forwarded-proto') ?? 'http'}://${host}`);
	const address = req.url ?? '';
	// eslint-disable-next-line no-control-regex -- No address has control characters in it.
	if (!site || !/^\/(?!\/)/.test(address) || /[\\\x00-\x20\x7f]/.test(address))
		throw reject(400, 'Bad Request');

	const url = new URL(site + address);
	// A proxy may have taken the base path off.
	const isInside = url.pathname === base || url.pathname.startsWith(base + '/');
	if (!isInside) url.pathname = base + url.pathname;

	const headers = new Headers();
	for (const [name, value] of Object.entries(req.headers)) {
		if (!proxied && (name === 'forwarded' || name.startsWith('x-forwarded-'))) continue;
		for (const item of [value ?? []].flat()) headers.append(name, item);
	}
	headers.set('host', url.host);
	// SvelteKit has no answer to HEAD for a page's data.
	const isDataHead = req.method === 'HEAD' && url.pathname.endsWith('/__data.json');
	const method = isDataHead ? 'GET' : req.method;
	const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(req);
	try {
		return new Request(url, { method, headers, body, signal });
	} catch {
		// There are methods that a server gets and a Request cannot have, such as TRACE.
		throw reject(400, 'Bad Request');
	}
}

/** @param {http.IncomingMessage} req */
function clientAddress(req) {
	const remote = req.socket.remoteAddress ?? '127.0.0.1';
	const forwarded = req.headers['x-forwarded-for'];
	if (!isFromProxy(req) || typeof forwarded !== 'string') return remote;
	const address = forwarded.split(',').at(-PROXY_DEPTH)?.trim() ?? '';
	return isIP(address) ? address : remote;
}

/**
 * @param {Response} response
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 */
async function send(response, req, res) {
	for (const [name, value] of response.headers) {
		if (name !== 'set-cookie') res.setHeader(name, value);
	}
	const cookies = response.headers.getSetCookie();
	if (cookies.length) res.setHeader('set-cookie', cookies);
	res.writeHead(response.status);
	if (!response.body || req.method === 'HEAD') {
		await response.body?.cancel();
		res.end();
		return;
	}
	const reader = response.body.getReader();
	// Nobody waits for the rest once the visitor has left.
	res.once('close', () => reader.cancel().catch(() => {}));
	for (;;) {
		const { done, value } = await reader.read();
		if (done || res.destroyed) break;
		if (res.write(value)) continue;
		await new Promise((resolve) => {
			const resume = () => {
				res.off('drain', resume);
				res.off('close', resume);
				resolve(undefined);
			};
			res.once('drain', resume);
			res.once('close', resume);
		});
	}
	res.end();
}

await server.init({
	env: process.env,
	read: (/** @type {string} */ file) =>
		Readable.toWeb(createReadStream(new URL('./' + file, import.meta.url)))
});

http
	.createServer(async (req, res) => {
		const [address] = (req.url ?? '').split('?');
		if (['/__health', '/__ready'].some((path) => address === path || address === base + path)) {
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify({ ok: true, mode: 'js-ssr', ts: Date.now() }));
			return;
		}
		const visitor = new AbortController();
		res.once('close', () => {
			if (!res.writableFinished) visitor.abort();
		});
		try {
			if (DEBUG) console.log(`[sveltekit-php] ${req.method} ${req.url}`);
			const response = await server.respond(await toRequest(req, visitor.signal), {
				getClientAddress: () => clientAddress(req),
				platform: { req, res }
			});
			await send(response, req, res);
		} catch (error) {
			const status = /** @type {{ status?: number }} */ (error).status;
			const isRejected = status === 400 || status === 413;
			if (!isRejected) console.error(error);
			if (res.destroyed) return;
			if (res.headersSent) return void res.destroy();
			const text = isRejected ? /** @type {Error} */ (error).message : 'Internal Server Error';
			res.writeHead(isRejected ? status : 500, { 'Content-Length': text.length });
			if (status !== 413 || req.readableEnded || req.destroyed) return void res.end(text);
			// Most senders only listen when they are done, and miss it if the connection closes before.
			res.write(text);
			// Bound inactivity on this upload alone. A socket timeout can cut off the
			// next pipelined request even after this body has finished draining.
			const idle = setTimeout(() => req.destroy(), 5000).unref();
			const progress = () => idle.refresh();
			req.once('close', () => {
				clearTimeout(idle);
				req.off('data', progress);
				if (!res.destroyed) res.end();
			});
			req.on('data', progress).resume();
		}
	})
	.listen(PORT, HOST, () => console.log(`Listening on port ${PORT}`));
