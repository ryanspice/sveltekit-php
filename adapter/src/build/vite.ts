import path from 'node:path';
import {
	layoutPositions,
	readRouteFiles,
	compareRoutes,
	routeOrder,
	type RouteFiles
} from '../utils/routing.js';
import { phpFilesOf, readServerFiles, type PhpFile } from './server-files.js';

// The configuration and the build may each load their own copy of this module.
const DONE = Symbol.for('sveltekit-php.client');
const shared = globalThis as { [DONE]?: boolean };

/** Whether the plugin has worked on the client of the current build. */
export const clientKnowsPhp = () => shared[DONE] === true;

/** The part of a Vite plugin that this one uses. It fits every version of Vite. */
export interface PhpLoadsPlugin {
	name: string;
	apply: 'build';
	enforce: 'pre';
	buildStart(this: { addWatchFile(file: string): void }): Promise<void>;
	transform(code: string, id: string): string | undefined;
}

const ROUTES = /\/generated\/(?:build\/)?client-optimized\/app\.js$/;
const CLIENT = /\/kit\/src\/runtime\/client\/client\.js$/;

/** What to add to the client's list of routes. */
function describeLoads(files: RouteFiles, php: Map<string, PhpFile>) {
	const active = [...php.values()].filter(
		({ kind, handlers, runs }) => kind !== 'endpoint' && (handlers.load || runs)
	);
	if (!active.length) return '';
	const pages = [...files]
		.filter(([, names]) => names.some((name) => /^\+page(?:@[^.]*)?\.(?!.*php$)/.test(name)))
		.map(([folder]) => routeOrder('/' + folder))
		.sort(compareRoutes)
		.map(({ id }) => id);

	// One walk of each page gives the first page and position of every PHP layout.
	const loaded = active.filter(({ kind, handlers }) => kind === 'layout' && handlers.load);
	const first = new Map<string, [string, number]>();
	/** Pages for which PHP runs on its own account, and not only for the data of a layout. */
	const leaves = pages.filter((id) => {
		const positions = loaded.length ? layoutPositions(files, id) : [];
		positions.forEach(({ folder, empty }, i) => {
			if (!empty && !first.has(folder)) first.set(folder, [id, i]);
		});
		return phpFilesOf(php, id).some(
			({ kind, folder, handlers, runs }) =>
				runs ||
				(handlers.load &&
					(kind === 'page' || !positions.some((p) => !p.empty && p.folder === folder)))
		);
	});
	const layouts = loaded.flatMap(({ folder }) => {
		const example = first.get(folder);
		return example ? [example] : [];
	});
	if (leaves.length + layouts.length === 0) return '';
	return `
// Added by sveltekit-php: what loads its data with PHP.
for (const id of ${JSON.stringify(leaves)}) {
	const route = dictionary[id];
	if (route && route[0] >= 0) route[0] = ~route[0];
}
for (const [id, position] of ${JSON.stringify(layouts)}) {
	const node = position === 0 ? 0 : dictionary[id]?.[1]?.[position - 1];
	if (node !== undefined && !server_loads.includes(node)) server_loads.push(node);
}
server_loads.sort((a, b) => a - b);
`;
}

/**
 * Tell SvelteKit's client which pages and layouts have a PHP `load`, or a guard. It asks the server for
 * data only where it knows of a `load`, and it does not look at PHP files.
 *
 * With SvelteKit 3 the adapter adds this plugin by itself. With SvelteKit 2, add it to the plugins in
 * `vite.config.js`, before `sveltekit()`. `routes` is the routes folder if it is not `src/routes`.
 */
export function phpLoads({ routes = 'src/routes' }: { routes?: string } = {}): PhpLoadsPlugin {
	let loads: string;

	shared[DONE] = false;
	return {
		name: 'sveltekit-php:loads',
		apply: 'build',
		enforce: 'pre',
		async buildStart() {
			const root = path.resolve(routes);
			const files = await readRouteFiles(root);
			const { php } = await readServerFiles(root, files, 'php-static');
			loads = describeLoads(files, php);
			// With `vite build --watch`, a change to PHP is a reason for a new build too.
			for (const { rel } of php.values()) this.addWatchFile(path.join(root, rel));
		},
		transform(code, id) {
			const file = id.split('?')[0].replaceAll('\\', '/');
			if (ROUTES.test(file)) {
				shared[DONE] = true;
				return loads ? code + loads : undefined;
			}
			// SvelteKit leaves this part of the client out when it finds no `load` on the server.
			if (loads && CLIENT.test(file)) {
				return code.replaceAll('__SVELTEKIT_HAS_SERVER_LOAD__', 'true');
			}
		}
	};
}
