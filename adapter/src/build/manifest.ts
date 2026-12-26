import {
	addressParts,
	compilePhpRouteMatcher,
	hasMatcher,
	compareRoutes,
	routeOrder,
	RouteIndex
} from '../utils/routing.js';

/** The order also counts across prefixes. A match with no PHP entry still stops the search. */
export type RouteManifest = RouteIndex<[order: number, pattern: string, folder: string | null]>;

/** Insert PHP-only endpoints without changing the order Kit supplied for its own routes. */
function withEndpoints(routeIds: string[], phpEndpoints: string[]) {
	if (!phpEndpoints.length) return routeIds;
	const known = new Set(routeIds);
	const extra = [...new Set(phpEndpoints)].filter((id) => !known.has(id));
	if (!extra.length) return routeIds;
	const routes = routeIds.map(routeOrder);
	const endpoints = extra.map(routeOrder);

	// Kit compares rest parameters using the text after them. Those comparisons can depend
	// on the pair of routes, so a fresh sort could move an existing route past another.
	if (
		!routeIds.some((id) => id.includes('[...')) &&
		!extra.some((id) => id.includes('[...')) &&
		routes.every((route, i) => i === 0 || compareRoutes(routes[i - 1], route) <= 0)
	) {
		return routes
			.concat(endpoints)
			.sort(compareRoutes)
			.map(({ id }) => id);
	}
	for (const endpoint of endpoints) {
		const at = routes.findIndex((route) => compareRoutes(endpoint, route) < 0);
		routes.splice(at < 0 ? routes.length : at, 0, endpoint);
	}
	return routes.map(({ id }) => id);
}

/**
 * The list router.php goes through when there is no folder for an address, in SvelteKit's order.
 * `phpEndpoints` are routes that SvelteKit does not know, and `entries` are folders with an entry.
 */
export function buildManifest(
	routeIds: string[],
	phpEndpoints: string[],
	entries: Set<string>
): RouteManifest {
	const ids = withEndpoints(routeIds, phpEndpoints);
	const rows: Array<[id: string, pattern: string, folder: string | null]> = [];
	const later = new RouteIndex<RegExp>();
	const matchesLater = (address: string) => {
		for (const pattern of later.candidates(address)) if (pattern.test(address)) return true;
		return false;
	};
	for (let i = ids.length - 1; i >= 0; i--) {
		const id = ids[i];
		const folder = addressParts(id).join('/');
		const hasParameters = id.includes('[');
		if (entries.has(folder)) {
			// The router finds a folder without parameters by its name.
			if (!hasParameters) continue;
			const { source, phpRegex } = compilePhpRouteMatcher(id);
			rows.push([id, phpRegex, folder]);
			later.add(id, new RegExp(source));
		} else if (rows.length && !hasMatcher(id)) {
			// Without an entry of its own, a route is only listed to keep those after it from answering
			// in its place. One with a matcher may not match at all, which PHP cannot tell.
			if (hasParameters || matchesLater('/' + folder)) {
				rows.push([id, compilePhpRouteMatcher(id).phpRegex, null]);
			}
		}
	}
	const manifest: RouteManifest = new RouteIndex();
	rows.reverse().forEach(([id, pattern, folder], i) => manifest.add(id, [i, pattern, folder]));
	return manifest;
}
