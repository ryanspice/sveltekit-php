import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { exec, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installConsumer } from './utils/install-consumer.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requiredPackFiles = [
	'package.json',
	'README.md',
	'adapter/index.js',
	'adapter/declarations/index.d.ts',
	'adapter/declarations/types.d.ts',
	'adapter/src/runtime/node/handler.mjs',
	'adapter/src/runtime/php/compat.php',
	'adapter/src/runtime/php/endpoint.php',
	'adapter/src/runtime/php/page.php',
	'adapter/src/runtime/php/proxy.php',
	'adapter/src/runtime/php/router.php',
	'adapter/src/runtime/php/static.php',
	'docs/HOSTING-CONTRACT.md',
	'docs/PHP-ROUTES.md',
	'docs/SVELTEKIT-3-COMPATIBILITY.md',
	'docs/MIGRATION-2.0.md'
];
const forbiddenPackExactFiles = new Set([
	'.env',
	'bun.lock',
	'package-lock.json',
	'pnpm-lock.yaml',
	'pnpm-workspace.yaml'
]);
const forbiddenPackPrefixes = [
	'.svelte-kit/',
	'build/',
	'build-e2e-',
	'node_modules/',
	'playwright-report/',
	'report/',
	'scripts/',
	'src/',
	'test-results/',
	'tests/'
];

const run = promisify(execFile);
const packWithNpm = promisify(exec);

export async function assertPackageExportShape(
	packageJsonPath = path.join(repoRoot, 'package.json')
) {
	const packageJson = JSON.parse(await readFile(packageJsonPath, 'utf8'));
	const adapterExport = packageJson.exports?.['./adapter'];
	const files = packageJson.files ?? [];

	if (
		!adapterExport ||
		!packageJson.exports?.['.'] ||
		packageJson.exports?.['./package.json'] !== './package.json'
	) {
		throw new Error('The package must export ., ./adapter and ./package.json.');
	}

	if (!files.includes('adapter/index.js')) {
		throw new Error('package.json files must include adapter/index.js.');
	}
	if (!files.includes('adapter/declarations')) {
		throw new Error('package.json files must include adapter/declarations.');
	}
	if (
		typeof adapterExport !== 'object' ||
		adapterExport.types !== './adapter/declarations/index.d.ts'
	) {
		throw new Error('The adapter export must expose generated TypeScript declarations.');
	}

	return {
		name: packageJson.name,
		version: packageJson.version,
		private: Boolean(packageJson.private),
		adapterExport
	};
}

/**
 * @param {string} stdout
 * @returns {{name: string, version: string, filename: string, unpackedSize: number, files?: {path: string}[]}}
 */
