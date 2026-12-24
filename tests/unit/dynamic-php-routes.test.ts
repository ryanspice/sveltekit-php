import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unflatten } from 'devalue';
import type { Builder } from '@sveltejs/kit';
import adapter from '../../adapter/src/index.ts';
import { compareRouteIds, compilePhpRouteMatcher } from '../../adapter/src/utils/routing.ts';
import { fixture, port, start } from '../helpers/runtime-security';

const kitSort = path.resolve(
	'node_modules/@sveltejs/kit/src/core/sync/create_manifest_data/sort.js'
);
const { sort_routes } = await import(pathToFileURL(kitSort).href);

type Page = {
	/** Addresses to prerender. A route without any is rendered on request. */
	prerendered?: string[];
	/** The node IDs Kit writes into the HTML, and the page data it writes next to it. */
	ids?: number[];
	nodes?: unknown[];
};

const load = (result: string) =>
	`<?php\nfunction load(array $event): array { return ${result}; }\n`;
const endpoint = (name: string) =>
	`<?php\nfunction GET(array $event): array { return ['body' => ['${name}' => $event['params']]]; }\nfunction POST(array $event): array { return ['status' => 201, 'body' => ['posted' => $event['params']]]; }\n`;

function put(root: string, name: string, text: string) {
	const file = path.join(root, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, text);
}

/** Build route files, with `pages` as the routes Kit knows about, and serve the result with PHP. */
async function serve(
	files: Record<string, string>,
	pages: Record<string, Page>,
	{
		base = '',
		strict = true,
		fallback = '200.html' as string | false,
		mode = 'php-static' as 'php-static' | 'js-ssr'
	} = {}
) {
	const owned = fixture();
	const out = path.join(owned.root, 'out');
	const routes = path.join(owned.root, 'routes');
	const warnings: string[] = [];
	for (const [name, text] of Object.entries(files)) put(routes, name, text);
	const prerendered = Object.entries(pages).flatMap(([id, page]) =>
		(page.prerendered ?? []).map((address) => ({ id, address, ...page }))
	);
	const fileOf = (address: string) => (address === '/' ? 'index' : address.slice(1)) + '.html';
	const builder = {
		log: { minor() {}, warn: (message: string) => warnings.push(message), error() {} },
		rimraf: (dir: string) => fs.rmSync(dir, { recursive: true, force: true }),
		mkdirp: (dir: string) => fs.mkdirSync(dir, { recursive: true }),
		getBuildDirectory: (name: string) => path.join(owned.root, '.svelte-kit', name),
		writeClient: () => [],
		writePrerendered(dest: string) {
			for (const { id, address, ids = [0, 1], nodes } of prerendered) {
				const options = `{ node_ids: [${ids}], data: [${ids.map(() => 'null')}], form: null, error: null }`;
				const html = `<!doctype html><body><h1>${id}</h1><script>kit.start(app, element, ${options});</script></body>`;
				put(dest, fileOf(address), html);
				if (nodes) put(dest, `${address}/__data.json`, JSON.stringify({ type: 'data', nodes }));
			}
		},
		generateFallback: (dest: string) => fs.writeFileSync(dest, '<h1>app shell</h1>'),
		copy(src: string, dest: string) {
			fs.mkdirSync(path.dirname(dest), { recursive: true });
			fs.cpSync(src, dest, { recursive: true });
		},
		compress() {},
		generateManifest: () => '{}',
		writeServer: (dest: string) => put(dest, 'index.js', ''),
		config: { paths: { base, assets: '' }, files: { routes } },
		routes: sort_routes(Object.keys(pages).map((id) => ({ id }))).map(({ id }: { id: string }) => ({
			id,
			pattern: new RegExp(compilePhpRouteMatcher(id).phpRegex.slice(1, -1)),
			prerender: Boolean(pages[id].prerendered) && (id.includes('[') ? 'auto' : true)
		})),
		prerendered: {
			pages: new Map(prerendered.map(({ address }) => [base + address, { file: fileOf(address) }]))
		}
	};
	await adapter({ mode, out, assets: out, basePath: base, strict, fallback }).adapt(
		builder as unknown as Builder
	);

	const origin = 'http://127.0.0.1:' + (await port());
	await start(
		owned,
		'php',
		['-n', '-S', origin.slice(7), '-t', out, path.join(out, 'router.php')],
		origin,
		{ SK_BASE_PATH: base, SK_ORIGIN: origin }
	);
	const ask = async (address: string, init: RequestInit = {}) => {
		const response = await fetch(origin + base + address, { redirect: 'manual', ...init });
		return {
			status: response.status,
			location: response.headers.get('location'),
			text: await response.text()
		};
	};
	return {
		origin,
		warnings,
		ask,
		json: async (address: string, init?: RequestInit) =>
			JSON.parse((await ask(address, init)).text),
		heading: async (address: string) => /<h1>(.*?)<\/h1>/.exec((await ask(address)).text)?.[1],
		/** What Kit's client receives when it navigates to a page. */
		data: async (address: string) => {
			const [file, query = ''] = address.split('?');
			const { status, text } = await ask(`${file}/__data.json?${query}`);
			if (status !== 200) return status;
			return JSON.parse(text).nodes.map((node: { data: unknown[] } | null) =>
				node ? unflatten(node.data as number[]) : null
			);
		},
		/** The data inside a page's HTML, one entry for each of its node IDs. */
		inline: async (address: string) =>
			JSON.parse(/const d = (.*?); return d;/.exec((await ask(address)).text)![1]).map(
				(node: { data: unknown } | null) => node?.data ?? null
			)
	};
}

