import {
	addressParts,
	compareRouteIds,
	compilePhpRouteMatcher,
	hasMatcher
} from '../utils/routing.js';

/** Patterns with the folder that has the entry, or null when PHP has none for the route. */
export type RouteManifest = Array<[pattern: string, folder: string | null]>;

/**
 * The list router.php goes through when there is no folder for an address, in SvelteKit's order.
 * `phpEndpoints` are routes that SvelteKit does not know, and `entries` are folders with an entry.
 */
export function buildManifest(
	routeIds: string[],
	phpEndpoints: string[],
	entries: Set<string>
): RouteManifest {
	// The routes are already sorted. The length of an ID says nothing about precedence.
	const ids = [...routeIds];
	for (const id of phpEndpoints) {
		if (ids.includes(id)) continue;
		const at = ids.findIndex((other) => compareRouteIds(id, other) < 0);
		ids.splice(at < 0 ? ids.length : at, 0, id);
	}

	const manifest: RouteManifest = [];
	const later: RegExp[] = [];
	for (const id of ids.reverse()) {
		const folder = addressParts(id).join('/');
		const { source, phpRegex } = compilePhpRouteMatcher(id);
		const hasParameters = id.includes('[');
		if (entries.has(folder)) {
			// The router finds a folder without parameters by its name.
			if (!hasParameters) continue;
			manifest.push([phpRegex, folder]);
			later.push(new RegExp(source));
		} else if (!hasMatcher(id) && later.length) {
			// Without an entry of its own, a route is only listed to keep those after it from answering
			// in its place. One with a matcher may not match at all, which PHP cannot tell.
			if (hasParameters || later.some((pattern) => pattern.test('/' + folder))) {
				manifest.push([phpRegex, null]);
			}
		}
	}
	return manifest.reverse();
}
