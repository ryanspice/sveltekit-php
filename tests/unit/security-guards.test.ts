import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	assertRemoteFunctionsUnsupported,
	assertSafeBuildTarget,
	normalizeSafeExternalRoots,
	resolveBuildIdentityContract,
	validateReservedRouteIds
} from '../../adapter/src/utils/guards.ts';
import type { Builder, Route } from '../../adapter/src/types.js';
import { directoryReader, mapFiles } from '../../adapter/src/utils/fs.ts';
import { readRouteFiles } from '../../adapter/src/utils/routing.ts';
import { fixture } from '../helpers/runtime-security.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function makeRoute(id: string): Route {
	return { id, pattern: /.*/, prerender: true };
}

function fakeBuilder(routes: Route[] = [], kit: Record<string, unknown> = {}): Builder {
	return {
		routes,
		log: {
			warn: () => {},
			minor: () => {},
			error: () => {}
		},
		rimraf: () => {},
		mkdirp: () => {},
		getBuildDirectory: (name) => name,
		writeClient: () => [],
		writePrerendered: () => {},
		copy: () => {},
		compress: () => {},
		generateFallback: () => {},
		writeServer: () => {},
		generateManifest: () => '{}',
		config: {
			kit: {
				files: {
					routes: path.join(repoRoot, 'src', 'routes')
				},
				paths: { base: '' },
				...kit
			}
		},
		prerendered: { pages: new Map() }
	};
}

describe('normalizeSafeExternalRoots', () => {
	it('parses JSON array input and resolves absolute paths', () => {
		const roots = normalizeSafeExternalRoots(JSON.stringify(['B:/tmp/out', 'C:/other']));
		expect(roots).toEqual([path.resolve('B:/tmp/out'), path.resolve('C:/other')]);
	});

	it('parses semicolon-separated input', () => {
		const roots = normalizeSafeExternalRoots(`B:/tmp/a;${path.join('C:', 'other')}`);
		expect(roots.length).toBe(2);
	});

	it('returns empty array for empty input', () => {
		expect(normalizeSafeExternalRoots('')).toEqual([]);
		expect(normalizeSafeExternalRoots(undefined)).toEqual([]);
	});
});

describe('validateReservedRouteIds', () => {
	it.each([
		'/_app/hacked',
		'/_runtime',
		'/server/x',
		'/adapter',
		'/router.php',
		'/(group)/_app/x',
		'/api/_protected/x',
		'/_PROTECTED',
		'/x/_page.php',
		'/x/index.php',
		'/x/data.server.js',
		'/.git/x',
		'/x/.well-known/y'
	])('stops at %s, which would hide or show files of the server', (id) => {
		expect(() => validateReservedRouteIds([makeRoute(id)], true, fakeBuilder())).toThrow(
			/reserved route collision/
		);
	});

	it('throws on reserved route files and parent traversal in strict mode', () => {
		expect(() => validateReservedRouteIds([makeRoute('/api/__data')], true, fakeBuilder())).toThrow(
			/reserved route collision/
		);
		expect(() => validateReservedRouteIds([makeRoute('/a/../b')], true, fakeBuilder())).toThrow(
			/reserved route collision/
		);
	});

	it('reserves the configured client directory only at the root', () => {
		const builder = fakeBuilder([], { appDir: 'client.v2' });
		expect(() =>
			validateReservedRouteIds([makeRoute('/(site)/CLIENT.v2/info')], true, builder)
		).toThrow(/reserved route collision/);
		expect(() =>
			validateReservedRouteIds(
				[makeRoute('/docs/client.v2'), makeRoute('/client-v2')],
				true,
				builder
			)
		).not.toThrow();
	});

	it('does not throw for clean routes', () => {
		expect(() =>
			validateReservedRouteIds(
				[
					'/blog/[slug]',
					'/api/hello',
					'/api/server/status',
					'/docs/adapter',
					'/.well-known/thing',
					'/[...rest]',
					'/_protected-area'
				].map(makeRoute),
				true,
				fakeBuilder()
			)
		).not.toThrow();
	});

	it('warns instead of throwing when strict is false', () => {
		expect(() =>
			validateReservedRouteIds([makeRoute('/_protected/x')], false, fakeBuilder())
		).not.toThrow();
	});
});

describe('assertRemoteFunctionsUnsupported', () => {
	it('checks overlapping roots once per build and keeps the route scan independent of exclusions', async () => {
		const { root } = fixture();
		const routes = path.join(root, 'custom');
		const lib = path.join(routes, 'deep');
		mkdirSync(lib, { recursive: true });
		mkdirSync(path.join(routes, 'build'));
		writeFileSync(path.join(routes, 'build', 'ignore.remote.ts'), '');
		writeFileSync(path.join(lib, '+page.svelte'), '');
		const builder = fakeBuilder([], { files: { routes, lib } });
		const read = directoryReader();
		await expect(assertRemoteFunctionsUnsupported(builder, read)).resolves.toBeUndefined();
		const files = await readRouteFiles(routes, read);
		expect(files.get('build')).toEqual(['ignore.remote.ts']);
		expect(files.get('deep')).toEqual(['+page.svelte']);

		writeFileSync(path.join(lib, 'new.remote.ts'), '');
		await expect(assertRemoteFunctionsUnsupported(builder)).rejects.toThrow(/new\.remote\.ts/);
	});

	it('finishes outstanding file work before reporting the first failure in input order', async () => {
		const finished: number[] = [];
		const work = mapFiles([1, 2, 3], async (item) => {
			if (item !== 2) await Promise.resolve();
			finished.push(item);
			if (item < 3) throw new Error('failure ' + item);
		});
		await expect(work).rejects.toThrow('failure 1');
		expect(finished).toEqual([2, 1, 3]);
	});

	it('passes when remote functions are disabled and no .remote files exist', async () => {
		await expect(assertRemoteFunctionsUnsupported(fakeBuilder())).resolves.toBeUndefined();
	});

	it('throws when kit.experimental.remoteFunctions is enabled', async () => {
		const builder = fakeBuilder([], { experimental: { remoteFunctions: true } });
		await expect(assertRemoteFunctionsUnsupported(builder)).rejects.toThrow(
			/remote functions are not supported/
		);
	});
});

