import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Builder, Route } from '../types.js';
import { mapFiles } from '../utils/fs.js';
import { findBoot } from '../utils/html.js';
import {
	addressParts,
	foldersUp,
	hasMatcher,
	readTrailingSlash,
	routeMatcher,
	routeHasPage
} from '../utils/routing.js';
import {
	folderOfAddress,
	writeEndpoint,
	writeRedirect,
	writeRenderedPage,
	writeShellPage,
	type PageRoute
} from './pages.js';
import { hasJsTwin, phpFilesOf, type PhpFile, type ServerFiles } from './server-files.js';
import type { Site } from './site.js';

/** The folder in the output that belongs to a route. */
const folderOfRoute = (id: string) => addressParts(id).join('/');

const list = (items: Iterable<string>) => [...items].map((item) => `- ${item}`).join('\n');

/** The `+server.php` files by the folder of their entry. */
function findEndpoints(site: Site): Map<string, PhpFile> {
	const all = [...site.php.values()].filter(({ kind }) => kind === 'endpoint');
	const idOf = ({ folder }: PhpFile) => '/' + folder;
	const unreachable = new Set(all.filter((file) => hasMatcher(idOf(file))));
	if (unreachable.size) {
		site.problem(
			`Parameter matchers are JavaScript and cannot run in PHP, so these endpoints would never answer: ${[...unreachable].map(idOf).join(', ')}. Use a plain [parameter] and check its value in PHP.`
		);
	}
	const endpoints = new Map<string, PhpFile>();
	for (const file of all) {
		if (unreachable.has(file)) continue;
		const folder = folderOfRoute(idOf(file));
		const other = endpoints.get(folder);
		if (other) site.problem(`${other.rel} and ${file.rel} have the same address, /${folder}.`);
		else endpoints.set(folder, file);
	}
	return endpoints;
}

/** Only independent entries can write at the same time. Filesystems can fold case and accents. */
async function writeFolders<T>(
	folders: Map<string, T>,
	independent: boolean,
	write: (folder: string, value: T) => Promise<void>
) {
	if (independent && folders.size > 1) {
		const names = new Set(
			[...folders.keys()].map((name) =>
				path
					.normalize(name)
					.normalize()
					.toUpperCase()
					.replace(/[ .]+(?=[/\\]|$)/g, '')
			)
		);
		if (names.size === folders.size) {
			await mapFiles([...folders], ([folder, value]) => write(folder, value));
			return;
		}
	}
	for (const [folder, value] of folders) await write(folder, value);
}

/** Which route has a node as its page, by the number that SvelteKit's client has for the node. */
async function readLeaves(builder: Builder): Promise<Map<number, string>> {
	const leaves = new Map<number, string>();
	const file = path.join(builder.getServerDirectory?.() ?? '', 'manifest-full.js');
	const manifest = await readFile(file, 'utf8').catch(() => '');
	const nodes = [...manifest.matchAll(/nodes\/(\d+)\.js/g)].map(([, node]) => Number(node));
	let id = '';
	for (const match of manifest.matchAll(/\bid: ("(?:[^"\\]|\\.)*")|\bleaf: (\d+)/g)) {
		if (match[1]) id = JSON.parse(match[1]) as string;
		else leaves.set(nodes[Number(match[2])], id);
	}
	return leaves;
}

