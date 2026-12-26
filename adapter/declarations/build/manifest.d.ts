import { RouteIndex } from '../utils/routing.js';
/** The order also counts across prefixes. A match with no PHP entry still stops the search. */
export type RouteManifest = RouteIndex<[order: number, pattern: string, folder: string | null]>;
/**
 * The list router.php goes through when there is no folder for an address, in SvelteKit's order.
 * `phpEndpoints` are routes that SvelteKit does not know, and `entries` are folders with an entry.
 */
export declare function buildManifest(routeIds: string[], phpEndpoints: string[], entries: Set<string>): RouteManifest;