describe.each(['', '/sites/demo'])('PHP routes with parameters, base path "%s"', (base) => {
	it('keeps redirects on this site', async () => {
		const { ask } = await serve(
			{ '[...path]/+page.svelte': '', '[...path]/+page.server.php': load("['any' => true]") },
			{ '/[...path]': {} },
			{ base }
		);
		for (const address of [
			'/%5Cevil.example/',
			'/%2Fevil.example/',
			'/%2F%2Fevil.example/',
			'/%5C%5Cevil.example/%5C/'
		]) {
			expect(await ask(address), address).toMatchObject({
				status: 308,
				location: `${base}/evil.example`
			});
		}
		expect((await ask('/_app/immutable/gone.js')).status).toBe(404);
	});

	it('runs PHP endpoints with parameters, groups and escapes, most specific first', async () => {
		const { ask, json, heading } = await serve(
			{
				'api/items/[id]/+server.php': endpoint('item'),
				'api/items/new/+server.php': endpoint('new'),
				'(team)/api/who/+server.php': endpoint('who'),
				'api/files/[...file]/+server.php': endpoint('file'),
				'api/report-[id].pdf/+server.php': endpoint('report'),
				'api/range/[from]-[to]/+server.php': endpoint('range'),
				'api/[x+3a]status/[name]/+server.php': endpoint('status'),
				'api/items/help/+page.svelte': '',
				'api/[...rest]/+page.svelte': '',
				'api/[...rest]/+page.server.php': load('[]')
			},
			{ '/api/items/help': {}, '/api/[...rest]': {} },
			{ base }
		);
		expect(await json('/api/items/42')).toEqual({ item: { id: '42' } });
		expect(await json('/api/items/a%20b/')).toEqual({ item: { id: 'a b' } });
		expect(await json('/api/items/new/')).toEqual({ new: [] });
		expect((await ask('/api/items/new')).location).toBe(`${base}/api/items/new/`);
		expect(await json('/api/who')).toEqual({ who: [] });
		expect(await json('/api/files/a/b.json')).toEqual({ file: { file: 'a/b.json' } });
		expect(await json('/api/report-7.pdf')).toEqual({ report: { id: '7' } });
		expect(await json('/api/range/3-9')).toEqual({ range: { from: '3', to: '9' } });
		expect(await json('/api/:status/db')).toEqual({ status: { name: 'db' } });
		expect(await heading('/api/items/help')).toBe('app shell');

		const { origin } = await serve({ 'a/[b]/+server.php': endpoint('b') }, {}, { base });
		const posted = await fetch(`${origin}${base}/a/1`, { method: 'POST', body: '{}' });
		expect([posted.status, await posted.json()]).toEqual([201, { posted: { b: '1' } }]);
		expect((await ask('/api/items/42', { method: 'DELETE' })).status).toBe(405);
	});

	it('finds data and actions of pages with parameters', async () => {
		const page = `<?php
function load(array $event): array { return ['slug' => $event['params']['slug']]; }
function action_default(array $event): array { return ['type' => 'success', 'data' => $event['params']]; }
`;
		const { ask, data, heading, origin } = await serve(
			{
				'blog/+layout.svelte': '',
				'blog/[slug]/+page.svelte': '',
				'blog/[slug]/+page.server.php': page,
				'blog/drafts/+page.svelte': '',
				'tags/[tag]/+page.svelte': '',
				'tags/[tag]/+page.server.php': load("$event['params']"),
				'[section]/[item]/+page.svelte': '',
				'[section]/[item]/+page.server.php': load("$event['params']")
			},
			{
				'/': { prerendered: ['/'] },
				'/blog/[slug]': {},
				'/blog/drafts': {},
				'/tags/[tag]': { prerendered: ['/tags/one'] },
				'/[section]/[item]': {}
			},
			{ base }
		);
		expect(await data('/blog/hello')).toEqual([null, null, { slug: 'hello' }]);
		expect(await data('/tags/one')).toEqual([null, { tag: 'one' }]);
		expect(await data('/tags/two')).toEqual([null, { tag: 'two' }]);
		expect(await data('/shoes/42')).toEqual([null, { section: 'shoes', item: '42' }]);
		expect(await data('/blog/drafts')).toBe(404);
		expect(await data('/nothing')).toBe(404);

		for (const address of ['/blog/hello', '/blog/hello/__action']) {
			const headers = { origin, 'x-sveltekit-action': 'true' };
			const { status, text } = await ask(address, { method: 'POST', headers, body: '' });
			const result = JSON.parse(text);
			expect([status, unflatten(JSON.parse(result.data))], address).toEqual([
				200,
				{ slug: 'hello' }
			]);
		}

		// Each address shows its own page. The home page cannot stand in for another route.
		expect(await heading('/')).toBe('/');
		expect(await heading('/tags/one')).toBe('/tags/[tag]');
		expect(await heading('/tags/two')).toBe('app shell');
		expect(await heading('/blog/drafts')).toBe('app shell');
		expect((await ask('/blog/hello/')).location).toBe(`${base}/blog/hello`);
	});

	it('gives layout data the positions Kit uses', async () => {
		const layout = (name: string) => load(`['layout' => '${name}']`);
		const page = load("['parent' => $event['parentdata']]");
		const table = (key: string, value: string) => ({ type: 'data', data: [{ [key]: 1 }, value] });
		const { data, inline } = await serve(
			{
				'gap/deep/+layout.svelte': '',
				'gap/deep/+layout.server.php': layout('gap'),
				'gap/deep/+page.svelte': '',
				'gap/deep/+page.server.php': page,
				'error/+error.svelte': '',
				'error/deep/+layout.svelte': '',
				'error/deep/+layout.server.php': layout('error'),
				'error/deep/+page.svelte': '',
				'error/deep/+page.server.php': page,
				'kit/+error.svelte': '',
				'kit/deep/+layout.server.js': '',
				'kit/deep/+page.svelte': '',
				'(app)/+layout.svelte': '',
				'(app)/+layout.server.php': layout('app'),
				'(app)/login/+page@.svelte': '',
				'(app)/login/+page.server.php': page,
				'(app)/login/[token]/+page@.svelte': '',
				'(app)/login/[token]/+page.server.php': page,
				'(app)/team/+layout.svelte': '',
				'(app)/team/[id]/+page@(app).svelte': '',
				'(app)/team/[id]/+page.server.php': page
			},
			{
				'/gap/deep': { prerendered: ['/gap/deep'], ids: [0, 2, 3] },
				'/error/deep': { prerendered: ['/error/deep'], ids: [0, 5, 6] },
				'/kit/deep': {
					prerendered: ['/kit/deep'],
					ids: [0, 8, 9],
					nodes: [null, null, table('layout', 'kit'), table('page', 'kit')]
				},
				'/(app)/login': { prerendered: ['/login'], ids: [0, 10] },
				'/(app)/login/[token]': {},
				'/(app)/team/[id]': {}
			},
			{ base }
		);
		const below = (name: string) => [{ layout: name }, { parent: { layout: name } }];
		expect(await data('/gap/deep')).toEqual([null, ...below('gap')]);
		expect(await inline('/gap/deep')).toEqual([null, ...below('gap')]);
		// A folder that only has an error page: an empty position in the data, none in the HTML.
		expect(await data('/error/deep')).toEqual([null, null, ...below('error')]);
		expect(await inline('/error/deep')).toEqual([null, ...below('error')]);
		expect(await data('/kit/deep')).toEqual([null, null, { layout: 'kit' }, { page: 'kit' }]);
		expect(await inline('/kit/deep')).toEqual([null, { layout: 'kit' }, { page: 'kit' }]);
		// `+page@.svelte` leaves the layout out of the page, but its PHP load still runs first.
		expect(await inline('/login/')).toEqual([null, { parent: { layout: 'app' } }]);
		expect(await data('/login/abc')).toEqual([null, { parent: { layout: 'app' } }]);
		expect(await data('/team/1')).toEqual([null, ...below('app')]);
	});

	it('runs a PHP layout guard in a folder without a Svelte layout', async () => {
		const guard = `<?php
function load(array $event): array {
	if (($event['query']['key'] ?? '') !== 'open') throw new SK_Error(403, ['message' => 'closed']);
	return ['guard' => 'passed'];
}
`;
		const page = load("['parent' => $event['parentdata']]");
		const { ask, data, warnings } = await serve(
			{
				'staff/+layout.server.php': guard,
				'staff/area/+page.svelte': '',
				'staff/area/+page.server.php': page,
				'staff/[id]/+page.svelte': '',
				'staff/[id]/+page.server.php': page,
				'moved/[id]/+page.svelte': '',
				'moved/[id]/+page.server.php': `<?php\nfunction load(array $event) { sk_redirect(303, '/staff/7'); }\n`
			},
			{ '/staff/area': { prerendered: ['/staff/area'] }, '/staff/[id]': {}, '/moved/[id]': {} },
			{ base }
		);
		for (const address of ['/staff/area', '/staff/7']) {
			expect((await ask(address)).status, address).toBe(403);
			expect(await data(address), address).toBe(403);
			expect(await data(address + '?key=open')).toEqual([null, { parent: { guard: 'passed' } }]);
		}
		expect(await ask('/moved/7')).toMatchObject({ status: 303, location: '/staff/7' });
		expect(warnings.filter((text) => text.includes('/staff/+layout.server.php'))).toHaveLength(1);
	});
});

