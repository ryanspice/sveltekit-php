import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { unflatten } from 'devalue';
import { compareRoutes, routeOrder, routeMatcher } from '../../adapter/src/utils/routing.ts';
import { build, serve, sort_routes } from '../helpers/php-site.ts';

const load = (result: string) =>
	`<?php\nfunction load(array $event): array { return ${result}; }\n`;
const endpoint = (name: string) =>
	`<?php\nfunction GET(array $event): array { return ['body' => ['${name}' => $event['params']]]; }\nfunction POST(array $event): array { return ['status' => 201, 'body' => ['posted' => $event['params']]]; }\n`;

describe.each(['', '/sites/demo'])('PHP routes with parameters, base path "%s"', (base) => {
	it('keeps priority across prefixes, including a route with no PHP entry', async () => {
		const { ask, json, submit } = await serve(
			{
				'[...rest]/+server.php': endpoint('fallback'),
				'store/[...path]/+server.php': endpoint('store'),
				'(public)/store/café/[id]/+server.php': endpoint('cafe'),
				'store/[x+3a]status/[id]/+server.php': endpoint('status'),
				'store/[[lang]]/products/[id]/+server.php': endpoint('product')
			},
			{ '/store/café/reserved': {}, '/store/private/[key]': {} },
			{ base, fallback: false }
		);
		expect(await json('/store/caf%C3%A9/a%2Fb')).toEqual({ cafe: { id: 'a/b' } });
		expect(await json('/store/:status/ok')).toEqual({ status: { id: 'ok' } });
		expect(await json('/store/products/8')).toEqual({ product: { id: '8' } });
		expect(await json('/store/fr/products/8')).toEqual({ product: { lang: 'fr', id: '8' } });
		expect(await json('/store/other/path')).toEqual({ store: { path: 'other/path' } });
		expect(await json('/storefront/path')).toEqual({ fallback: { rest: 'storefront/path' } });
		for (const address of ['/store/caf%C3%A9/reserved', '/store/private/key']) {
			expect((await ask(address)).status, address).toBe(404);
			expect((await submit(address)).status, address).toBe(404);
		}
	});

	it('still checks sibling files, directories and data handlers before a catch-all', async () => {
		const { ask, data, json } = await serve(
			{
				'news/+page.svelte': '',
				'news/+page.server.php': load("['latest' => 7]"),
				'[...rest]/+server.php': endpoint('fallback')
			},
			{ '/news': { prerendered: ['/news'] } },
			{ base, client: { 'archive.html': 'archive', 'manual/index.html': 'manual' } }
		);
		expect(await ask('/archive')).toMatchObject({ status: 200, text: 'archive' });
		expect(await ask('/manual?lang=en')).toMatchObject({
			status: 301,
			location: `${base}/manual/?lang=en`
		});
		expect((await ask('/manual/')).text).toBe('manual');
		expect(await data('/news')).toEqual([null, { latest: 7 }]);
		expect(await json('/unbuilt/path')).toEqual({ fallback: { rest: 'unbuilt/path' } });
	});

	it('keeps redirects on this site', async () => {
		const { ask, origin } = await serve(
			{
				'[...path]/+page.svelte': '',
				'[...path]/+page.js': "export const trailingSlash = 'always';",
				'[...path]/+page.server.php': load("['any' => true]")
			},
			{ '/[...path]': {} },
			{ base }
		);
		// The slash at the end is the only thing the adapter itself adds to an address.
		for (const address of [
			'/%5Cevil.example',
			'/%2Fevil.example',
			'/%2F%2Fevil.example',
			'//evil.example',
			'/\\evil.example'
		]) {
			const { status, location } = await ask(address);
			expect(status, address).toBe(308);
			expect(location, address).toMatch(/evil\.example\/$/);
			expect(new URL(location!, origin).origin, address).toBe(origin);
		}
		expect((await ask('/_app/immutable/gone.js')).status).toBe(404);
	});

	it('runs PHP endpoints with parameters, groups and escapes, most specific first', async () => {
		const { ask, json, heading, submit } = await serve(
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
			{ base, fallback: true }
		);
		expect(await json('/api/items/42')).toEqual({ item: { id: '42' } });
		expect(await json('/api/items/a%20b/')).toEqual({ item: { id: 'a b' } });
		expect(await json('/api/items/a%2Fb')).toEqual({ item: { id: 'a/b' } });
		expect(await json('/api/items/new/')).toEqual({ new: [] });
		expect(await json('/api/items/new')).toEqual({ new: [] });
		expect(await json('/api/who')).toEqual({ who: [] });
		expect(await json('/api/files/a/b.json')).toEqual({ file: { file: 'a/b.json' } });
		expect(await json('/api/report-7.pdf')).toEqual({ report: { id: '7' } });
		expect(await json('/api/range/3-9')).toEqual({ range: { from: '3', to: '9' } });
		expect(await json('/api/:status/db')).toEqual({ status: { name: 'db' } });
		expect(await heading('/api/items/help')).toBe('app shell');

		const posted = await submit('/api/items/1');
		expect([posted.status, JSON.parse(posted.text)]).toEqual([201, { posted: { id: '1' } }]);
		// A folder without a slash at the end of its address must not lose the body of a request.
		expect((await submit('/api/items/new')).status).toBe(201);
		expect((await ask('/api/items/42', { method: 'DELETE' })).status).toBe(405);
	});

	it('finds data and actions of pages with parameters', async () => {
		const page = `<?php
function load(array $event): array { return ['slug' => $event['params']['slug']]; }
function action_default(array $event): array { return ['type' => 'success', 'data' => $event['params']]; }
`;
		const { ask, data, heading, raw, submit } = await serve(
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
			{ base, fallback: true }
		);
		expect(await data('/blog/hello')).toEqual([null, null, { slug: 'hello' }]);
		expect(await data('/tags/one')).toEqual([null, { tag: 'one' }]);
		expect(await data('/tags/two')).toEqual([null, { tag: 'two' }]);
		expect(await data('/shoes/42')).toEqual([null, { section: 'shoes', item: '42' }]);
		expect(await data('/blog/drafts')).toBe(404);
		expect(await data('/nothing')).toBe(404);

		const { status, text } = await submit('/blog/hello', {}, { enhance: true });
		expect([status, unflatten(JSON.parse(JSON.parse(text).data))]).toEqual([
			200,
			{ slug: 'hello' }
		]);

		// Each address shows its own page. The home page cannot stand in for another route.
		expect(await heading('/')).toBe('/');
		expect(await heading('/tags/one')).toBe('/tags/[tag]');
		expect(await heading('/tags/two')).toBe('app shell');
		expect(await heading('/blog/drafts')).toBe('app shell');
		// The extra slash shows the same page, and names the address that counts.
		const { headers, ...slashed } = await ask('/blog/hello/');
		expect(slashed).toMatchObject({ status: 200, location: null });
		expect(headers.get('link')).toMatch(new RegExp(`${base}/blog/hello>; rel="canonical"$`));
		const odd = await raw(base + '/blog/a<b>/');
		expect(odd.headers.link).toMatch(new RegExp(`${base}/blog/a%3Cb%3E>; rel="canonical"$`));
		// This is not UTF-8, and JavaScript could not read it.
		expect((await ask('/blog/%FF')).status).toBe(400);
	});

	it('gives every address of an optional parameter its own data', async () => {
		const { data, inline } = await serve(
			{
				'+layout.svelte': '',
				'[[lang]]/news/[[page]]/+page.svelte': '',
				'[[lang]]/news/[[page]]/+page.server.php': load("$event['params']")
			},
			{
				'/[[lang]]/news/[[page]]': {
					prerendered: ['/news', '/news/2', '/de/news'],
					nodes: [{ root: 'node' }, null]
				}
			},
			{ base }
		);
		for (const [address, params] of [
			['/news', []],
			['/news/2', { page: '2' }],
			['/de/news', { lang: 'de' }]
		] as const) {
			expect(await inline(address), address).toEqual([{ root: 'node' }, params]);
			expect(await data(address), address).toEqual([{ root: 'node' }, params]);
		}
		// SvelteKit did not render this one, and its JavaScript does not run on the host.
		expect(await data('/de/news/3')).toEqual([null, { lang: 'de', page: '3' }]);
	});

	it('gives layout data the positions Kit uses', async () => {
		const layout = (name: string) => load(`['layout' => '${name}']`);
		const page = load("['parent' => $event['parentdata']]");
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
				'/gap/deep': { prerendered: ['/gap/deep'], nodes: [null, null, null] },
				'/error/deep': { prerendered: ['/error/deep'], nodes: [null, 'empty', null, null] },
				'/kit/deep': {
					prerendered: ['/kit/deep'],
					nodes: [null, 'empty', { layout: 'kit' }, { page: 'kit' }]
				},
				'/(app)/login': { prerendered: ['/login'], nodes: [null, null] },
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
		expect(await inline('/login')).toEqual([null, { parent: { layout: 'app' } }]);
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
				'staff/deep/+layout.svelte': '',
				'staff/deep/er/+page.svelte': '',
				'moved/[id]/+page.svelte': '',
				'moved/[id]/+page.server.php': `<?php\nfunction load(array $event) { sk_redirect(303, '/staff/7'); }\n`
			},
			{
				'/staff/area': { prerendered: ['/staff/area'] },
				'/staff/[id]': {},
				'/staff/deep/er': {},
				'/moved/[id]': {}
			},
			{ base }
		);
		for (const address of ['/staff/area', '/staff/7']) {
			expect((await ask(address)).status, address).toBe(403);
			// SvelteKit sends the error in place of the data of the part that it belongs to.
			expect(await data(address), address).toEqual([
				null,
				{ type: 'error', status: 403, error: { status: 403, message: 'closed' } }
			]);
			expect(await data(address + '?key=open')).toEqual([null, { parent: { guard: 'passed' } }]);
		}
		expect(await data('/staff/deep/er')).toEqual([
			null,
			// The next part of the page below the folder of the guard.
			{ type: 'error', status: 403, error: { status: 403, message: 'closed' } },
			{ type: 'skip' }
		]);
		expect(await ask('/moved/7')).toMatchObject({ status: 303, location: '/staff/7' });
		expect(await data('/moved/7')).toEqual({ type: 'redirect', status: 303, location: '/staff/7' });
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

	it('tells the Node server what the config of SvelteKit says about its address', async () => {
		const options = { mode: 'js-ssr', base: '/base', origin: 'https://built.example' } as const;
		const { out } = await build({ '+page.svelte': '' }, { '/': {} }, options);
		expect(fs.readFileSync(`${out}-server/handler.mjs`, 'utf8')).toContain(
			'const base = "/base";\nconst builtOrigin = "https://built.example";\n'
		);
	});

	it('answers with PHP endpoints that have parameters, and leaves the rest to Node', async () => {
		const { json, has } = await serve(
			{
				'api/items/[id]/+server.php': endpoint('item'),
				'api/items/new/+server.ts': '',
				'[slug]/+page.svelte': ''
			},
			{ '/api/items/new': {}, '/[slug]': {} },
			{ mode: 'js-ssr' }
		);
		expect(await json('/api/items/42')).toEqual({ item: { id: '42' } });
		expect(await json('/api/items/new?a=1')).toMatchObject({ node: '/api/items/new?a=1' });
		expect(await json('/about')).toMatchObject({ node: '/about' });
		expect(await json('/')).toMatchObject({ node: '/' });
		// Servers without the router still find the home page.
		expect(has('index.php')).toBe(true);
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
		expect(about((await build(files, routes)).warnings)).toHaveLength(1);
		expect(about((await build(files, routes, { mode: 'js-ssr' })).warnings)).toEqual([]);
	});
});

