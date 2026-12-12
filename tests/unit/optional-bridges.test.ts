import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Builder } from '@sveltejs/kit';
import adapter from '../../adapter/src/index.ts';
import { canOmitPageBridges } from '../../adapter/src/utils/bridges.ts';
import { normalizeAdapterOptions } from '../../adapter/src/utils/options.ts';
import { fixture, port, start } from '../helpers/runtime-security';

function put(root: string, file: string, text: string) {
	const target = path.join(root, file);
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.writeFileSync(target, text);
}

function builder(root: string, base: string) {
	const routes = path.join(root, 'src/routes');
	put(routes, '+layout.ts', 'export const prerender = true; export const csr = false;');
	put(routes, '+page.svelte', '<h1>Home</h1>');
	put(routes, 'about/+page.svelte', '<h1>About</h1>');
	return {
		log: { minor() {}, warn() {}, error() {} },
		rimraf: (dir: string) => fs.rmSync(dir, { recursive: true, force: true }),
		mkdirp: (dir: string) => fs.mkdirSync(dir, { recursive: true }),
		getBuildDirectory: (name: string) => path.join(root, '.svelte-kit', name),
		writeClient: () => [],
		writePrerendered: (dest: string) => {
			put(dest, 'index.html', '<!doctype html><html><head></head><body>HOME</body></html>');
			put(dest, 'about.html', '<!doctype html><html><head></head><body>ABOUT</body></html>');
		},
		copy: (src: string, dest: string) => {
			fs.mkdirSync(path.dirname(dest), { recursive: true });
			fs.cpSync(src, dest, { recursive: true });
		},
		compress() {},
		generateFallback() {},
		writeServer: (dest: string) => put(dest, 'index.js', ''),
		generateManifest: () => '{}',
		config: { kit: { paths: { base, assets: '' }, files: { routes } } },
		routes: [
			{ id: '/', pattern: /^\/$/, prerender: true },
			{ id: '/about', pattern: /^\/about\/?$/, prerender: true }
		],
		prerendered: {
			pages: new Map([
				[base + '/', { file: 'index.html' }],
				[base + '/about', { file: 'about.html' }]
			])
		}
	} as unknown as Builder & { config: { kit: { files: { routes: string } } } };
}

