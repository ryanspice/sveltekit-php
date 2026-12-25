import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AdapterMode } from '../types.js';
import { phpValue } from '../utils/paths.js';
import type { RouteFiles } from '../utils/routing.js';
import type { PhpFile, ServerFiles } from './server-files.js';

/** What the steps of a build share. */
export interface Site {
	mode: AdapterMode;
	/** The output. On the host its content goes into the folder that the site's address names. */
	out: string;
	routesRoot: string;
	files: RouteFiles;
	php: ServerFiles['php'];
	/** The base path in what SvelteKit rendered. */
	builtBase: string;
	/** The base path the site gets on the host. Null when PHP finds it by the folder the site is in. */
	base: string | null;
	/** Whether pages name other files relative to their own address. */
	relative: boolean;
	/** The site's own origin, if the config of SvelteKit has it, and others that may send forms. */
	origins: { own: string; trusted: string[] };
	/** The folder with the client's files, `_app` by default. */
	appDir: string;
	/** Whether the client was built to ask for the data of PHP loads. */
	clientAsksForPhp: boolean;
	/** Folders that have an `index.php`. */
	entries: Set<string>;
	/** PHP files that an entry runs. */
	used: Set<PhpFile>;
	/** Routes with PHP loads that the client does not know about. */
	unannounced: Set<string>;
	/** Set when an entry shows the page that only starts the client. */
	needsShell: boolean;
	/** Set when PHP answers for the data of a page. */
	hasData: boolean;
	warn(message: string): void;
	/** Stop the build in strict mode, otherwise warn. */
	problem(message: string): void;
}

export const depthOf = (folder: string) => folder.split('/').filter(Boolean).length;

/** Code that loads a file of the output from an entry in `folder`. */
export const phpRequire = (folder: string, file: string, once = true) =>
	`require${once ? '_once' : ''} __DIR__ . ${phpValue('/' + '../'.repeat(depthOf(folder)) + file)};`;

export async function writeOutput(site: Site, file: string, text: string) {
	const target = path.join(site.out, file);
	await mkdir(path.dirname(target), { recursive: true });
	await writeFile(target, text, 'utf8');
}

/** Whether the base path in the pages has to be replaced when they are shown. */
export const isMoved = (site: Site) => site.base !== site.builtBase;
