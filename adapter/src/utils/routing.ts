import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Builder, Route } from '../types.js';

/** File names in every folder of the routes. A folder is `''` for the root, otherwise like `(app)/blog`. */
export type RouteFiles = Map<string, string[]>;

export async function readRouteFiles(root: string, folder = ''): Promise<RouteFiles> {
	const files: RouteFiles = new Map([[folder, []]]);
	const entries = await readdir(path.join(root, folder), { withFileTypes: true }).catch(() => []);
	for (const entry of entries) {
		const name = path.posix.join(folder, entry.name);
		if (!entry.isDirectory()) files.get(folder)!.push(entry.name);
		else for (const [below, names] of await readRouteFiles(root, name)) files.set(below, names);
	}
	return files;
}

/** The folder of a route, as it is in `RouteFiles`. */
export const folderOf = (routeId: string) => routeId.replace(/^\/|\/$/g, '');

/** The parts of a route that are in its address. `(groups)` are not. */
export const addressParts = (routeId: string) =>
	routeId.split('/').filter((part) => part && !/^\([^)]+\)$/.test(part));

/** Whether a parameter has a matcher, which is JavaScript and cannot run in PHP. */
export const hasMatcher = (routeId: string) => /\[[^\]]*=/.test(routeId);

/** From a route's own folder up to the root, `''`. */
export function foldersUp(routeId: string): string[] {
	const parts = folderOf(routeId).split('/').filter(Boolean);
	return [...parts.keys(), parts.length].reverse().map((end) => parts.slice(0, end).join('/'));
}

/** Routes that match an address, by Kit's precedence. The address has no base path. */
export function matchingRoutes(builder: Builder, address: string): Route[] {
	const bare = address.replace(/\/$/, '');
	return builder.routes.filter(
		({ pattern }) => pattern.test(bare || '/') || pattern.test(bare + '/')
	);
}

export function routeHasPage(route: Route, files: RouteFiles): boolean {
	if (route.page && route.api) return route.page.methods.length > 0;
	return (files.get(folderOf(route.id)) ?? []).some((file) => /^\+page(?:@[^.]*)?\./.test(file));
}

const ENCODED: Record<string, string> = { '%': '%25', '/': '%2[Ff]', '?': '%3[Ff]', '#': '%23' };

/** Route text as in Kit's own patterns, which leave the characters above encoded in an address. */
const escapeText = (text: string) =>
	text
		.normalize()
		.split(/([%/?#])/)
		.map((part, i) => (i % 2 ? ENCODED[part] : part.replace(/[.*+^${}()|[\]\\~]/g, '\\$&')))
		.join('');

/**
 * The pattern of a route, for PHP. `names` has the parameters in the order of the pattern's groups,
 * with three dots in front of `[...rest]`.
 */
export function compilePhpRouteMatcher(routeId: string) {
	const names: string[] = [];
	const nameOf = (text: string) => text.split('=')[0];
	const segments = addressParts(routeId).map((segment) => {
		const rest = /^\[\.\.\.([^\]]+)\]$/.exec(segment);
		if (rest) {
			names.push('...' + nameOf(rest[1]));
			return '(?:/([\\s\\S]*))?';
		}
		const optional = /^\[\[([^\]]+)\]\]$/.exec(segment);
		if (optional) {
			names.push(nameOf(optional[1]));
			return '(?:/([^/]+))?';
		}
		// `[slug]`, but also `[from]-[to]`, `report-[id].pdf` and escapes such as `[x+3a]status`.
		const pieces = segment.split(/\[(.+?)\](?!\])/).map((piece, i) => {
			if (i % 2 === 0) return escapeText(piece);
			const code = /^[xu]\+(.+)$/.exec(piece);
			if (code) {
				const points = code[1].split('-').map((point) => parseInt(point, 16));
				return escapeText(String.fromCodePoint(...points));
			}
			const [, optional, dots = '', name] = /^(\[)?(\.\.\.)?([\w-]+)/.exec(piece)!;
			names.push(dots + name);
			return dots ? '([\\s\\S]*?)' : optional ? '([^/]*)?' : '([^/]+?)';
		});
		return '/' + pieces.join('');
	});
	const source = segments.length ? `^${segments.join('')}/?$` : '^/$';
	return { source, phpRegex: `~${source}~D`, names };
}

type RoutePart = {
	type: 'static' | 'required' | 'optional' | 'rest';
	content: string;
	matched: boolean;
};
const NO_PART: RoutePart = { type: 'static', content: '', matched: false };

function routeParts(id: string): RoutePart[][] {
	return addressParts(
		// Kit drops [[optional]] segments unless they end the route, possibly inside groups.
		id.replace(/\[\[[^\]]+\]\](?!(?:\/\([^/]+\))*$)/g, '')
	).map((segment) =>
		segment.split(/(\[\[.+?\]\]|\[.+?\])/).map((content, i): RoutePart => {
			if (i % 2 === 0) return { ...NO_PART, content };
			const type = content[1] === '[' ? 'optional' : content[1] === '.' ? 'rest' : 'required';
			return { type, content, matched: content.includes('=') };
		})
	);
}

