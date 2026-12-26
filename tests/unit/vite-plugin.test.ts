import path from 'node:path';
import { describe, expect, it } from 'vitest';
import adapter, { phpLoads } from '../../adapter/src/index.ts';
import { clientKnowsPhp } from '../../adapter/src/build/vite.ts';
import { put } from '../helpers/php-site.ts';
import { fixture } from '../helpers/runtime-security.ts';

const load = '<?php function load() { return []; }';
const guard = "<?php function load(array $event) { return ['user' => 1]; }";
const APP = '/app/.svelte-kit/generated/client-optimized/app.js';
const CLIENT = '/app/node_modules/@sveltejs/kit/src/runtime/client/client.js';

function routes(files: Record<string, string>) {
	const { root } = fixture();
	for (const [name, text] of Object.entries(files)) put(root, path.join('src/routes', name), text);
	return path.join(root, 'src/routes');
}

/** The plugin after Vite started a build, and the files that make `vite build --watch` start another. */
async function started(root: string) {
	const plugin = phpLoads({ routes: root });
	const watched: string[] = [];
	await plugin.buildStart.call({ addWatchFile: (file) => watched.push(file) });
	return { plugin, watched };
}

/** What the client finds in SvelteKit's list of routes after the plugin worked on it. */
async function transform(files: Record<string, string>, table: string, id = APP) {
	const code = `import * as client_hooks from './hooks.js';\n\n${table}\n`;
	const { plugin } = await started(routes(files));
	const changed = plugin.transform(code, id) ?? code;
	const body = changed.replace(/^import.*$/m, '').replaceAll('export const', 'const');
	return new Function(`${body}\nreturn { server_loads, dictionary };`)();
}

