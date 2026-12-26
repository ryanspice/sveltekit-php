/**
 * Build a small app with the packed adapter and the versions that npm has as the latest, to hear of
 * a release that breaks it. `--keep` leaves the app in its temporary folder.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertPackageExportShape, createAndAssertPackagePack } from './smoke-alpha-consumer.mjs';
import { installConsumer } from './utils/install-consumer.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const keep = process.argv.includes('--keep');

/** @param {string} command @param {string[]} args @param {import('node:child_process').SpawnOptions} [options] */
function run(command, args, options = {}) {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			cwd: repoRoot,
			shell: process.platform === 'win32',
			...options,
			stdio: 'pipe'
		});
		let output = '';
		child.stdout.on('data', (data) => (output += data));
		child.stderr.on('data', (data) => (output += data));
		child.on('error', reject);
		child.on('close', (code) =>
			code === 0
				? resolve(output.trim())
				: reject(new Error(`${command} ${args.join(' ')} exited ${code}\n${output}`))
		);
	});
}

/** The files of the app. @param {string} lane */
const app = (lane) => ({
	'vite.config.js': `import { sveltekit } from '@sveltejs/kit/vite';
import adapter from 'sveltekit-php/adapter';

export default {
	plugins: [
		sveltekit({
			adapter: adapter({ mode: 'php-static', out: 'build', assets: 'build', strict: true }),
			paths: { relative: false },
			prerender: { entries: ['/'] }
		})
	]
};
`,
	'src/app.html': `<!doctype html>
<html lang="en">
	<head>%sveltekit.head%</head>
	<body><div style="display: contents">%sveltekit.body%</div></body>
</html>
`,
	'src/routes/+page.js': 'export const prerender = true;\nexport const csr = false;\n',
	'src/routes/+page.svelte': `<svelte:head><title>${lane} smoke</title></svelte:head>
<main data-smoke="${lane}"><h1>${lane} smoke</h1></main>
`
});

/**
 * `majors` has the packages that the app gets in their latest version, and the major that this has
 * to be. The others stay in the range of this repository.
 * @param {{ lane: string, majors: Record<string, number> }} options
 */
export async function smokeLatest({ lane, majors }) {
	const { devDependencies } = JSON.parse(await readFile(`${repoRoot}/package.json`, 'utf8'));
	/** @type {Record<string, string>} */
	const versions = {};
	for (const [name, major] of Object.entries(majors)) {
		versions[name] = await run('npm', ['view', name, 'version', '--silent']);
		if (Number(versions[name].split('.')[0]) !== major) {
			throw new Error(
				`npm has ${name}@${versions[name]}, and the adapter is checked with ${major}.x. Update the audit first.`
			);
		}
	}

	const { tarballPath } = await createAndAssertPackagePack(await assertPackageExportShape());
	const root = await mkdtemp(path.join(os.tmpdir(), `sveltekit-php-${lane}-`));
	try {
		const { svelte, vite } = devDependencies;
		const kit = devDependencies['@sveltejs/kit'];
		const plugin = devDependencies['@sveltejs/vite-plugin-svelte'];
		const dependencies = {
			'sveltekit-php': `file:${tarballPath.replaceAll('\\', '/')}`,
			...{ svelte, vite, '@sveltejs/kit': kit, '@sveltejs/vite-plugin-svelte': plugin },
			...versions
		};
		const manifest = { name: lane, private: true, type: 'module', dependencies };
		const files = { ...app(lane), 'package.json': JSON.stringify(manifest, null, '\t') };
		for (const [name, text] of Object.entries(files)) {
			await mkdir(path.dirname(path.join(root, name)), { recursive: true });
			await writeFile(path.join(root, name), text);
		}
		await installConsumer(root);
		const env = { ...process.env, NODE_ENV: 'production' };
		await run('node', ['node_modules/vite/bin/vite.js', 'build'], { cwd: root, env });

		for (const name of [
			'index.php',
			'.htaccess',
			'router.php',
			'_runtime/compat.php',
			'_runtime/route-manifest.php'
		]) {
			if (!existsSync(path.join(root, 'build', name))) throw new Error(`The build has no ${name}`);
		}
		const html = await readFile(path.join(root, 'build', 'index.php'), 'utf8');
		if (!html.includes(`data-smoke="${lane}"`)) throw new Error('The page has not been rendered');
		if (/<script/.test(html)) throw new Error('A page without a client has a script');
		const list = Object.entries(versions).map((entry) => entry.join('@'));
		console.log(`PASS ${lane}-smoke: the packed adapter builds an app with ${list.join(', ')}.`);
	} finally {
		if (keep) {
			console.log(`Kept ${tarballPath} and ${root}`);
		} else {
			await rm(tarballPath, { force: true });
			await rm(root, { recursive: true, force: true });
		}
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await smokeLatest({ lane: 'latest-same-major', majors: { svelte: 5, '@sveltejs/kit': 3 } });
}
