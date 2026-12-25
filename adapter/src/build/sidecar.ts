import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Builder } from '../types.js';
import { runtimeFile } from './runtime.js';

/** Marks a directory as one that a build may empty. */
export const SIDECAR_MARKER = '.sveltekit-php-server';

/** The program that runs next to PHP in js-ssr mode. Kit 3 creates the server itself. */
export async function nodeHandler(
	{ base, origin }: { base: string; origin: string },
	hasInstance: boolean
): Promise<string> {
	const server = hasInstance
		? "import { server } from './instance.js';"
		: "import { Server } from './index.js';\nimport { manifest } from './manifest.js';\nconst server = new Server(manifest);";
	const source = await readFile(await runtimeFile('node/handler.mjs'), 'utf8');
	return [
		server,
		`const base = ${JSON.stringify(base)};`,
		`const builtOrigin = ${JSON.stringify(origin)};`,
		source.replace(/^\/\* global .*\n/, '')
	].join('\n');
}

/** Write the app's Node server. Its directory is not part of the public output. */
export async function writeSidecar(
	builder: Builder,
	dir: string,
	paths: { base: string; origin: string }
) {
	builder.mkdirp(dir);
	await writeFile(path.join(dir, SIDECAR_MARKER), 'sveltekit-php private server output\n');
	builder.writeServer(dir);

	const hasInstance = typeof builder.generateServerInstance === 'function';
	if (hasInstance) {
		builder.generateServerInstance!(path.join(dir, 'instance.js'), { serverDirectory: dir });
	} else {
		const manifest = builder.generateManifest({ relativePath: '.' });
		await writeFile(path.join(dir, 'manifest.js'), `export const manifest = ${manifest};\n`);
	}
	const entrypoint = path.join(dir, 'handler.mjs');
	await writeFile(entrypoint, await nodeHandler(paths, hasInstance));

	if (!builder.hasServerInstrumentationFile?.()) return;
	if (!builder.instrument) {
		throw new Error('sveltekit-php: builder cannot instrument the JavaScript sidecar');
	}
	const initializer = builder.createInstrumentationInitializer?.({
		outputDirectory: dir,
		serverDirectory: dir
	});
	builder.instrument({
		entrypoint,
		instrumentation: path.join(dir, 'instrumentation.server.js'),
		start: path.join(dir, 'handler-start.mjs'),
		...(initializer ? { initializer } : {}),
		module: { exports: [] }
	});
}
