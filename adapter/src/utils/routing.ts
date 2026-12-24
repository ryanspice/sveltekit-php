import { stripLeadingSlash } from './paths.js';
import type { Builder, Route } from '../types.js';
import { readFile, readdir, access } from 'fs/promises';
import path from 'path';

export function matchingRoutes(builder: Builder, navPath: string): Route[] {
	// navPath is usually "/foo/" from builder.prerendered.pages.
	// Some patterns match with/without trailing slash, so try both.
	const withSlash = navPath.endsWith('/') ? navPath : `${navPath}/`;
	const withoutSlash = navPath.endsWith('/') ? navPath.slice(0, -1) : navPath;

	// Preserve Kit priority. A dynamic ID can be longer than a literal route.
	return builder.routes.filter((r) => r.pattern?.test(withSlash) || r.pattern?.test(withoutSlash));
}

export function findRouteForNavPath(builder: Builder, navPath: string): Route | null {
	const matches = matchingRoutes(builder, navPath);
	const literal = navPath.replace(/\/$/, '') || '/';
	return matches.find((route) => route.id === literal) ?? matches[0] ?? null;
}

// The result sits between `~` delimiters in a single-quoted PHP string.
function escapeRegexSegment(s: string) {
	return s.replace(/[.*+?^${}()|[\]\\~]/g, '\\$&').replaceAll("'", '\\x27');
}

function normalizeParamName(raw: string): string {
	return raw.split('=')[0] ?? raw;
}

export function compilePhpRouteMatcher(routeId: string) {
	const id = routeId.startsWith('/') ? routeId : `/${routeId}`;
	const parts = stripLeadingSlash(id).split('/').filter(Boolean);

	let re = '^';
	const map: Array<{ idx: number; name: string }> = [];
	let groupIdx = 0;

	for (let i = 0; i < parts.length; i++) {
		const seg = parts[i];
		if (seg.startsWith('(') && seg.endsWith(')')) continue;

		const restMatch = seg.match(/^\[\.\.\.(.+)\]$/);
		if (restMatch) {
			groupIdx += 1;
			map.push({ idx: groupIdx, name: normalizeParamName(restMatch[1]) });
			re += `(?:/(.*))?`;
			continue;
		}

		const optMatch = seg.match(/^\[\[(.+)\]\]$/);
		if (optMatch) {
			groupIdx += 1;
			map.push({ idx: groupIdx, name: normalizeParamName(optMatch[1]) });
			re += `(?:/([^/]+))?`;
			continue;
		}

		// `[slug]`, but also `[from]-[to]`, `report-[id].pdf` and escapes such as `[x+3a]status`.
		const pieces = seg.split(/\[(.+?)\](?!\])/);
		const whole = pieces.length === 3 && !pieces[0] && !pieces[2];
		re += '/';
		pieces.forEach((piece, j) => {
			if (j % 2 === 0) {
				re += escapeRegexSegment(piece);
				return;
			}
			const code = piece.match(/^[xu]\+(.+)$/);
			if (code) {
				const points = code[1].split('-').map((point) => parseInt(point, 16));
				re += escapeRegexSegment(String.fromCodePoint(...points));
				return;
			}
			groupIdx += 1;
			map.push({ idx: groupIdx, name: normalizeParamName(piece.replace(/^\[|^\.\.\.|\]$/g, '')) });
			if (piece.startsWith('...')) re += '(.*?)';
			else if (piece.startsWith('[')) re += '([^/]*)?';
			else re += whole ? '([^/]+)' : '([^/]+?)';
		});
	}

	if (re === '^') re += '/';
	re += '/?$';

	const phpRegex = `~${re}~`;
	const phpMap = `[${map.map((m) => `'${m.idx}' => '${m.name}'`).join(', ')}]`;

	return { phpRegex, phpMap };
}

export function buildLayoutChainCandidates(routeIdPosix: string) {
	// routeIdPosix includes groups like "/(app)/dashboard"
	// We walk up parents: "/(app)/dashboard" -> "/(app)" -> "/"
	const parts = stripLeadingSlash(routeIdPosix).split('/').filter(Boolean);
	const chain: string[] = [];
	for (let i = parts.length; i >= 0; i--) {
		const seg = parts.slice(0, i).join('/');
		chain.push(seg); // "" means routes root
	}
	return chain;
}

type RoutePart = {
	type: 'static' | 'required' | 'optional' | 'rest';
	content: string;
	matched: boolean;
};
const NO_PART: RoutePart = { type: 'static', content: '', matched: false };