describe('the list of routes in the client', () => {
	it('uses the first page that includes each layout and preserves existing server loads', async () => {
		const files: Record<string, string> = { 'shop/+error.svelte': '' };
		const dictionary: Record<string, unknown> = {};
		for (let i = 0; i < 20; i++) {
			const folder = `shop/area-${i}`;
			files[`${folder}/+layout.svelte`] = '';
			files[`${folder}/+layout.server.php`] = load;
			files[`${folder}/login/+page@.svelte`] = '';
			dictionary[`/${folder}/login`] = [100 + i];
			for (const page of ['one', 'two']) {
				files[`${folder}/${page}/+page.svelte`] = '';
				dictionary[`/${folder}/${page}`] = [200 + i, [null, i + 2]];
			}
		}
		const result = await transform(
			files,
			`export const server_loads = [1, 6, 12];
export const dictionary = ${JSON.stringify(dictionary)};`
		);
		expect(result.server_loads).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
		expect(result.dictionary['/shop/area-19/login']).toEqual([~119]);
		expect(result.dictionary['/shop/area-19/two']).toEqual([219, [null, 21]]);
	});

	it('marks what loads its data with PHP, like SvelteKit marks its own loads', async () => {
		const files = {
			'+layout.svelte': '',
			'+layout.server.php': load,
			'+page.svelte': '',
			'blog/[slug]/+page.svelte': '',
			'blog/[slug]/+page.server.php': load,
			'forms/+page.svelte': '',
			// Without a load there is nothing to ask for.
			'forms/+page.server.php': '<?php function action_default() {}',
			'both/+page.svelte': '',
			'both/+page.server.ts': '',
			'both/+page.server.php': load,
			'(app)/+layout.svelte': '',
			'(app)/+layout.server.php': guard,
			'(app)/login/+page@.svelte': '',
			'(app)/team/+layout.svelte': '',
			'(app)/team/+layout.server.ts': '',
			'(app)/team/[id]/+page.svelte': '',
			// This folder only has an error page, which leaves a gap in the list.
			'gap/+error.svelte': '',
			'gap/deep/+layout.svelte': '',
			'gap/deep/+layout.server.php': guard,
			'gap/deep/+page.svelte': '',
			// Nothing here has data for the client, and PHP still has to say who may come in.
			'(members)/+layout.server.php': guard,
			'(members)/account/+page.svelte': '',
			'(members)/+page@.svelte': '',
			'staff/+layout.svelte': '',
			'staff/+layout.server.php': "<?php require 'login.php';",
			'staff/+page.svelte': ''
		};
		const table = `export const server_loads = [4];

export const dictionary = {
		"/": [6],
		"/(app)/login": [7],
		"/(app)/team/[id]": [8,[3,4]],
		"/blog/[slug]": [9],
		"/both": [~10],
		"/forms": [11],
		"/gap/deep": [12,[,5],[,2]],
		"/(members)": [13],
		"/(members)/account": [14],
		"/staff": [15,[6]]
	};`;
		expect(await transform(files, table)).toEqual({
			server_loads: [0, 3, 4, 5],
			dictionary: {
				'/': [6],
				// Its component leaves out the layout, but the guard in PHP still applies.
				'/(app)/login': [~7],
				'/(app)/team/[id]': [8, [3, 4]],
				'/blog/[slug]': [~9],
				'/both': [~10],
				'/forms': [11],
				// eslint-disable-next-line no-sparse-arrays -- This is how SvelteKit writes a gap.
				'/gap/deep': [12, [, 5], [, 2]],
				'/(members)': [~13],
				'/(members)/account': [~14],
				'/staff': [~15, [6]]
			}
		});
	});

	it('stays as it is without PHP loads', async () => {
		const table = 'export const server_loads = [];\nexport const dictionary = { "/": [2] };';
		const { plugin } = await started(routes({ '+page.svelte': '' }));
		expect(plugin.transform(table, APP)).toBeUndefined();
		expect(plugin.transform('__SVELTEKIT_HAS_SERVER_LOAD__', CLIENT)).toBeUndefined();
		// All the same, the adapter can rely on the client from now on.
		expect(clientKnowsPhp()).toBe(true);
	});

	it('is found under every path SvelteKit has for it', async () => {
		const root = routes({ '+page.svelte': '', '+page.server.php': load });
		const table = 'export const server_loads = [];\nexport const dictionary = { "/": [2] };';
		for (const [id, isTable] of [
			[APP, true],
			['C:\\app\\.svelte-kit\\generated\\client-optimized\\app.js', true],
			['/app/.svelte-kit/generated/build/client-optimized/app.js?v=1', true],
			['/app/.svelte-kit/generated/client/app.js', false],
			['/app/src/lib/app.js', false]
		] as const) {
			const { plugin } = await started(root);
			expect(clientKnowsPhp()).toBe(false);
			const code = plugin.transform(table, id);
			expect([code?.includes('Added by sveltekit-php') ?? false, clientKnowsPhp()], id).toEqual([
				isTable,
				isTable
			]);
		}
	});

	it('keeps the part of the client that asks for data', async () => {
		const { plugin } = await started(routes({ '+page.svelte': '', '+page.server.php': load }));
		const code = 'if (__SVELTEKIT_HAS_SERVER_LOAD__) ask();';
		expect(plugin.transform(code, CLIENT)).toBe('if (true) ask();');
		expect(plugin.transform(code, '/app/node_modules/other/client.js')).toBeUndefined();
	});
});

describe('vite build --watch', () => {
	it('builds again when PHP changes, and reads it again', async () => {
		const files = { '+page.svelte': '', 'api/+server.php': '<?php function GET() {}' };
		const root = routes({ ...files, '+page.server.php': '<?php function action_default() {}' });
		const { plugin, watched } = await started(root);
		expect(watched.sort()).toEqual([
			path.join(root, '+page.server.php'),
			path.join(root, 'api/+server.php')
		]);
		expect(plugin.transform('', APP)).toBeUndefined();

		put(root, '+page.server.php', load);
		await plugin.buildStart.call({ addWatchFile() {} });
		expect(plugin.transform('', APP)).toContain('["/"]');
	});
});

describe('the plugin', () => {
	type WithVite = { vite?: (context: object) => { plugins: Array<{ name: string }> } };

	it('comes with the adapter in php-static mode, for SvelteKit 3', () => {
		const { vite } = adapter() as unknown as WithVite;
		const { plugins } = vite!({ config: { files: { routes: 'src/routes' } } });
		expect(plugins).toMatchObject([
			{ name: 'sveltekit-php:loads', apply: 'build', enforce: 'pre' }
		]);
		// In js-ssr mode PHP does not load data for pages.
		expect((adapter({ mode: 'js-ssr' }) as unknown as WithVite).vite).toBeUndefined();
	});
});
