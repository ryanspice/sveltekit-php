import path from 'node:path';
import { compareRouteIds, folderOf, layoutPositions, readRouteFiles } from '../utils/routing.js';
import { readServerFiles } from './server-files.js';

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
	transform(code: string, id: string): Promise<string | undefined>;
}

const ROUTES = /\/generated\/(?:build\/)?client-optimized\/app\.js$/;
const CLIENT = /\/kit\/src\/runtime\/client\/client\.js$/;

/**
 * Tell SvelteKit's client which pages and layouts have a PHP `load`. It asks the server for data only
 * where it knows of a `load`, and it does not look at PHP files.
 *
 * With SvelteKit 3 the adapter adds this plugin by itself. With SvelteKit 2, add it to the plugins in
 * `vite.config.js`, before `sveltekit()`. `routes` is the routes folder if it is not `src/routes`.
 */
export function phpLoads({ routes = 'src/routes' }: { routes?: string } = {}): PhpLoadsPlugin {
	let table: Promise<string> | undefined;

	async function describeLoads() {
		const root = path.resolve(routes);
		const files = await readRouteFiles(root);
		const { php } = await readServerFiles(root, files, 'php-static');
		const loads = [...php.values()].filter(({ handlers }) => handlers.load);
		const pages = [...files]
			.filter(([, names]) => names.some((name) => /^\+page(?:@[^.]*)?\.(?!.*php$)/.test(name)))
			.map(([folder]) => '/' + folder)
			.sort(compareRouteIds);

		/** Routes whose own node loads data, and positions of layouts in a route that has them. */
		const leaves = loads.filter(({ kind }) => kind === 'page').map(({ folder }) => '/' + folder);
		const layouts = loads.flatMap(({ kind, folder }) => {
			if (kind !== 'layout') return [];
			for (const id of pages) {
				if (folder && !(folderOf(id) + '/').startsWith(folder + '/')) continue;
				const position = layoutPositions(files, id).findIndex(
					(other) => other.folder === folder && !other.empty
				);
				if (position >= 0) return [[id, position] as const];
			}
			return [];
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

	shared[DONE] = false;
	return {
		name: 'sveltekit-php:loads',
		apply: 'build',
		enforce: 'pre',
		async transform(code, id) {
			const file = id.split('?')[0].replaceAll('\\', '/');
			if (!ROUTES.test(file) && !CLIENT.test(file)) return;
			table ??= describeLoads();
			const loads = await table;
			if (ROUTES.test(file)) {
				shared[DONE] = true;
				return loads ? code + loads : undefined;
			}
			// SvelteKit leaves this part of the client out when it finds no `load` on the server.
			return loads ? code.replaceAll('__SVELTEKIT_HAS_SERVER_LOAD__', 'true') : undefined;
		}
	};
}