function routeParts(id: string): RoutePart[][] {
	return (
		id
			// Kit drops [[optional]] segments unless they end the route, possibly inside groups.
			.replace(/\[\[[^\]]+\]\](?!(?:\/\([^/]+\))*$)/g, '')
			.split('/')
			.filter((segment) => segment && !/^\([^)]+\)$/.test(segment))
			.map((segment) =>
				segment.split(/(\[\[.+?\]\]|\[.+?\])/).map((content, i): RoutePart => {
					if (i % 2 === 0) return { ...NO_PART, content };
					const type = content[1] === '[' ? 'optional' : content[1] === '.' ? 'rest' : 'required';
					return { type, content, matched: content.includes('=') };
				})
			)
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
export async function pageDataFolders(routeId: string, routesBasePath: string) {
	const folders: Array<{ folder: string; empty: boolean }> = [];
	const chain = buildLayoutChainCandidates(routeId);
	// `+page@group.svelte` continues at that folder; a plain file continues at the next one up.
	const resetOf = (files: string[], kind: 'page' | 'layout') =>
		files.map((file) => file.match(`^\\+${kind}@(.*)\\.\\w+$`)?.[1]).find((name) => name != null);
	let reset: string | undefined;

	for (const folder of chain) {
		const files = (
			await readdir(path.join(routesBasePath, folder)).catch(() => [] as string[])
		).filter((file) => !/\.php$|\.d\.ts$|\.(?:test|spec|stories)\./.test(file));
		if (folder === chain[0]) reset = resetOf(files, 'page');
		if (reset !== undefined && folder.split('/').at(-1) !== reset) continue;

		// Kit adds a default layout to the root.
		const layout = !folder || files.some((file) => /^\+layout[@.]/.test(file));
		if (layout || files.some((file) => /^\+error\./.test(file))) {
			folders.unshift({ folder, empty: !layout });
		}
		reset = layout ? resetOf(files, 'layout') : undefined;
	}
	return folders;
}

export interface RouteManifestEntry {
	re: string;
	/** `static` only ends the search: the address has no PHP entry of its own. */
	type: 'page' | 'negotiate' | 'endpoint' | 'static';
	shim?: string;
	page?: string;
	endpoint?: string;
	trailingSlash?: 'never' | 'always' | 'ignore';
}

/**
 * Check if a file exists using access
 */
async function fileExists(filePath: string): Promise<boolean> {
	try {
		await access(filePath);
		return true;
	} catch {
		return false;
	}
}

/**
 * Check if a route has a server endpoint file (+server.js or +server.ts)
 */
async function hasServerFile(routeId: string, routesBasePath: string): Promise<boolean> {
	try {
		const strippedRouteId = stripLeadingSlash(routeId);
		const serverJsPath = path.join(routesBasePath, strippedRouteId, '+server.js');
		const serverTsPath = path.join(routesBasePath, strippedRouteId, '+server.ts');
		const serverPhpPath = path.join(routesBasePath, strippedRouteId, '+server.php');

		if (await fileExists(serverJsPath)) return true;
		if (await fileExists(serverTsPath)) return true;
		if (await fileExists(serverPhpPath)) return true;

		return false;
	} catch {
		return false;
	}
}

/**
 * The route list for router.php, in Kit's order: the first match wins, as it does in Kit.
 * `phpEndpoints` are `+server.php` routes; Kit never sees those. With `written`, routes without
 * a generated file are left out.
 */
