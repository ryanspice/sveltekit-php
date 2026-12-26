import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { AdapterMode } from '../types.js';
import { mapFiles } from '../utils/fs.js';
import { fnPrefixForServerFile } from '../utils/paths.js';
import { readPhpHandlers, type PhpFileKind, type PhpHandlers } from '../utils/php-handlers.js';
import { foldersUp, type RouteFiles } from '../utils/routing.js';
import { findUses, type LoadUses } from './uses.js';

/** A `+*.php` route file that takes part in the build. */
export interface PhpFile {
	/** Its path from the routes folder, such as `/blog/+page.server.php`. */
	rel: string;
	folder: string;
	kind: PhpFileKind;
	/** `+page@.server.php` and `+layout@.server.php` leave out the layouts above them. */
	resets: boolean;
	/** The file as it goes into the output, and its name there. */
	source: string;
	copy: string;
	handlers: PhpHandlers;
	/** Whether it has code outside of functions, which may keep visitors away. */
	runs: boolean;
	/** Its other functions, by their full names. */
	helpers: string[];
	uses: LoadUses;
}

export interface ServerFiles {
	/** By folder and kind, such as `blog:page`. */
	php: Map<string, PhpFile>;
	/** Files with JavaScript that PHP does not replace, in the same way. */
	js: Map<string, string>;
	/** PHP files that JavaScript replaces, or the other way round, depending on the mode. */
	replaced: Array<{ php: string; js: string }>;
	conflicts: string[];
	warnings: string[];
}

const PHP_FILE = /^\+(?:(page|layout)(@?)\.server(@?)|server)\.php$/;
const JS_FILE = /^\+(?:(page|layout)\.server|server)\.[jt]s$/;

/** Files that only pass requests on to PHP while the app is developed. */
export const isDevProxy = (source: string) =>
	source.includes('getPhpData') && source.includes('php-dev');

/** Where a PHP file goes in `_protected/`. Different files can end up with the same simple name. */
function copyName(folder: string, kind: PhpFileKind, taken: Set<string>) {
	const parts = [...folder.split('/').filter(Boolean), `_${kind === 'endpoint' ? 'server' : kind}`];
	for (let i = 1; ; i++) {
		const name = parts.join('__') + (i > 1 ? `_${i}` : '') + '.php';
		// File systems may ignore letter case.
		if (taken.has(name.toLowerCase())) continue;
		taken.add(name.toLowerCase());
		return name;
	}
}

/** Find the server files of the app, and settle which one counts where there are both kinds. */
export async function readServerFiles(
	root: string,
	files: RouteFiles,
	mode: AdapterMode
): Promise<ServerFiles> {
	const found: ServerFiles = {
		php: new Map(),
		js: new Map(),
		replaced: [],
		conflicts: [],
		warnings: []
	};
	const read = (rel: string) => readFile(path.join(root, rel), 'utf8');
	const all = [...files].flatMap(([folder, names]) =>
		names.map((name) => ({ folder, name, rel: path.posix.join('/', folder, name) }))
	);

	const scripts = all.filter(({ name }) => JS_FILE.test(name));
	const proxies = await mapFiles(scripts, async ({ rel }) => isDevProxy(await read(rel)));
	for (const [i, { folder, name, rel }] of scripts.entries()) {
		if (!proxies[i]) found.js.set(`${folder}:${JS_FILE.exec(name)![1] ?? 'endpoint'}`, rel);
	}

	const forPages: string[] = [];
	const taken = new Set<string>();
	const selected = new Map<string, Pick<PhpFile, 'rel' | 'folder' | 'kind' | 'resets' | 'copy'>>();
	for (const { folder, name, rel } of all) {
		if (!/^\+.*\.php$/.test(name)) continue;
		const match = PHP_FILE.exec(name);
		if (!match) {
			found.warnings.push(
				`${rel} is not used. PHP route files are named +page.server.php, +layout.server.php or +server.php.`
			);
			continue;
		}
		const kind = (match[1] ?? 'endpoint') as PhpFileKind;
		const key = `${folder}:${kind}`;
		const js = found.js.get(key);
		if (js) {
			found.replaced.push({ php: rel, js });
			if (mode === 'js-ssr') continue;
			found.js.delete(key);
		}
		// Node renders the pages in this mode, and runs their loads and actions.
		if (mode === 'js-ssr' && kind !== 'endpoint') {
			forPages.push(rel);
			continue;
		}
		const other = selected.get(key);
		if (other) {
			found.conflicts.push(`Multiple PHP modules for ${key}: ${other.rel}, ${rel}`);
			continue;
		}
		selected.set(key, {
			rel,
			folder,
			kind,
			resets: Boolean(match[2] || match[3]),
			copy: copyName(folder, kind, taken)
		});
	}

	if (forPages.length) {
		found.warnings.push(
			`In js-ssr mode JavaScript loads the data of pages and answers their forms. Of the PHP files, only +server.php runs, and not these:\n- ${forPages.join('\n- ')}`
		);
	}

	const declarations = new Set<string>();
	const modules = await mapFiles([...selected], async ([key, file]) => {
		const { rel, kind } = file;
		const prefix = fnPrefixForServerFile(rel.replace(/\.server@\.php$/, '@.server.php'));
		const { declares, calls, source, handlers, runs, helpers } = readPhpHandlers(
			await read(rel),
			rel,
			kind,
			prefix
		);
		for (const name of declares) declarations.add(name);
		return { key, file: { ...file, source, handlers, runs, helpers }, calls };
	});
	for (const { key, file, calls } of modules) {
		// readPhpHandlers already excludes calls to functions declared in the same file.
		const { load } = file.handlers;
		const uses: LoadUses = !load
			? {}
			: calls.some((name) => declarations.has(name))
				? { url: 1, parent: 1 }
				: findUses(file.source, load);
		found.php.set(key, { ...file, uses });
	}
	return found;
}

/** Whether the same folder has a JavaScript file of this kind, which ran while SvelteKit rendered. */
export const hasJsTwin = ({ folder, kind }: PhpFile, files: RouteFiles) =>
	files.get(folder)!.some((name) => {
		const match = JS_FILE.exec(name);
		return match !== null && (match[1] ?? 'endpoint') === kind;
	});

/** The PHP files that run for a page, from the root layout down to the page itself. */
export function phpFilesOf(php: ServerFiles['php'], routeId: string): PhpFile[] {
	const chain: PhpFile[] = [];
	const folders = foldersUp(routeId);
	for (const folder of folders) {
		const page = folder === folders[0] ? php.get(`${folder}:page`) : undefined;
		const layout = php.get(`${folder}:layout`);
		for (const file of [page, layout]) if (file) chain.unshift(file);
		if (page?.resets || layout?.resets) break;
	}
	return chain;
}
