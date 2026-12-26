/**
 * Ask finished builds of the demo app for its pages, its data, its endpoints and its private files.
 * Without arguments these are the builds of `pnpm run build:e2e`. PHP's own server serves them, or
 * with `--server=apache` and `--server=nginx` the ones that hosts use.
 */
import { existsSync, globSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { builds } from './utils/e2e-builds.mjs';
import { serveBuild } from './utils/serve-build.mjs';

const { values, positionals } = parseArgs({
	options: {
		server: { type: 'string', multiple: true, default: ['php'] },
		concurrency: { type: 'string', default: '2' }
	},
	allowPositionals: true
});
const servers = /** @type {Array<'php' | 'apache' | 'nginx'>} */ (values.server);
if (servers.some((server) => !['php', 'apache', 'nginx'].includes(server))) {
	throw new Error('Choose --server=php, --server=apache or --server=nginx.');
}
const concurrency = Number(values.concurrency);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4) {
	throw new Error('--concurrency must be an integer from 1 to 4.');
}
const folders = positionals.length ? positionals : builds.map(({ out }) => out);
const controller = new AbortController();
const { signal } = controller;

const JSON_TYPE = 'application/json';
/** @type {Record<string, string>} */
const TYPES = { '.css': 'text/css', '.js': 'javascript', '.json': JSON_TYPE };
const HTML = { accept: 'text/html' };
const FORM = '/form-basic';
const ENHANCED = { 'x-sveltekit-action': 'true' };
const COMPRESSED = { 'accept-encoding': 'br, gzip' };
const LOGIN = { authorization: 'Bearer demo' };
/** A page and its data must not repeat it: scripts on the page could read a cookie that is not for them. */
const VISITOR = { cookie: 'session=only-for-the-server' };

/**
 * What to ask for, and what the answer has to be. Every text only has to be a part of it.
 * @typedef {{
 *   at: string,
 *   method?: string,
 *   post?: Record<string, string>,
 *   send?: Record<string, string>,
 *   status?: number[],
 *   type?: string,
 *   headers?: Record<string, string>,
 *   has?: string
 * }} Check
 */

/** @type {Check[]} */
const everywhere = [
	{ at: '/', method: 'HEAD', type: 'text/html' },
	{ at: '/_runtime/build-stamp.json', type: JSON_TYPE, has: '"adapterVersion"' },
	{ at: '/ssr-data/', type: 'text/html', has: 'hello-from-server' },
	{ at: FORM, method: 'OPTIONS', status: [204], headers: { allow: 'GET, HEAD, OPTIONS, POST' } },
	{ at: FORM, post: { val: 'hello' }, send: HTML, type: 'text/html' },
	{ at: FORM, post: { val: 'hello' }, send: ENHANCED, type: JSON_TYPE, has: 'hello' },
	{ at: FORM, post: { val: 'fail' }, send: ENHANCED, status: [400], has: '"type":"failure"' },
	{ at: FORM, post: { val: 'x' }, send: { origin: 'https://other.example' }, status: [403] },
	{ at: '/_app/version.json', type: JSON_TYPE },
	{ at: '/_app/immutable/missing.js', status: [404] },
	{ at: '/robots.txt', type: 'text/plain' },
	// These are not part of the app: `static/legacy` has files of its own, also in PHP.
	{ at: '/legacy/', type: 'text/html', has: 'Another app' },
	{ at: '/legacy', status: [301], headers: { location: '/legacy/' } },
	{
		at: '/legacy/hello.php',
		send: LOGIN,
		type: JSON_TYPE,
		has: '{"folder":"legacy","authorized":true}'
	},
	{
		at: '/legacy/hello',
		send: LOGIN,
		type: JSON_TYPE,
		has: '{"folder":"legacy","authorized":true}'
	},
	// Not every server knows these types by itself.
	{ at: '/legacy/site.webmanifest', type: 'application/manifest+json' },
	{ at: '/legacy/notes.md', type: 'text/markdown' },
	// The app answers for this one. On the Node server, its hook sends visitors to the home page.
	{ at: '/legacy/hello/more', send: HTML, status: [200, 307, 404], type: 'text/html' }
];

/** What the rules in `static/.htaccess` do. */
const POLICY = {
	'referrer-policy': 'strict-origin-when-cross-origin',
	'x-content-type-options': 'nosniff'
};
/** @type {Check[]} */
const onApache = [
	{ at: '/status', headers: POLICY },
	{ at: '/_app/version.json', headers: POLICY },
	{ at: '/old-address', status: [301], headers: { location: '/status' } },
	{ at: '/older-address', status: [301], headers: { location: '/status' } },
	{ at: '/legacy/internal.php', status: [403] },
	{ at: '/legacy/internal', status: [403] }
];