describe('optional page bridges', () => {
	for (const base of ['', '/sites/demo']) {
		it(
			'serves a grouped or optional-language index with data-only POST compatibility under ' + base,
			async () => {
				const f = fixture();
				const b = builder(f.root, base);
				const out = path.join(f.root, 'build');
				const dir = path.join(out, base);
				b.routes[0] = { ...b.routes[0], id: '/(shop)/[[lang]]', pattern: /^\/(?:[a-z]{2}\/?)?$/ };
				const emit = b.writePrerendered;
				b.writePrerendered = (dest: string) => {
					const res = emit(dest);
					put(dest, '__data.json', '{"type":"data","nodes":[null,null]}');
					return res;
				};
				await adapter({ out, assets: out, basePath: base }).adapt(b);
				expect(fs.existsSync(path.join(dir, '__data.template.json'))).toBe(false);
				expect(fs.existsSync(path.join(dir, '__data.json'))).toBe(false);
				expect(fs.readFileSync(path.join(dir, '__action.php'), 'utf8')).toContain(
					'$skMissingActionDirectory'
				);
				const origin = `http://127.0.0.1:${await port()}`;
				await start(
					f,
					'php',
					['-n', '-S', origin.slice(7), '-t', out, path.join(out, 'router.php')],
					origin,
					{ SK_BASE_PATH: base, SK_ORIGIN: origin }
				);
				const home = origin + base + '/';
				expect(await (await fetch(home)).text()).toContain('HOME');
				expect((await fetch(home + '__data.json')).status).toBe(200);
				expect((await fetch(home + '__action')).status).toBe(405);
				expect((await fetch(home + 'unlisted/')).status).toBe(404);
				for (const target of [home, home + 'index.php', home + '__action']) {
					const post = (requestOrigin: string) =>
						fetch(target, {
							method: 'POST',
							headers: { Origin: requestOrigin, 'x-sveltekit-action': 'true' }
						});
					expect((await post('https://foreign.example')).status).toBe(403);
					const denied = await post(origin);
					expect(denied.status).toBe(404);
					expect(await denied.json()).toMatchObject({
						type: 'error',
						status: 404,
						error: { message: 'Action not found' }
					});
					expect((await fetch(target, { method: 'PUT', headers: { Origin: origin } })).status).toBe(
						405
					);
				}
			}
		);
		it('shares the endpoint implementation under ' + base, async () => {
			const f = fixture();
			const b = builder(f.root, base);
			const out = path.join(f.root, 'build');
			for (const part of ['catalog', 'nested/status']) {
				put(
					b.config.kit.files.routes,
					part + '/+server.php',
					`<?php function GET($event) { return ['body'=>['name'=>'${part}','id'=>$event['route']->id]]; }`
				);
				b.routes.push({
					id: '/' + part,
					pattern: new RegExp('^/' + part + '/?$'),
					prerender: false
				} as (typeof b.routes)[number]);
			}
			await adapter({ out, assets: out, basePath: base, strict: false }).adapt(b);
			const origin = `http://127.0.0.1:${await port()}`;
			await start(
				f,
				'php',
				['-n', '-S', origin.slice(7), '-t', out, path.join(out, 'router.php')],
				origin,
				{ SK_BASE_PATH: base }
			);
			expect(fs.readFileSync(path.join(out, '_runtime/api.php'), 'utf8')).toContain(
				'function sk_api_param'
			);
			expect([403, 404]).toContain((await fetch(origin + base + '/_runtime/api.php')).status);
			const ids = new Set<string>();
			for (const part of ['catalog', 'nested/status']) {
				const text = fs.readFileSync(path.join(out, base, part, 'index.php'), 'utf8');
				expect(text).not.toContain('function sk_api_param');
				expect(text).toContain('_runtime/api.php');
				const url = origin + base + '/' + part + '/';
				const response = await fetch(url);
				expect(response.status).toBe(200);
				const result = await response.json();
				expect(result.name).toBe(part);
				ids.add(result.id);
				const head = await fetch(url, { method: 'HEAD' });
				expect(head.status).toBe(200);
				expect(await head.text()).toBe('');
				expect((await fetch(url.replace(/\/$/, ''), { method: 'DELETE' })).status).toBe(405);
			}
			expect(ids.size).toBe(2);
		});
	}
	it('retains handlers when two route patterns overlap', async () => {
		const f = fixture();
		const b = builder(f.root, '');
		const out = path.join(f.root, 'build');
		put(b.config.kit.files.routes, '[longslug]/+page.svelte', '<p>Dynamic</p>');
		b.routes.push({
			id: '/[longslug]',
			pattern: /^\/([^/]+?)\/?$/,
			prerender: true
		} as (typeof b.routes)[number]);
		await adapter({ out, assets: out }).adapt(b);
		expect(fs.existsSync(path.join(out, 'about/__data.php'))).toBe(true);
		expect(fs.existsSync(path.join(out, 'about/__action.php'))).toBe(true);
		expect(fs.existsSync(path.join(out, '__data.php'))).toBe(false);
	});
	it('validates the omission option', () => {
		expect(() => normalizeAdapterOptions({ omitUnusedBridges: 'yes' as never })).toThrow(
			/omitUnusedBridges/
		);
	});
	it.each([
		['+page.server.php', '<?php function action_default($event) { return []; }'],
		['+layout.server.php', '<?php function load($event) { return []; }'],
		['+page.server.ts', 'export const actions = { default: () => ({}) };'],
		['+layout.server.ts', 'export const load = () => ({});'],
		['+page.ts', 'export const load = () => ({});'],
		['+page.ts', 'export { load } from "./data";'],
		['+page.ts', 'export const csr = true;'],
		['+page.ts', 'export const csr = process.env.CSR === "true";'],
		['+page.ts', 'export const ssr = false;'],
		['+page@.svelte', '<h1>Reset</h1>'],
		['+server.php', '<?php function POST($event) { return []; }']
	])('retains unsupported or needed bridges for %s: %s', async (file, source) => {
		const f = fixture();
		const b = builder(f.root, '');
		put(b.config.kit.files.routes, 'about/' + file, source);
		expect(await canOmitPageBridges(b.routes[1], b.config.kit.files.routes)).toBe(false);
	});
	it('retains unknown, non-prerendered and CSR-default routes; honors page overrides', async () => {
		const f = fixture();
		const b = builder(f.root, '');
		const root = b.config.kit.files.routes;
		expect(await canOmitPageBridges(null, root)).toBe(false);
		expect(await canOmitPageBridges({ ...b.routes[1], prerender: 'auto' }, root)).toBe(false);
		put(root, '+layout.ts', 'export const prerender = true;');
		expect(await canOmitPageBridges(b.routes[1], root)).toBe(false);
		put(root, 'about/+page.ts', '// no client router\nexport const csr = false');
		expect(await canOmitPageBridges(b.routes[1], root)).toBe(true);
	});

	for (const base of ['', '/sites/demo']) {
		for (const option of [undefined, 'auto', false, true] as const) {
			const enabled = option !== false;
			it(`emits compatible output and HTTP methods with option=${option}, base=${base || '/'}`, async () => {
				const f = fixture();
				const b = builder(f.root, base);
				const out = path.join(f.root, 'build');
				await adapter({ out, assets: out, basePath: base, omitUnusedBridges: option }).adapt(b);
				for (const route of ['', 'about']) {
					for (const name of ['__data.php', '__action.php']) {
						expect(fs.existsSync(path.join(out, base, route, name))).toBe(!enabled);
					}
				}
				expect(fs.existsSync(path.join(out, '_runtime/compat.php'))).toBe(true);
				for (const filename of ['request.php', 'data.php', 'action.php']) {
					expect(fs.existsSync(path.join(out, '_runtime', filename))).toBe(!enabled);
				}
				if (!enabled) {
					for (const route of ['', 'about']) {
						const dir = path.join(out, base, route);
						const data = fs.readFileSync(path.join(dir, '__data.php'), 'utf8');
						const action = fs.readFileSync(path.join(dir, '__action.php'), 'utf8');
						expect(data).toContain('_runtime/data.php');
						expect(action).toContain('_runtime/action.php');
						expect(data).not.toContain('function sk_apply_loads');
						expect(action).not.toContain('function sk_action_serialize');
						expect(data.length + action.length).toBeLessThan(3000);
					}
				}
				const allFiles = (dir: string): string[] =>
					fs
						.readdirSync(dir, { withFileTypes: true })
						.flatMap((e) =>
							e.isDirectory() ? allFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]
						);
				if (enabled)
					expect(allFiles(out).filter((f) => f.endsWith('__data.template.json'))).toEqual([]);
				expect(
					fs.readFileSync(path.join(out, '.htaccess'), 'utf8').includes('__data.php [QSA,L]')
				).toBe(!enabled);
				const origin = `http://127.0.0.1:${await port()}`;
				await start(
					f,
					'php',
					['-n', '-S', origin.slice(7), '-t', out, path.join(out, 'router.php')],
					origin,
					{ SK_BASE_PATH: base }
				);
				for (const file of ['request.php', 'data.php', 'action.php']) {
					const result = await fetch(origin + base + '/_runtime/' + file);
					expect([403, 404]).toContain(result.status);
				}
				if (!enabled) {
					const response = await fetch(origin + base + '/about/__data.json');
					expect(response.status).toBe(200);
					expect(await response.json()).toHaveProperty('type', 'data');
				}
				for (const route of ['/', '/about', '/about?hello=world']) {
					const get = await fetch(origin + base + route);
					expect(get.status).toBe(200);
					expect(await get.text()).toContain(route === '/' ? 'HOME' : 'ABOUT');
					const head = await fetch(origin + base + route, { method: 'HEAD' });
					expect(head.status).toBe(200);
					expect(await head.text()).toBe('');
					if (enabled)
						for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
							const response = await fetch(origin + base + route, { method });
							expect(response.status, method + route).toBe(405);
							expect(response.headers.get('allow')).toBe('GET, HEAD');
							expect(await response.text()).not.toContain('HOME');
						}
				}
				if (enabled) {
					for (const route of ['/__data.json', '/about/__action', '/unknown']) {
						expect((await fetch(origin + base + route)).status, route).toBe(404);
					}
					for (const route of ['/_runtime/compat.php', '/_protected/test.php', '/.env']) {
						expect([403, 404]).toContain((await fetch(origin + base + route)).status);
					}
					const slash = await fetch(origin + base + '/about/?q=1', {
						redirect: 'manual',
						method: 'POST'
					});
					expect(slash.status).toBe(308);
					expect(slash.headers.get('location')).toBe(base + '/about?q=1');
					const direct = await fetch(origin + base + '/about/index.php', { method: 'POST' });
					expect(direct.status).toBe(405);
				}
			}, 20000);
		}
	}
	it('retains bridges in mixed builds, including working PHP actions and data loads', async () => {
		const f = fixture();
		const b = builder(f.root, '');
		put(
			b.config.kit.files.routes,
			'about/+page.server.php',
			'<?php\nfunction load($event) { return ["answer" => 42]; }\nfunction action_default($event) { return ["saved" => true]; }'
		);
		const out = path.join(f.root, 'build');
		await adapter({ out, assets: out, omitUnusedBridges: true }).adapt(b);
		expect(fs.existsSync(path.join(out, '__data.php'))).toBe(false);
		expect(fs.existsSync(path.join(out, 'about/__data.php'))).toBe(true);
		expect(fs.existsSync(path.join(out, 'about/__action.php'))).toBe(true);
		expect(fs.readFileSync(path.join(out, '.htaccess'), 'utf8')).toContain(
			'RewriteCond %1/__data.php -f'
		);
		const origin = `http://127.0.0.1:${await port()}`;
		await start(
			f,
			'php',
			['-n', '-S', origin.slice(7), '-t', out, path.join(out, 'router.php')],
			origin,
			{ SK_ORIGIN: origin }
		);
		const data = await fetch(origin + '/about/__data.json');
		expect(data.status).toBe(200);
		expect(await data.text()).toContain('42');
		const foreign = await fetch(origin + '/about', {
			method: 'POST',
			headers: { origin: 'https://other.example' }
		});
		expect(foreign.status).toBe(403);
		const action = await fetch(origin + '/about', {
			method: 'POST',
			headers: { origin, accept: 'application/json', 'x-sveltekit-action': 'true' }
		});
		expect(action.status).toBe(200);
		expect(await action.text()).toContain('saved');
	});
	it.each(['csr', 'data', 'bootstrap', 'auto-base', 'adapter-ssr-off'])(
		'retains emitted bridges for %s configurations',
		async (kind) => {
			const f = fixture();
			const b = builder(f.root, '');
			if (kind === 'csr') put(b.config.kit.files.routes, '+page.ts', 'export const csr = true;');
			const writePrerendered = b.writePrerendered;
			b.writePrerendered = (dest: string) => {
				const files = writePrerendered(dest);
				if (kind === 'data') put(dest, '__data.json', '{"type":"data","nodes":[]}');
				if (kind === 'bootstrap')
					put(
						dest,
						'index.html',
						'<script>__sveltekit_test = {}; const data = [null, null];</script>'
					);
				return files;
			};
			const out = path.join(f.root, 'build');
			await adapter({
				out,
				assets: out,
				omitUnusedBridges: true,
				baseMode: kind === 'auto-base' ? 'auto' : 'fixed',
				ssr: kind !== 'adapter-ssr-off'
			}).adapt(b);
			expect(fs.existsSync(path.join(out, '__data.php'))).toBe(true);
			expect(fs.existsSync(path.join(out, '__action.php'))).toBe(true);
			if (kind === 'bootstrap' || kind === 'data') {
				const origin = `http://127.0.0.1:${await port()}`;
				await start(
					f,
					'php',
					['-n', '-S', origin.slice(7), '-t', out, path.join(out, 'router.php')],
					origin
				);
				const response = await fetch(origin + (kind === 'data' ? '/__data.json' : '/'));
				expect(response.status).toBe(200);
				const body = await response.text();
				expect(body).not.toMatch(/Fatal error|Uncaught Error/);
				if (kind === 'data') expect(body).toContain('"type":"data"');
			}
		}
	);
	it('retains js-ssr output and sidecar routing with the option enabled', async () => {
		const f = fixture();
		for (const enabled of [false, true]) {
			const b = builder(f.root, '');
			const out = path.join(f.root, enabled ? 'on' : 'off');
			await adapter({ mode: 'js-ssr', out, assets: out, omitUnusedBridges: enabled }).adapt(b);
			expect(fs.existsSync(path.join(out, '_runtime/compat.php'))).toBe(true);
			expect(fs.existsSync(out + '-server/handler.mjs')).toBe(true);
		}
		for (const name of ['index.php', 'router.php', '.htaccess', 'index.html', 'about/index.html']) {
			expect(fs.readFileSync(path.join(f.root, 'on', name))).toEqual(
				fs.readFileSync(path.join(f.root, 'off', name))
			);
		}
	});
	it('re-emits bridges when an eligible page gains a server load on a subsequent build', async () => {
		const f = fixture();
		const b = builder(f.root, '');
		const out = path.join(f.root, 'build');
		const options = { out, assets: out, omitUnusedBridges: true };
		await adapter(options).adapt(b);
		expect(fs.existsSync(path.join(out, 'about/__data.php'))).toBe(false);
		put(
			b.config.kit.files.routes,
			'about/+page.server.php',
			'<?php function load($event) { return ["fresh" => 73]; }'
		);
		await adapter(options).adapt(b);
		for (const name of ['__data.php', '__action.php'])
			expect(fs.existsSync(path.join(out, 'about', name))).toBe(true);
		expect(fs.readFileSync(path.join(out, 'about/__data.php'), 'utf8')).toContain('_protected');
		const origin = `http://127.0.0.1:${await port()}`;
		await start(
			f,
			'php',
			['-n', '-S', origin.slice(7), '-t', out, path.join(out, 'router.php')],
			origin
		);
		const data = await fetch(origin + '/about/__data.json');
		expect(data.status).toBe(200);
		expect(await data.text()).toContain('73');
	});
	it('preserves a JS-like code sample without invoking the full data bootstrap on eligible pages', async () => {
		const f = fixture();
		const b = builder(f.root, '');
		b.writePrerendered = (dest: string) => {
			put(dest, 'index.html', '<pre>const data = [1, 2];</pre>');
			put(dest, 'about.html', '<pre>data: { example: true }</pre>');
			return [];
		};
		const out = path.join(f.root, 'build');
		await adapter({ out, assets: out, omitUnusedBridges: true }).adapt(b);
		const home = fs.readFileSync(path.join(out, 'index.php'), 'utf8');
		expect(home).toContain('<pre>const data = [1, 2];</pre>');
		expect(home).not.toContain('__data.php');
	});
});