export async function generateRouteManifest(
	builder: Builder,
	{
		phpEndpoints = [],
		written
	}: { phpEndpoints?: string[]; written?: (file: string) => Promise<boolean> } = {}
): Promise<RouteManifestEntry[]> {
	const entries: Array<{ id: string; entry: RouteManifestEntry }> = [];

	// Builder routes are already sorted. The length of an ID says nothing about precedence.
	const ids = builder.routes.map((route) => route.id);
	const phpOnly = new Set(phpEndpoints.filter((id) => !ids.includes(id)));
	for (const id of phpOnly) {
		const at = ids.findIndex((other) => compareRouteIds(id, other) < 0);
		ids.splice(at < 0 ? ids.length : at, 0, id);
	}

	for (const id of ids) {
		const routeId = id.startsWith('/') ? id : `/${id}`;
		const { phpRegex } = compilePhpRouteMatcher(id);
		const add = (entry: Omit<RouteManifestEntry, 're'>) =>
			entries.push({ id, entry: { re: phpRegex, ...entry } });

		// Read trailingSlash configuration from route files
		const routesBasePath = path.resolve(builder.config.kit.files.routes);
		let trailingSlash = await readTrailingSlashFromRoute(routeId, routesBasePath);

		// Default to config.kit.trailingSlash or 'never' if not specified
		if (!trailingSlash) {
			trailingSlash = builder.config.kit.trailingSlash || 'never';
		}

		// Check if this route has both page and server endpoints (negotiate type)
		const base = builder.config.kit.paths.base;
		let checkPath = routeId;
		if (base) {
			checkPath = path.posix.join(base, routeId);
		}

		const hasPage =
			builder.prerendered.pages.has(routeId) ||
			builder.prerendered.pages.has(`${routeId}/`) ||
			builder.prerendered.pages.has(checkPath) ||
			builder.prerendered.pages.has(`${checkPath}/`);

		let hasServerEndpoint = false;
		try {
			hasServerEndpoint = await hasServerFile(routeId, routesBasePath);
		} catch {
			hasServerEndpoint = false;
		}

		if (hasPage && hasServerEndpoint) {
			// Negotiate type - both page and endpoint exist
			add({
				type: 'negotiate',
				page: path.posix.join(base || '', `${routeId}/index.html`),
				endpoint: path.posix.join(base || '', `${routeId}/index.php`),
				trailingSlash
			});
		} else if (hasServerEndpoint) {
			// Endpoint only
			add({
				type: 'endpoint',
				shim: path.posix.join(base || '', `${routeId}/index.php`),
				trailingSlash: phpOnly.has(id) ? 'ignore' : trailingSlash
			});
		} else {
			// Page route (may be prerendered or SSR)
			add({
				type: 'page',
				shim: path.posix.join(base || '', `${routeId}/index.php`),
				trailingSlash
			});
		}
	}
	if (!written) return entries.map(({ entry }) => entry);

	// Work back from the least specific route. One without a file is only listed, to end the search,
	// when a later route with parameters would answer in its place. JavaScript matchers cannot run
	// here, so a route that has one may not end the search.
	const manifest: RouteManifestEntry[] = [];
	let shadowed = false;
	for (const { id, entry } of entries.reverse()) {
		const files = [entry.shim, entry.page, entry.endpoint].filter((file) => file !== undefined);
		// router.php finds a PHP endpoint at a fixed address by its folder.
		const byFolder = phpOnly.has(id) && !/[[(]/.test(id);
		if (!byFolder && (await Promise.all(files.map(written))).includes(true)) {
			manifest.push(entry);
			shadowed ||= id.includes('[');
		} else if (shadowed && !id.includes('=')) {
			manifest.push({ re: entry.re, type: 'static' });
		}
	}
	return manifest.reverse();
}

/**
 * Read trailingSlash configuration from route files
 */
export async function readTrailingSlashFromRoute(
	routeId: string,
	routesBasePath: string
): Promise<'never' | 'always' | 'ignore' | undefined> {
	const chain = buildLayoutChainCandidates(routeId); // e.g. ["a/b", "a", ""]

	for (const currentId of chain) {
		// currentId is relative posix path, e.g. "a/b" or ""
		const dir = path.join(routesBasePath, currentId);

		// If this is the leaf route (the one we are querying), check +page
		// Note: routeId passed in might have leading slash, currentId from chain does not (it's from buildLayoutChainCandidates which strips it? No, check impl)
		// buildLayoutChainCandidates uses stripLeadingSlash(routeIdPosix).split('/').
		// So chain elements do NOT have leading slash.
		// But routeId passed here MIGHT have leading slash (see generateRouteManifest).

		const normalizedRouteId = stripLeadingSlash(routeId);
		const normalizedCurrentId = currentId; // chain elements are already stripped

		if (normalizedCurrentId === normalizedRouteId) {
			const pageConfig = await checkFileForTrailingSlash(dir, '+page');
			if (pageConfig) return pageConfig;
		}

		// Check +layout
		const layoutConfig = await checkFileForTrailingSlash(dir, '+layout');
		if (layoutConfig) return layoutConfig;
	}

	return undefined;
}

async function checkFileForTrailingSlash(
	dir: string,
	prefix: string
): Promise<'never' | 'always' | 'ignore' | undefined> {
	for (const ext of ['.js', '.ts']) {
		try {
			const content = await readFile(path.join(dir, prefix + ext), 'utf-8');
			const match = content.match(
				/export\s+const\s+trailingSlash\s*=\s*['"](never|always|ignore)['"]/
			);
			if (match) {
				return match[1] as 'never' | 'always' | 'ignore';
			}
		} catch {
			// ignore missing files
		}
	}
	return undefined;
}