/** @type {Record<string, Check[]>} */
const inMode = {
	'php-static': [
		{ at: '/status?code=418', status: [418] },
		{ at: '/status/', headers: { link: '/status>; rel="canonical"' } },
		{
			at: '/status/__data.json?code=200',
			type: JSON_TYPE,
			has: '"type":"data"',
			headers: { 'cache-control': 'private, no-store' }
		},
		{ at: '/redirect-me', status: [302], headers: { location: '/ssr-data?redirected_from=' } },
		{ at: '/redirect-me/__data.json', type: JSON_TYPE, has: '"type":"redirect"' },
		{ at: '/negotiate', send: HTML, headers: { vary: 'Accept' }, has: 'Negotiated Page' },
		{
			at: '/negotiate',
			send: { accept: JSON_TYPE },
			headers: { vary: 'Accept' },
			has: 'Negotiated API'
		},
		{ at: '/api/cookie?set=1', headers: { 'set-cookie': 'adapter_cookie=1' } },
		{
			at: '/error-throw',
			send: { accept: JSON_TYPE },
			status: [500],
			type: JSON_TYPE,
			headers: { 'cache-control': 'private, no-store' }
		}
	],
	'js-ssr': [
		{ at: FORM, post: { val: 'hello' }, send: HTML, has: 'hello' },
		{ at: '/api/ping', type: JSON_TYPE },
		{ at: '/ssr/basic/__data.json', type: JSON_TYPE, has: '"type":"data"' }
	]
};

/** Files that only the server may read, in the spellings that lead to them, and lists of files. */
const PRIVATE = [
	'/_runtime/',
	'/_runtime/compat.php',
	'/_runtime/compat.php/x',
	'/_runtime./compat.php',
	'/_protected',
	'/_protected/_layout.php',
	'//_protected/_layout.php',
	'/_PROTECTED/_layout.php',
	'/%5Fprotected/_layout.php',
	'/_protected%2F_layout.php',
	'/_protected\\_layout.php',
	'/blog/../_protected/_layout.php',
	'/blog/%2e%2e/_protected/_layout.php',
	'/negotiate/_page.php',
	'/x.server.js',
	'/server/index.js',
	'/adapter/index.js',
	'/.server/index.js',
	'/.htaccess',
	'/router.php',
	'/ROUTER.PHP',
	'/router.php/x',
	'/_app/',
	'/_app/immutable/',
	'/..%2f..%2fetc/passwd'
].map((at) => ({ at, status: [400, 403, 404] }));

/** Addresses of the pages with parameters. */
const EXAMPLES = {
	'/blog/[slug]': ['/blog/hello-world', '/blog/other', '/blog/a%20b%3F%25%C3%A9'],
	'/optional/[[id]]': ['/optional', '/optional/test-id', '/optional/7'],
	'/path-viewer/[...path]': ['/path-viewer', '/path-viewer/docs/readme.md', '/path-viewer/a/b/c']
};

/** Every page of the demo and its data. */
const pages = globSync('src/routes/**/+page.svelte').flatMap((file) => {
	const folder = path.dirname(path.relative('src/routes', file)).split(path.sep).join('/');
	const id = folder === '.' ? '/' : `/${folder}`;
	const addresses = EXAMPLES[id] ?? [id];
	if (addresses[0].includes('[')) throw new Error(`Add an address for ${id} to verify-build.mjs.`);
	return addresses.flatMap((at) => [
		{ at, send: { ...HTML, ...VISITOR }, status: [200, 302, 307, 308] },
		// Pages without data of their own have no such file.
		{ at: `${at.replace(/\/$/, '')}/__data.json`, send: VISITOR, status: [200, 404], has: '{"' }
	]);
});

if (!pages.length) throw new Error('No demo pages found. Run from the repository root.');
const PHP_MESSAGE = /\b(?:PHP |<b>)(?:Warning|Notice|Deprecated|Fatal error|Parse error)\b/;

/**
 * Send a request as it is. `fetch` would tidy the address first.
 * @param {string} origin
 * @param {string} at
 * @param {{ method: string, headers: Record<string, string>, body?: string }} init
 * @returns {Promise<{ status: number, headers: Record<string, string>, text: string }>}
 */
const send = (origin, at, { body, ...init }) =>
	new Promise((resolve, reject) => {
		const { hostname, port } = new URL(origin);
		const request = http.request({ hostname, port, path: at, signal, ...init }, (response) => {
			let text = '';
			const headers = Object.fromEntries(
				Object.entries(response.headers).map(([name, value]) => [name, String(value)])
			);
			response
				.setEncoding('utf8')
				.on('data', (part) => (text += part))
				.on('error', reject)
				.on('end', () => resolve({ status: response.statusCode ?? 0, headers, text }));
		});
		request.setTimeout(15_000, () =>
			request.destroy(new Error(`Request timed out: ${origin}${at}`))
		);
		request.on('error', reject).end(body);
	});