/** Kit's own order of precedence (`sort_routes`), for routes that Kit does not know. */
export function compareRouteIds(idA: string, idB: string): number {
	const segmentsA = routeParts(idA);
	const segmentsB = routeParts(idB);

	for (let i = 0; i < Math.max(segmentsA.length, segmentsB.length); i++) {
		const segmentA = segmentsA[i] ?? [NO_PART];
		const segmentB = segmentsB[i] ?? [NO_PART];

		for (let j = 0; j < Math.max(segmentA.length, segmentB.length); j++) {
			const a = segmentA[j];
			const b = segmentB[j];

			if (j % 2 === 0) {
				if (a.content === b.content) continue;
				// A shallower path outranks a deeper one.
				if (a === NO_PART) return -1;
				if (b === NO_PART) return 1;
				// Alphabetical, except that `foobar` outranks `foo`.
				if (a.content.startsWith(b.content)) return -1;
				if (b.content.startsWith(a.content)) return 1;
				return a.content < b.content ? -1 : 1;
			}

			if (!a) return -1;
			if (!b) return 1;

			// The static text that follows decides between `[...rest]/x` and `[...rest]`.
			const nextA = segmentA[j + 1].content || segmentsA[i + 1]?.[0].content;
			const nextB = segmentB[j + 1].content || segmentsB[i + 1]?.[0].content;
			if (a.type === 'rest' && b.type === 'rest') {
				if (nextA && nextB) continue;
				if (nextA) return -1;
				if (nextB) return 1;
			}
			if (a.type === 'rest') return nextA && !nextB ? -1 : 1;
			if (b.type === 'rest') return nextB && !nextA ? 1 : -1;
			if (a.matched !== b.matched) return a.matched ? -1 : 1;
			if (a.type !== b.type) return a.type === 'required' ? -1 : 1;
		}
	}
	return idA < idB ? 1 : -1;
}

/**
 * The folders that own a position in a page's data, from the root down; the page itself follows.
 * Kit also counts a folder that only has an error page. That position stays empty in `__data.json`
 * and is missing from the data inside the HTML.
 */
export function layoutPositions(files: RouteFiles, routeId: string) {
	const positions: Array<{ folder: string; empty: boolean }> = [];
	// `+page@group.svelte` continues at that folder; a plain file continues at the next one up.
	const resetOf = (names: string[], kind: 'page' | 'layout') =>
		names.map((name) => name.match(`^\\+${kind}@(.*)\\.\\w+$`)?.[1]).find((name) => name != null);
	const folders = foldersUp(routeId);
	let reset: string | undefined;

	for (const folder of folders) {
		const names = (files.get(folder) ?? []).filter(
			(name) => !/\.php$|\.d\.ts$|\.(?:test|spec|stories)\./.test(name)
		);
		if (folder === folders[0]) reset = resetOf(names, 'page');
		if (reset !== undefined && folder.split('/').at(-1) !== reset) continue;

		// Kit adds a default layout to the root.
		const layout = !folder || names.some((name) => /^\+layout[@.]/.test(name));
		if (layout || names.some((name) => /^\+error\./.test(name))) {
			positions.unshift({ folder, empty: !layout });
		}
		reset = layout ? resetOf(names, 'layout') : undefined;
	}
	return positions;
}

/** The `trailingSlash` option that applies to a page, by the files Kit takes it from. */
export async function readTrailingSlash(root: string, files: RouteFiles, routeId: string) {
	const layouts = layoutPositions(files, routeId).filter(({ empty }) => !empty);
	const candidates = [
		{ folder: folderOf(routeId), kind: 'page' },
		...layouts.reverse().map(({ folder }) => ({ folder, kind: 'layout' }))
	];
	for (const { folder, kind } of candidates) {
		// An option in the universal file wins over one in the server file.
		for (const suffix of ['', '.server']) {
			for (const extension of ['.js', '.ts']) {
				const name = `+${kind}${suffix}${extension}`;
				if (!files.get(folder)?.includes(name)) continue;
				const source = await readFile(path.join(root, folder, name), 'utf8');
				const option =
					/export\s+const\s+trailingSlash\b[^='"`]*=\s*['"`](never|always|ignore)['"`]/;
				const value = option.exec(source)?.[1];
				if (value) return value as 'never' | 'always' | 'ignore';
			}
		}
	}
	return 'never';
}