describe('route list', () => {
	it('only tries plausible prerendered routes and keeps the order supplied by Kit', () => {
		const unrelated = /^\/other\//;
		const tried = vi.spyOn(unrelated, 'test');
		const routes = [
			{ id: '/(shop)/cafe\u0301/[id]', pattern: /^\/café\/[^/]+\/$/ },
			{ id: '/[[lang]]/café/[item]', pattern: /^(?:\/[^/]+)?\/café\/[^/]+$/ },
			{ id: '/[x+63]afé/[item]', pattern: /^\/café\/[^/]+$/ },
			...Array.from({ length: 500 }, (_, i) => ({ id: `/other/${i}/[id]`, pattern: unrelated })),
			{ id: '/[...rest]', pattern: /^\/.*$/ }
		].map((route) => ({ ...route, prerender: true }));
		const match = routeMatcher(routes);
		expect(match('/café/123/')).toEqual([routes[0], routes[1], routes[2], routes.at(-1)]);
		expect(match('/')).toEqual([routes.at(-1)]);
		expect(tried).not.toHaveBeenCalled();
	});

	it('stops at a PHP endpoint whose parameter needs a JavaScript matcher', async () => {
		const files = {
			'api/[id=integer]/+server.php': endpoint('id'),
			'api/[name]/+server.php': endpoint('name')
		};
		await expect(build(files)).rejects.toThrow('/api/[id=integer]');
		const { json, warnings } = await serve(files, {}, { strict: false });
		expect(warnings.join()).toContain('/api/[id=integer]');
		expect(await json('/api/7')).toEqual({ name: { name: '7' } });
	});

	it('starts the client for a page with parameters when no fallback is configured', async () => {
		const { heading, ask, has } = await serve(
			{ '[slug]/+page.svelte': '', '[slug]/+page.server.php': load('[]') },
			{ '/': { prerendered: ['/'] }, '/[slug]': {} },
			{ fallback: false }
		);
		expect(await heading('/anything')).toBe('app shell');
		// Without the option, addresses that no route matches are not found.
		expect((await ask('/any/thing')).status).toBe(404);
		expect(has('200.html')).toBe(false);
	});

	it('does not let a route end the search when PHP cannot check its matcher', async () => {
		const files = {
			'[slug]/+page.svelte': '',
			'[slug]/+page.server.php': load("$event['params']")
		};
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
		expect(
			unique
				.map(routeOrder)
				.sort(compareRoutes)
				.map(({ id }) => id)
		).toEqual(kit);
	});
});
