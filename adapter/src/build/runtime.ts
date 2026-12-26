import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Builder } from '../types.js';
import { exists, mapFiles } from '../utils/fs.js';
import { phpValue } from '../utils/paths.js';
import type { RouteManifest } from './manifest.js';
import { writeOutput, type Site } from './site.js';

/** The path of a file that the adapter brings along, from its bundle or from its source. */
export async function runtimeFile(name: string): Promise<string> {
	for (const folder of ['./src/runtime/', '../runtime/']) {
		const file = fileURLToPath(new URL(folder + name, import.meta.url));
		if (await exists(file)) return file;
	}
	throw new Error(`sveltekit-php: ${name} is missing from the installed package`);
}

/** Shown when the app has no `src/error.html`, like SvelteKit's own. */
const ERROR_TEMPLATE = `<!doctype html>
<html lang="en">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width" />
		<title>%sveltekit.error.message%</title>
		<style>
			body { display: grid; place-content: center; min-height: 100vh; margin: 0; font-family: system-ui, sans-serif; color-scheme: light dark }
			main { display: flex; align-items: center; gap: 1rem }
			b { font-size: 3rem; font-weight: 200 }
			h1 { font-size: 1rem; font-weight: 400; margin: 0 }
		</style>
	</head>
	<body>
		<main><b>%sveltekit.status%</b><h1>%sveltekit.error.message%</h1></main>
	</body>
</html>
`;

/** Write the PHP files that the entries of the site use, and the router that finds the entries. */
export async function writeRuntime(
	site: Site,
	builder: Builder,
	{ manifest, fallback }: { manifest: RouteManifest; fallback: string | null }
) {
	const kinds = new Set([...site.php.values()].map(({ kind }) => kind));
	const files = [
		'static.php',
		'router.php',
		...(kinds.has('page') || kinds.has('layout') ? ['page.php'] : []),
		...(kinds.has('endpoint') ? ['endpoint.php'] : []),
		...(site.mode === 'js-ssr' ? ['proxy.php'] : [])
	];
	await mkdir(path.join(site.out, '_runtime'), { recursive: true });
	for (const file of files) {
		await copyFile(await runtimeFile('php/' + file), path.join(site.out, '_runtime', file));
	}
	const compat = await readFile(await runtimeFile('php/compat.php'), 'utf8');
	const origins = `const SK_ORIGINS = ${phpValue(site.origins)};`;
	await writeOutput(
		site,
		'_runtime/compat.php',
		compat.replace(/^const SK_ORIGINS = .*$/m, () => origins)
	);

	const { errorTemplate } = builder.config.kit.files;
	const hasTemplate = errorTemplate !== undefined && (await exists(errorTemplate));
	const template = hasTemplate ? await readFile(errorTemplate, 'utf8') : ERROR_TEMPLATE;
	await writeOutput(site, '_runtime/error.html', template);
	await writeOutput(
		site,
		'_runtime/route-manifest.php',
		`<?php\nreturn [${manifest.depth}, [\n${Object.entries(manifest.groups)
			.map(([prefix, entries]) => {
				// Most prefixes own just one route. Store it as a string so a PHP host without
				// OPcache doesn't allocate thousands of nested arrays on every request.
				const group = entries.length === 1 ? JSON.stringify(entries) : entries;
				return `\t${phpValue(prefix)} => ${phpValue(group)},\n`;
			})
			.join('')}]];\n`
	);

	const app = {
		base: site.base,
		assets: site.appDir,
		fallback,
		proxy: site.mode === 'js-ssr'
	};
	const router = `<?php
require_once __DIR__ . '/_runtime/router.php';
$skFile = sk_route(${phpValue(app)});
if ($skFile !== null) require $skFile;
`;
	await writeOutput(site, 'router.php', router);
}

/** Write the app's own PHP files. They only define functions, and nobody may ask for them. */
export async function writeProtectedFiles(site: Site) {
	const folder = path.join(site.out, '_protected');
	await mkdir(folder, { recursive: true });
	await writeFile(path.join(folder, '.htaccess'), 'Require all denied\n');
	const used = [...site.used];
	await mapFiles(used, (file) => writeFile(path.join(folder, file.copy), file.source));
	// Only the generated handlers belong on the host. Keep their names out of the public build stamp.
	const names = used.map((file) => file.copy).sort();
	await writeFile(path.join(folder, '.sveltekit-php.json'), JSON.stringify(names));
}