/** @param {string} folder @param {typeof servers[number]} server @param {string | undefined} basePath */
async function verify(folder, server, basePath) {
	const site = await serveBuild(folder, { server, basePath, signal });
	/** @type {string[]} */
	const problems = [];
	let count = 0;

	/** @param {Check} check */
	async function ask({
		at,
		method,
		post,
		send: sent,
		status = [200],
		type = '',
		headers,
		has = ''
	}) {
		count++;
		const body = post && new URLSearchParams(post).toString();
		const form = post && {
			origin: site.origin,
			'content-type': 'application/x-www-form-urlencoded',
			'content-length': String(Buffer.byteLength(body ?? ''))
		};
		method ??= post ? 'POST' : 'GET';
		const answer = await send(site.origin, site.base + at, {
			method,
			headers: { ...form, ...sent },
			body
		});
		const wrong = status.includes(answer.status) ? [] : [`status ${answer.status}`];
		for (const [name, part] of Object.entries({ 'content-type': type, ...headers })) {
			const value = answer.headers[name] ?? '';
			if (!value.includes(part)) wrong.push(`${name} "${value}" without "${part}"`);
		}
		if (!answer.text.includes(has)) wrong.push(`no "${has}"`);
		if (PHP_MESSAGE.test(answer.text) || answer.text.includes('<?php')) {
			wrong.push('message or source of PHP');
		}
		if (answer.text.includes('only-for-the-server')) wrong.push('a cookie of the visitor');
		if (wrong.length) {
			const start = answer.text.slice(0, 200).replace(/\s+/g, ' ');
			problems.push(`${method} ${at || site.base}: ${wrong.join(', ')}\n    ${start}`);
		}
		return answer;
	}

	try {
		const more = server === 'apache' ? onApache : [];
		for (const check of [...everywhere, ...more, ...inMode[site.mode], ...PRIVATE, ...pages]) {
			await ask(check);
		}
		// The address of the site itself has a slash at the end.
		if (site.base)
			await ask({ at: '', status: [301, 308], headers: { location: `${site.base}/` } });

		const { text } = await ask({ at: '/', type: 'text/html', has: 'SvelteKit PHP Adapter' });
		if (
			site.mode === 'php-static' &&
			!text.includes('Running SvelteKit on PHP runtime with full SSR support.')
		) {
			problems.push('/: missing the PHP home page');
		}
		/** Files, and how long a browser may keep them. @type {Map<string, string>} */
		const files = new Map(
			[...text.matchAll(/(?:href|src)="[^"]*(\/_app\/[^"]+)"/g)].map(([, at]) => [at, 'immutable'])
		);
		if (!files.size) problems.push('/: no files of the client');
		// The data of a page from the build. Only the rules for Apache say something about it.
		if (server === 'apache' && site.mode === 'js-ssr') {
			files.set('/blog/hello-world/__data.json', 'no-cache');
		}
		for (const [at, kept] of files) {
			const type = TYPES[path.extname(at)];
			/** @type {Record<string, string>} */
			const headers = server === 'php' ? {} : { 'cache-control': kept };
			await ask({ at, type, headers });
			if (server !== 'apache' || !existsSync(`${folder}${at}.br`)) continue;
			for (const encoding of ['br', 'gzip']) {
				await ask({
					at,
					send: { 'accept-encoding': encoding },
					type,
					headers: { ...headers, 'content-encoding': encoding, vary: 'Accept-Encoding' }
				});
			}
		}

		// A browser that still has a page only hears that it is the same. With PHP most pages of the
		// demo show the time.
		for (const at of site.mode === 'js-ssr' ? ['/status', '/blog/hello-world'] : ['/status']) {
			for (const encoding of [{}, COMPRESSED]) {
				const { headers } = await ask({ at, send: encoding, headers: { etag: '"' } });
				await ask({ at, send: { ...encoding, 'if-none-match': headers.etag }, status: [304] });
			}
		}

		if (['server', '.server', 'adapter'].some((name) => existsSync(path.join(folder, name)))) {
			problems.push('The server of the app is in the public folder');
		}
		if (PHP_MESSAGE.test(site.messages())) problems.push(`PHP reported:\n${site.messages()}`);
	} finally {
		await site.stop();
	}
	return { count, problems };
}

// Automatic builds must work both at the root and after the very same files move.
const targets = servers.flatMap((server) =>
	folders.flatMap((folder) => {
		const build = builds.find(({ out }) => path.resolve(out) === path.resolve(folder));
		const bases = build?.baseMode === 'auto' ? ['', build.base] : [undefined];
		return bases.map((basePath) => ({ folder, server, basePath }));
	})
);
for (const name of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
	process.once(name, () => {
		process.exitCode = name === 'SIGINT' ? 130 : 143;
		controller.abort();
	});
}
// Keep each server's requests sequential and its logs together. Wait for teardown on failure.
for (let i = 0; i < targets.length && !signal.aborted; i += concurrency) {
	const batch = targets.slice(i, i + concurrency);
	const results = await Promise.allSettled(
		batch.map(({ folder, server, basePath }) => verify(folder, server, basePath))
	);
	for (const [j, result] of results.entries()) {
		if (signal.aborted) break;
		const { folder, server, basePath } = batch[j];
		const label = `${folder} (${server}${basePath ? ' at ' + basePath : ''})`;
		if (result.status === 'rejected') {
			console.error(`FAIL ${label}`, result.reason);
			process.exitCode = 1;
			continue;
		}
		const { count, problems } = result.value;
		console.log(`${problems.length ? 'FAIL' : 'ok'} ${label}: ${count} requests`);
		for (const problem of problems) console.log(`  ${problem}`);
		if (problems.length) process.exitCode = 1;
	}
}