function parsePackManifest(stdout) {
	const trimmed = stdout.trim();
	const jsonStarts = [...trimmed.matchAll(/\[/g)].map((match) => match.index ?? -1);
	let manifest;

	for (const jsonStart of jsonStarts) {
		try {
			const parsed = JSON.parse(trimmed.slice(jsonStart));
			if (Array.isArray(parsed)) {
				manifest = parsed;
				break;
			}
		} catch {
			// npm lifecycle scripts can print bracket-prefixed logs before the JSON manifest.
		}
	}

	if (!manifest) {
		throw new Error(`npm pack --json did not return a JSON array:\n${stdout}`);
	}

	if (!Array.isArray(manifest) || manifest.length !== 1) {
		throw new Error(`Expected exactly one npm pack manifest entry, received ${manifest.length}.`);
	}

	return manifest[0];
}

/**
 * @param {Awaited<ReturnType<typeof assertPackageExportShape>>} exportShape
 * @param {string} destination An isolated directory owned by this consumer.
 */
export async function createAndAssertPackagePack(exportShape, destination) {
	// Keep paths out of the shell command, including when npm is npm.cmd.
	const result = await packWithNpm('npm pack --json', {
		cwd: repoRoot,
		env: { ...process.env, npm_config_pack_destination: destination },
		windowsHide: true,
		maxBuffer: 10 * 1024 * 1024
	});
	const pack = parsePackManifest(result.stdout);
	const files = (pack.files ?? []).map((file) => String(file.path).replaceAll('\\', '/')).sort();

	if (pack.name !== exportShape.name) {
		throw new Error(
			`Packed package name mismatch: expected ${exportShape.name}, received ${pack.name}.`
		);
	}

	if (pack.version !== exportShape.version) {
		throw new Error(
			`Packed package version mismatch: expected ${exportShape.version}, received ${pack.version}.`
		);
	}

	for (const requiredFile of requiredPackFiles) {
		if (!files.includes(requiredFile)) {
			throw new Error(`Packed package is missing required file: ${requiredFile}.`);
		}
	}

	const forbiddenFiles = files.filter(
		(file) =>
			forbiddenPackExactFiles.has(file) ||
			file.startsWith('.env.') ||
			forbiddenPackPrefixes.some((prefix) => file.startsWith(prefix))
	);

	if (forbiddenFiles.length > 0) {
		throw new Error(`Packed package includes forbidden files:\n${forbiddenFiles.join('\n')}`);
	}

	return {
		filename: pack.filename,
		tarballPath: path.join(destination, pack.filename),
		fileCount: files.length,
		unpackedSize: pack.unpackedSize,
		files
	};
}

/** @param {string} tempRoot @param {string} tarballPath */
async function installPackedPackage(tempRoot, tarballPath) {
	// The TypeScript consumer imports Kit's types directly.
	const { devDependencies } = JSON.parse(
		await readFile(path.join(repoRoot, 'package.json'), 'utf8')
	);
	await writeFile(
		path.join(tempRoot, 'package.json'),
		`${JSON.stringify(
			{
				name: 'sveltekit-php-alpha-consumer-smoke',
				private: true,
				type: 'module',
				dependencies: {
					'sveltekit-php': `file:${tarballPath.replaceAll('\\', '/')}`,
					'@sveltejs/kit': devDependencies['@sveltejs/kit'],
					typescript: devDependencies.typescript,
					'@types/node': devDependencies['@types/node']
				}
			},
			null,
			2
		)}\n`
	);

	await installConsumer(tempRoot);
}

async function main() {
	const keep = process.argv.includes('--keep');
	const exportShape = await assertPackageExportShape();
	const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'sveltekit-php-alpha-consumer-'));

	try {
		const packManifest = await createAndAssertPackagePack(exportShape, tempRoot);
		await installPackedPackage(tempRoot, packManifest.tarballPath);
		const consumerPath = path.join(tempRoot, 'consumer.mjs');
		await writeFile(
			consumerPath,
			[
				"import adapter, { phpLoads } from 'sveltekit-php';",
				"import subpath from 'sveltekit-php/adapter';",
				"import metadata from 'sveltekit-php/package.json' with { type: 'json' };",
				`if (metadata.version !== ${JSON.stringify(exportShape.version)}) throw new Error('Wrong package version');`,
				"if (adapter !== subpath || typeof adapter !== 'function' || typeof phpLoads !== 'function') {",
				"  throw new Error('Unexpected adapter or plugin export');",
				'}',
				"console.log('consumer import ok');",
				''
			].join('\n')
		);

		const result = await run('node', ['consumer.mjs'], { cwd: tempRoot });
		process.stdout.write(result.stdout);
		process.stderr.write(result.stderr);

		await writeFile(
			path.join(tempRoot, 'consumer.ts'),
			[
				"import adapter, { type AdapterMode, type AdapterOptions, type BuildIdentityContract } from 'sveltekit-php';",
				"import adapterFromSubpath, { phpLoads, type PhpLoadsPlugin } from 'sveltekit-php/adapter';",
				"const plugin: PhpLoadsPlugin = phpLoads({ routes: 'src/routes' });",
				"import type { Adapter } from '@sveltejs/kit';",
				"const identity: BuildIdentityContract = { name: 'canopy', required: ['site-shell--canopy'] };",
				"const mode: AdapterMode = 'php-static';",
				"const options = { mode, fallback: 'errors/200.html', strict: true, buildIdentity: identity } satisfies AdapterOptions;",
				'const configured: Adapter = adapter(options);',
				'const configuredSubpath: Adapter = adapterFromSubpath(options);',
				'void configured; void configuredSubpath;',
				'// @ts-expect-error invalid modes remain rejected',
				"adapter({ mode: 'php_static' });",
				'// @ts-expect-error fallback does not accept arbitrary values',
				'adapter({ fallback: 42 });',
				''
			].join('\n')
		);
		await writeFile(
			path.join(tempRoot, 'tsconfig.json'),
			`${JSON.stringify({ compilerOptions: { strict: true, module: 'NodeNext', moduleResolution: 'NodeNext', noEmit: true, skipLibCheck: false }, files: ['consumer.ts'] }, null, 2)}\n`
		);
		await run('node', ['node_modules/typescript/bin/tsc', '--project', 'tsconfig.json'], {
			cwd: tempRoot
		});
		console.log('consumer TypeScript API ok');
		console.log(
			`Alpha consumer smoke passed for ${exportShape.name}@${exportShape.version} via ${JSON.stringify(exportShape.adapterExport)}.`
		);
		console.log(
			`Publish manifest smoke passed for ${packManifest.filename} with ${packManifest.fileCount} files.`
		);
		if (exportShape.private) {
			console.log(
				'Package is still marked private; this smoke proves import shape, not publish readiness.'
			);
		}
	} finally {
		if (!keep) {
			await rm(tempRoot, { recursive: true, force: true });
		} else {
			console.log(`Kept consumer smoke temp directory: ${tempRoot}`);
		}
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await main();
}