describe('a folder that a build may empty', () => {
	const home = os.homedir();
	const check = (target: string, sources = ['src/routes']) =>
		assertSafeBuildTarget(target, 'out', sources);

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
	});

	it('is in the project, or in a folder for temporary files', () => {
		for (const target of ['build', 'dist/site', path.join(os.tmpdir(), 'site')]) {
			expect(() => check(target), target).not.toThrow();
		}
		expect(() => check(path.join(repoRoot, '../other/build'))).toThrow('Unsafe build target');
	});

	it('is not a disk, the project, a folder around it or one with its sources', () => {
		const targets = [
			path.parse(repoRoot).root,
			home,
			'.',
			'..',
			'src',
			'src/lib',
			'static',
			'static/x',
			'.git'
		];
		for (const target of targets) {
			expect(() => check(target), target).toThrow('Unsafe build target');
			vi.stubEnv('SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS', path.dirname(repoRoot));
			expect(() => check(target), target).toThrow('Unsafe build target');
			vi.unstubAllEnvs();
		}
		// The config of SvelteKit can have them elsewhere.
		for (const target of ['web', 'web/pages', 'web/pages/api']) {
			expect(() => check(target, ['web/pages']), target).toThrow('Unsafe build target');
		}
		expect(() => check('web/build', ['web/pages'])).not.toThrow();
	});

	it('is not one of the system or of the user, even if the settings name it', () => {
		const system = process.platform === 'win32' ? String(process.env.SystemRoot) : '/var';
		for (const folder of [
			system,
			...['Documents', 'Desktop'].map((name) => path.join(home, name))
		]) {
			vi.stubEnv('SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS', folder);
			expect(() => check(folder), folder).toThrow('denied directory');
			expect(() => check(path.join(folder, 'site')), folder).toThrow('denied directory');
		}
		expect(() => check(os.tmpdir())).toThrow('denied directory');
	});

	it('rejects the temp directory itself even when CI puts it inside the project', () => {
		const ciTemp = path.join(repoRoot, '.ai', 'evidence', 'ci', 'tmp');
		vi.spyOn(os, 'tmpdir').mockReturnValue(ciTemp);
		expect(() => check(ciTemp)).toThrow('denied directory');
		expect(() => check(path.join(ciTemp, 'site'))).not.toThrow();
	});

	if (process.platform === 'win32') {
		it('treats Windows path casing as the same folder', () => {
			const flipped = (value: string) =>
				/^[A-Z]:/.test(value) ? value[0].toLowerCase() + value.slice(1) : value;
			expect(() => check(flipped(path.join(repoRoot, 'src')))).toThrow('Unsafe build target');
			expect(() => check(flipped(os.tmpdir()))).toThrow('denied directory');
			vi.stubEnv('SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS', flipped(home));
			expect(() => check('build')).toThrow('Unsafe configured external build root');
		});
	}

	it('can be in one of these when the project is', () => {
		const project = path.join(home, 'Documents', 'my-app');
		vi.spyOn(process, 'cwd').mockReturnValue(project);
		expect(() => check('build')).not.toThrow();
		expect(() => check('../build')).toThrow('denied directory');
		// Someone who builds at home still keeps their documents.
		vi.spyOn(process, 'cwd').mockReturnValue(home);
		expect(() => check('Documents/build')).toThrow('denied directory');
	});

	it('is another one that the settings name', () => {
		const folder = path.join(path.parse(repoRoot).root, 'sites');
		expect(() => check(path.join(folder, 'one'))).toThrow('Unsafe build target');
		vi.stubEnv('SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS', `${path.join(folder, 'two')};${folder}`);
		expect(() => check(path.join(folder, 'one'))).not.toThrow();
		vi.stubEnv('SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS', home);
		expect(() => check('build')).toThrow('Unsafe configured external build root');
	});
});

describe('resolveBuildIdentityContract', () => {
	it('returns null when disabled or empty', () => {
		expect(resolveBuildIdentityContract(false)).toBeNull();
		expect(resolveBuildIdentityContract(undefined)).toBeNull();
	});

	it('normalizes marker lists and extensions', () => {
		const contract = resolveBuildIdentityContract({
			name: 'tenant-a',
			required: ['alpha-marker'],
			forbidden: ['hydration'],
			extensions: ['HTML', '.json']
		});
		expect(contract?.name).toBe('tenant-a');
		expect(contract?.required).toEqual(['alpha-marker']);
		expect(contract?.extensions).toEqual(['.html', '.json']);
	});
});
