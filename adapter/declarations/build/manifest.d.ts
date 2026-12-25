/** Patterns with the folder that has the entry, or null when PHP has none for the route. */
export type RouteManifest = Array<[pattern: string, folder: string | null]>;
/**
 * The list router.php goes through when there is no folder for an address, in SvelteKit's order.
 * `phpEndpoints` are routes that SvelteKit does not know, and `entries` are folders with an entry.
 */
export declare function buildManifest(routeIds: string[], phpEndpoints: string[], entries: Set<string>): RouteManifest;