describe('js-ssr', () => {
	it('renames handlers without touching methods', async () => {
		const { json } = await serve(
			{
				'api/client/+server.php': `<?php
class Client { function GET() { return 'method'; } }
function GET($event) { return ['body' => [(new Client)->GET(), helper()]]; }
function helper() { return POST([])['body']; }
function POST($event) { return ['body' => 'function']; }
`,
				// TypeScript wins here, so the mistake in the unused PHP file must not matter.
				'api/both/+server.php': '<?php\nfunction get() {}\n',
				'api/both/+server.ts': ''
			},
			{},
			{ mode: 'js-ssr' }
		);
		expect(await json('/api/client/')).toEqual(['method', 'function']);
	});

	it('does not warn about PHP layout data, which only php-static sends', async () => {
		const files = {
			'staff/+layout.server.php': load("['guard' => 'passed']"),
			'staff/area/+page.svelte': '',
			'staff/area/+page.server.php': load("['page' => 'area']")
		};
		const routes = { '/staff/area': { prerendered: ['/staff/area'] } };
		const about = (warnings: string[]) =>
			warnings.filter((text) => text.includes('does not receive'));
		expect(about((await serve(files, routes)).warnings)).toHaveLength(1);
		expect(about((await serve(files, routes, { mode: 'js-ssr' })).warnings)).toEqual([]);
	});
});

