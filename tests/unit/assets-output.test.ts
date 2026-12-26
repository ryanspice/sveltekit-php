import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import adapter from '../../adapter/src/index.ts';
import { build, put } from '../helpers/php-site.ts';
import { fixture } from '../helpers/runtime-security.ts';

const files = { '+page.svelte': '' };
const pages = { '/': { prerendered: ['/'] } };
const SCRIPT = '_app/immutable/entry/start.js';

const previousRoots = process.env.SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS;
let external = '';
afterEach(() => {
	if (previousRoots === undefined) delete process.env.SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS;
	else process.env.SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS = previousRoots;
	if (external) fs.rmSync(external, { recursive: true, force: true });
	external = '';
});

describe('the directories of a build', () => {
	it('keeps the client with a custom output unless a separate destination was requested', async () => {
		const { platform } = await adapter({ out: 'custom' }).emulate!();
		expect(await platform!({ config: {}, prerender: false })).toMatchObject({
			php: { output: { out: 'custom', assets: 'custom' } }
		});

		const assets = path.join(fixture().root, 'client');
		const own = 'Header set X-Site "example"';
		const split = await build(files, pages, {
			assets,
			client: { '.htaccess': own, 'robots.txt': 'ok' }
		});
		for (const file of [SCRIPT, '_app/version.json', 'robots.txt']) {
			expect(fs.existsSync(path.join(assets, file)), file).toBe(true);
			expect(split.has(file), file).toBe(false);
		}
		expect(split.has('index.php')).toBe(true);
		expect(split.read('.htaccess')).toContain(own);
		expect(split.read('.htaccess')).toContain('RewriteEngine On');
	});

	it('are emptied first, so that nothing stays from the last build', async () => {
		const { root } = fixture();
		const [out, assets] = ['out', 'assets'].map((name) => path.join(root, name));
		put(out, 'old/index.php', 'old');
		put(assets, 'old.js', 'old');
		const { has } = await build(files, pages, { out, assets, mode: 'js-ssr' });
		expect(has('old')).toBe(false);
		expect(fs.existsSync(path.join(assets, 'old.js'))).toBe(false);
		expect(has('index.php')).toBe(true);
		// The app for Node is private, and stays out of the public files.
		expect(has('server')).toBe(false);
		put(`${out}-server`, 'old.js', 'old');
		await build(files, pages, { out, assets, mode: 'js-ssr' });
		expect(fs.existsSync(`${out}-server/handler.mjs`)).toBe(true);
		expect(fs.existsSync(`${out}-server/old.js`)).toBe(false);
	});

	it('get the files of the client where PHP and Apache look for them', async () => {
		const { root } = fixture();
		const assets = path.join(root, 'assets');
		const ssr = await build(files, pages, { assets, mode: 'js-ssr' });
		expect(ssr.has(SCRIPT)).toBe(true);
		expect(fs.existsSync(path.join(assets, SCRIPT))).toBe(true);
		// The option can also name the server that the app loads its files from.
		const cdn = await build(files, pages, { assets: 'https://cdn.example.test/assets' });
		expect(cdn.has(SCRIPT)).toBe(true);
	});

	it('are both compressed, when there are two', async () => {
		const { root } = fixture();
		const assets = path.join(root, 'assets');
		const compressed = async (precompress: boolean) =>
			(await build(files, pages, { assets, precompress })).calls.filter((call) =>
				call.startsWith('compress')
			);
		expect(await compressed(false)).toEqual([]);
		expect(await compressed(true)).toEqual(['compress out', 'compress assets']);
	});
});

describe('directories that a build must not empty', () => {
	it('keep their files', async () => {
		const { root } = fixture();
		const out = path.join(root, 'out');
		const server = `${out}-server`;
		put(server, 'preserve.txt', 'EXISTING');
		put(out, 'site.txt', 'SITE');
		const attempt = (assets: string) => build(files, pages, { mode: 'js-ssr', out, assets });
		for (const assets of [server, path.join(server, 'public'), root]) {
			await expect(attempt(assets), assets).rejects.toThrow(
				'private server output must not overlap public assets'
			);
		}
		// Somebody else could have made this one.
		await expect(attempt(path.join(root, 'assets'))).rejects.toThrow(
			'refusing to clean an unowned private server directory'
		);
		expect(fs.readFileSync(path.join(server, 'preserve.txt'), 'utf8')).toBe('EXISTING');
		expect(fs.readFileSync(path.join(out, 'site.txt'), 'utf8')).toBe('SITE');
	});

	it('are the project, and all that is outside of it and not named', async () => {
		await expect(build(files, pages, { out: process.cwd() })).rejects.toThrow(
			/Unsafe build target for out/
		);
		external = fs.mkdtempSync(path.join(path.dirname(process.cwd()), '.sk-php-external-'));
		const out = path.join(external, 'sites', 'example.com', 'build');
		delete process.env.SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS;
		await expect(build(files, pages, { out })).rejects.toThrow(/Unsafe build target for out/);
		process.env.SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS = external;
		expect((await build(files, pages, { out })).has('index.php')).toBe(true);
	});

	it('are left alone when the app has a mistake in it', async () => {
		const { root } = fixture();
		const out = path.join(root, 'out');
		put(out, 'index.php', 'the last good build');
		const broken = { ...files, 'api/+server.php': '<?php function Get() {}' };
		await expect(build(broken, pages, { out })).rejects.toThrow('Unsupported PHP handler export');
		await expect(
			build({ ...files, '_app/+server.php': '<?php function GET() {}' }, pages, { out })
		).rejects.toThrow('reserved route collision');
		expect(fs.readFileSync(path.join(out, 'index.php'), 'utf8')).toBe('the last good build');
	});
});

describe('a build that belongs to another site', () => {
	it('is stopped by what its files must and must not contain', async () => {
		const identity = (required: string[], forbidden: string[]) =>
			build(
				files,
				{ '/': { prerendered: ['/'], body: '<i class="skin--a">' } },
				{
					buildIdentity: { name: 'skin', required, forbidden }
				}
			);
		await expect(identity(['skin--b'], [])).rejects.toThrow(
			'Build identity contract "skin" failed'
		);
		await expect(identity([], ['skin--a'])).rejects.toThrow(
			'Build identity contract "skin" failed'
		);
		const { read } = await identity(['skin--a'], ['skin--b']);
		expect(JSON.parse(read('_runtime/build-stamp.json'))).toMatchObject({
			mode: 'php-static',
			buildIdentity: { name: 'skin', requiredMarkers: ['skin--a'], forbiddenMarkers: ['skin--b'] }
		});
	});
});

describe('what the adapter tells SvelteKit', () => {
	it('has its name, what it supports, and a platform for development', async () => {
		const php = adapter();
		const node = adapter({ mode: 'js-ssr' });
		expect(php.name).toBe('sveltekit-php');
		const route = { route: { id: '/' }, config: {} } as never;
		expect(() => php.supports!.read!(route)).toThrow(
			'$app/server read is not supported in php-static'
		);
		expect(node.supports!.read!(route)).toBe(true);
		expect(() => php.supports!.instrumentation!()).toThrow(
			'instrumentation.server.js is not supported'
		);
		expect(node.supports!.instrumentation!()).toBe(true);
		const { platform } = await node.emulate!();
		expect(await platform!({ config: {}, prerender: true })).toMatchObject({
			php: { adapter: 'sveltekit-php', mode: 'js-ssr', prerendering: true }
		});
	});
});