/** Write what answers at every address: rendered pages, redirects, endpoints and other pages. */
export async function writeEntries(
	site: Site,
	builder: Builder,
	js: ServerFiles['js'],
	hasFallback: boolean
) {
	const { mode, files, php, entries } = site;
	const endpoints = findEndpoints(site);
	const matchingRoutes = routeMatcher(builder.routes);
	const describe = (folder: string, id: string): PageRoute => ({
		id,
		endpoint: endpoints.get(folder) ?? endpoints.get(folderOfRoute(id))
	});
	const remove = (file: string) => rm(path.join(site.out, file), { force: true });

	let leaves: Promise<Map<number, string>> | undefined;
	/** The route SvelteKit rendered a page with. PHP cannot run a matcher, but the page tells. */
	async function routeOfPage(folder: string, file: string): Promise<Route | undefined> {
		const routes = matchingRoutes('/' + folder);
		if (routes.length < 2 || !hasMatcher(routes[0].id)) return routes[0];
		leaves ??= readLeaves(builder);
		const idsByLeaf = await leaves;
		const boot = findBoot(await readFile(path.join(site.out, file), 'utf8'));
		const id = idsByLeaf.get(boot?.page?.nodeIds.at(-1) ?? -1);
		const route = routes.find((route) => route.id === id);
		// The first route without a matcher always matches, so later ones are out of the question.
		const ids = routes.map((route) => route.id);
		const candidates = ids.slice(0, ids.findIndex((id) => !hasMatcher(id)) + 1 || undefined);
		if (!route && candidates.some((id) => phpFilesOf(php, id).length)) {
			site.problem(
				`Several routes match /${folder}, and without rendering on the server and in the browser the page does not tell which one it belongs to: ${candidates.join(', ')}. It could run the wrong PHP files.`
			);
		}
		return route ?? routes[0];
	}

	/** Endpoints that SvelteKit called at build time. Their answers are files. */
	const answered = new Set(
		[...(builder.prerendered.assets?.keys() ?? [])].map((address) => folderOfAddress(site, address))
	);

	const pages = new Map<string, { file: string; slash: boolean }>();
	for (const [address, { file }] of builder.prerendered.pages) {
		const folder = folderOfAddress(site, address);
		const page = { file, slash: folder === '' || address.endsWith('/') };
		// With `trailingSlash: 'ignore'` a page can be there twice. One entry answers at both forms.
		const other = pages.get(folder);
		if (other) await remove(page.slash ? page.file : other.file);
		if (!other || !page.slash) pages.set(folder, page);
	}
	// PHP pages share load diagnostics and must report them in Kit's order.
	await writeFolders(pages, php.size === 0, async (folder, page) => {
		const route = await routeOfPage(folder, page.file);
		if (route && !routeHasPage(route, files)) {
			answered.add(folder);
			return;
		}
		await writeRenderedPage(site, { folder, ...page }, describe(folder, route?.id ?? '/' + folder));
	});

	/** Write the entry for a page that needs the client, or Node, to show it. */
	async function writeDynamicPage(folder: string, route: Route) {
		const slash =
			folder === '' || (await readTrailingSlash(site.routesRoot, files, route.id)) === 'always';
		await writeShellPage(site, folder, describe(folder, route.id), { slash });
	}

	for (const [address, redirect] of builder.prerendered.redirects ?? []) {
		const folder = folderOfAddress(site, address);
		if (entries.has(folder)) continue;
		const route = matchingRoutes('/' + folder)[0];
		const isPage = route && routeHasPage(route, files);
		const { endpoint } = describe(folder, route?.id ?? '/' + folder);
		// JavaScript that PHP replaces sent this redirect. Now it is for PHP to decide.
		const isOutdated = isPage
			? phpFilesOf(php, route.id).some((file) => hasJsTwin(file, files))
			: endpoint !== undefined;
		if (!isOutdated) {
			await writeRedirect(site, folder, redirect);
			continue;
		}
		for (const file of [`${folder}.html`, `${folder}/index.html`, `${folder}/__data.json`]) {
			await remove(file);
		}
		if (isPage) await writeDynamicPage(folder, route);
	}

	const withMatcher: string[] = [];
	const unanswered: string[] = [];
	const needNode = new Set<string>();
	for (const route of builder.routes) {
		if (route.prerender === true) continue;
		const folder = folderOfRoute(route.id);
		const isPage = routeHasPage(route, files);
		const folders = foldersUp(route.id);
		const own = folders[0];
		const scripts = isPage
			? [`${own}:page`, ...folders.map((above) => `${above}:layout`)]
			: [`${own}:endpoint`];
		for (const key of scripts) if (js.has(key)) needNode.add(js.get(key)!);

		if (!isPage || entries.has(folder)) continue;
		if (phpFilesOf(php, route.id).length || endpoints.has(folder)) {
			await writeDynamicPage(folder, route);
			if (hasMatcher(route.id)) withMatcher.push(route.id);
		} else if (!hasFallback) {
			unanswered.push(route.id);
		}
	}

	await writeFolders(endpoints, true, async (folder, file) => {
		if (entries.has(folder)) return;
		if (answered.has(folder)) {
			site.warn(
				`${file.rel} does not run: SvelteKit rendered /${folder} at build time, and that answer stays.`
			);
			site.used.add(file);
		} else {
			await writeEndpoint(site, folder, file);
		}
	});

	if (mode === 'js-ssr') {
		// Not every server is set up with the router, and the home page should work without it.
		if (!entries.has('')) await writeShellPage(site, '', { id: '/' });
		return;
	}
	if (withMatcher.length) {
		site.warn(
			`Parameter matchers are JavaScript and cannot run in PHP. The PHP files of these pages also get values that do not match, and have to check them:\n${list(withMatcher)}`
		);
	}
	if (needNode.size) {
		site.warn(
			`Nothing runs these files after the build, because php-static has no JavaScript on the server. Prerender what they are for, write them in PHP, or use js-ssr:\n${list(needNode)}`
		);
	}
	if (unanswered.length) {
		site.warn(
			`Nothing answers at the addresses of these pages. Prerender them, or set the option \`fallback\` so that the browser renders them:\n${list(unanswered)}`
		);
	}
	const unused = [...php.values()].filter((file) => !site.used.has(file));
	if (unused.length) {
		site.warn(
			`No page needs these files, so they never run:\n${list(unused.map(({ rel }) => rel))}`
		);
	}
	if (site.unannounced.size) {
		site.warn(
			`The browser does not know that PHP loads data for these pages or guards them, and does not ask it when a visitor comes by a link. Add phpLoads(), which sveltekit-php exports, to the plugins in vite.config.js, before sveltekit():\n${list(site.unannounced)}`
		);
	}
}
