/**
 * Ask finished builds of the demo app for its pages, its data, its endpoints and its private files.
 * Without arguments these are the builds of `bun run build:e2e`.
 */
import { existsSync, globSync } from 'node:fs';
import path from 'node:path';
import { builds } from './utils/e2e-builds.mjs';
import { serveBuild } from './utils/serve-build.mjs';

const JSON_TYPE = 'application/json';
const FORM = '/form-basic';
const ENHANCED = { 'x-sveltekit-action': 'true' };

/**
 * What to ask for, and what the answer has to be. Every text only has to be a part of it.
 * @typedef {{
 *   at: string,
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
	{ at: '/', type: 'text/html', has: 'SvelteKit PHP Adapter' },
	{ at: '/ssr-data/', type: 'text/html', has: 'hello-from-server' },
	{ at: FORM, post: { val: 'hello' }, send: { accept: 'text/html' }, type: 'text/html' },
	{ at: FORM, post: { val: 'hello' }, send: ENHANCED, type: JSON_TYPE, has: 'hello' },
	{ at: FORM, post: { val: 'fail' }, send: ENHANCED, status: [400], has: '"type":"failure"' },
	{ at: FORM, post: { val: 'x' }, send: { origin: 'https://other.example' }, status: [403] },
	{ at: '/_app/version.json', type: JSON_TYPE },
	{ at: '/_app/immutable/missing.js', status: [404] },
	{ at: '/robots.txt', type: 'text/plain' }
];

/** @type {Record<string, Check[]>} */
const inMode = {
	'php-static': [
		{ at: '/', has: 'Running SvelteKit on PHP runtime with full SSR support.' },
		{ at: '/status?code=418', status: [418] },
		{ at: '/status/', headers: { link: '/status>; rel="canonical"' } },
		{ at: '/status/__data.json?code=200', type: JSON_TYPE, has: '"type":"data"' },
		{ at: '/redirect-me', status: [302], headers: { location: '/ssr-data?redirected_from=' } },
		{ at: '/redirect-me/__data.json', type: JSON_TYPE, has: '"type":"redirect"' },
		{
			at: '/negotiate',
			send: { accept: 'text/html' },
			headers: { vary: 'Accept' },
			has: 'Negotiated Page'
		},
		{
			at: '/negotiate',
			send: { accept: JSON_TYPE },
			headers: { vary: 'Accept' },
			has: 'Negotiated API'
		},
		{ at: '/api/cookie?set=1', headers: { 'set-cookie': 'adapter_cookie=1' } },
		{ at: '/error-throw', send: { accept: JSON_TYPE }, status: [500], type: JSON_TYPE }
	],
	'js-ssr': [
		{ at: FORM, post: { val: 'hello' }, send: { accept: 'text/html' }, has: 'hello' },
		{ at: '/api/ping', type: JSON_TYPE },
		{ at: '/ssr/basic/__data.json', type: JSON_TYPE, has: '"type":"data"' }
	]
};

/** Files that only the server may read. */
const PRIVATE = [
	'/_runtime/compat.php',
	'/_protected/_layout.php',
	'/_protected%2F_layout.php',
	'/.htaccess',
	'/.server/index.js'
].map((at) => ({ at, status: [400, 403, 404] }));

/** Addresses of the pages with parameters. */
const EXAMPLES = {
	'/blog/[slug]': ['/blog/hello-world', '/blog/other'],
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
		{ at, send: { accept: 'text/html' }, status: [200, 302, 307, 308] },
		// Pages without data of their own have no such file.
		{ at: `${at.replace(/\/$/, '')}/__data.json`, status: [200, 404], has: '{"' }
	]);
});

const PHP_MESSAGE = /\b(?:PHP |<b>)(?:Warning|Notice|Deprecated|Fatal error|Parse error)\b/;

/** @param {string} folder */
async function verify(folder) {
	const site = await serveBuild(folder);
	/** @type {string[]} */
	const problems = [];
	let count = 0;

	/** @param {Check} check */
	async function ask({ at, post, send, status = [200], type = '', headers, has = '' }) {
		count++;
		const response = await fetch(new URL(at.startsWith('/') ? site.url + at : at, `${site.url}/`), {
			redirect: 'manual',
			method: post ? 'POST' : 'GET',
			headers: { ...(post && { origin: site.origin }), ...send },
			body: post && new URLSearchParams(post)
		});
		const text = await response.text();
		const wrong = status.includes(response.status) ? [] : [`status ${response.status}`];
		for (const [name, part] of Object.entries({ 'content-type': type, ...headers })) {
			const value = response.headers.get(name) ?? '';
			if (!value.includes(part)) wrong.push(`${name} "${value}" without "${part}"`);
		}
		if (!text.includes(has)) wrong.push(`no "${has}"`);
		if (PHP_MESSAGE.test(text) || text.includes('<?php')) wrong.push('message or source of PHP');
		if (wrong.length) {
			const start = text.slice(0, 200).replace(/\s+/g, ' ');
			problems.push(`${post ? 'POST ' : ''}${at}: ${wrong.join(', ')}\n    ${start}`);
		}
		return { response, text };
	}

	try {
		for (const check of [...everywhere, ...inMode[site.mode], ...PRIVATE, ...pages]) {
			await ask(check);
		}
		const { text } = await ask({ at: '/' });
		const assets = [...text.matchAll(/(?:href|src)="([^"]*_app\/[^"]+)"/g)].map(([, at]) => at);
		if (!assets.length) problems.push('/: no files of the client');
		for (const at of new Set(assets)) await ask({ at: new URL(at, `${site.url}/`).href });
		if (site.base) {
			const root = await ask({ at: `${site.origin}/`, status: [308] });
			const to = root.response.headers.get('location');
			if (to !== `${site.base}/`) problems.push(`The root of the host leads to ${to}`);
		}
		if (['server', '.server'].some((name) => existsSync(path.join(folder, name)))) {
			problems.push('The server of the app is in the public folder');
		}
		if (PHP_MESSAGE.test(site.messages())) problems.push(`PHP reported:\n${site.messages()}`);
	} finally {
		await site.stop();
	}
	console.log(`${problems.length ? 'FAIL' : 'ok'} ${folder}: ${count} requests`);
	for (const problem of problems) console.log(`  ${problem}`);
	return problems.length === 0;
}

const args = process.argv.slice(2);
let ok = true;
for (const folder of args.length ? args : builds.map(({ out }) => out)) {
	ok = (await verify(folder)) && ok;
}
process.exit(ok ? 0 : 1);