describe('documentation', () => {
	it('has PHP examples that work', async () => {
		const readme = fs.readFileSync('README.md', 'utf8');
		const files: Record<string, string> = {};
		for (const [source] of readme.matchAll(/(?<=```php\n)[\s\S]*?(?=```)/g)) {
			const before = readme.slice(0, readme.indexOf(source)).split('\n').slice(-4).join('\n');
			const name = /src\/routes\/([\w/]+\+[\w.]+\.php)/.exec(before + source.split('\n')[0]);
			if (name) files[name[1]] = source;
		}
		expect(Object.keys(files).sort()).toEqual([
			'about/+page.server.php',
			'api/health/+server.php',
			'api/hello/+server.php',
			'contact/+page.server.php'
		]);
		const { json, inline } = await serve(files, {
			'/about': { prerendered: ['/about'] },
			'/contact': { prerendered: ['/contact'] }
		});
		expect(await json('/api/health/')).toEqual({ ok: true });
		expect(await json('/api/hello/')).toEqual({ msg: 'Hello from PHP' });
		expect(await inline('/about')).toEqual([
			null,
			{ title: 'About Us', server_time: expect.any(Number) }
		]);
		expect(await inline('/contact')).toEqual([null, { title: 'Contact' }]);
	});
});

describe('route list', () => {
	it('stops at a PHP endpoint whose parameter needs a JavaScript matcher', async () => {
		const files = {
			'api/[id=integer]/+server.php': endpoint('id'),
			'api/[name]/+server.php': endpoint('name')
		};
		await expect(serve(files, {})).rejects.toThrow('/api/[id=integer]');
		const { json, warnings } = await serve(files, {}, { strict: false });
		expect(warnings.join()).toContain('/api/[id=integer]');
		expect(await json('/api/7')).toEqual({ name: { name: '7' } });
	});

	it('still offers the home page for other routes when no fallback is configured', async () => {
		const { heading } = await serve(
			{ '[slug]/+page.svelte': '', '[slug]/+page.server.php': load('[]') },
			{ '/': { prerendered: ['/'] }, '/[slug]': {} },
			{ fallback: false }
		);
		expect(await heading('/anything')).toBe('/');
	});

	it('does not let a route end the search when PHP cannot check its matcher', async () => {
		const files = { '[slug]/+page.server.php': load("$event['params']") };
		const { data } = await serve(files, { '/[lang=lang]': {}, '/[slug]': {} });
		expect(await data('/anything')).toEqual([null, { slug: 'anything' }]);
	});

	it('orders routes exactly as Kit does', () => {
		const segments = ['a', 'ab', '[p]', '[p=m]', '[[o]]', '[...r]', '[p]-x', 'x-[p]', '(g)'];
		const ids = ['/'];
		for (const first of segments) {
			ids.push(`/${first}`);
			for (const second of segments) {
				ids.push(`/${first}/${second}`);
				if (first !== second) ids.push(`/${first}/${second}/a`, `/a/${first}/${second}`);
			}
		}
		const unique = [...new Set(ids)];
		const kit = sort_routes(unique.map((id) => ({ id }))).map(({ id }: { id: string }) => id);
		expect([...unique].sort(compareRouteIds)).toEqual(kit);
	});
});
