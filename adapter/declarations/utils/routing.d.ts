import type { Route } from '../types.js';
/** File names in every folder of the routes. A folder is `''` for the root, otherwise like `(app)/blog`. */
export type RouteFiles = Map<string, string[]>;
export declare function readRouteFiles(root: string, read?: (root: string, skip?: ReadonlySet<string>) => Promise<Map<string, import("fs").Dirent<string>[]>>): Promise<RouteFiles>;
/** The folder of a route, as it is in `RouteFiles`. */
export declare const folderOf: (routeId: string) => string;
/** The parts of a route that are in its address. `(groups)` are not. */
export declare const addressParts: (routeId: string) => string[];
/** Whether a parameter has a matcher, which is JavaScript and cannot run in PHP. */
export declare const hasMatcher: (routeId: string) => boolean;
/** From a route's own folder up to the root, `''`. */
export declare function foldersUp(routeId: string): string[];
/**
 * The literal folders before the first parameter rule out most routes without running a regex.
 * Stop at escapes too: their spelling in an address may differ from that in the route ID.
 * A prefix only narrows the search. It never decides which of the matches takes precedence.
 */
export declare class RouteIndex<T> {
    readonly groups: Record<string, T[]>;
    depth: number;
    add(id: string, value: T): void;
    /** All possible matches, including routes that start with a parameter. */
    candidates(address: string): Generator<T, void, unknown>;
}
/** Match prerendered addresses and redirects in Kit's order, using Kit's actual patterns. */
export declare function routeMatcher(routes: Route[]): (address: string) => Route[];
export declare function routeHasPage(route: Route, files: RouteFiles): boolean;
/**
 * The pattern of a route, for PHP. `names` has the parameters in the order of the pattern's groups,
 * with three dots in front of `[...rest]`.
 */
export declare function compilePhpRouteMatcher(routeId: string): {
    source: string;
    phpRegex: string;
    names: string[];
};
type RoutePart = {
    type: 'static' | 'required' | 'optional' | 'rest';
    content: string;
    matched: boolean;
};
/** Parse each ID once per sort or merge. A watch build must not retain earlier routes. */
export declare const routeOrder: (id: string) => {
    id: string;
    segments: RoutePart[][];
};
type RouteOrder = ReturnType<typeof routeOrder>;
/** Kit's own order of precedence (`sort_routes`), for routes that Kit does not know. */
export declare function compareRoutes({ id: idA, segments: segmentsA }: RouteOrder, { id: idB, segments: segmentsB }: RouteOrder): number;
/**
 * The folders that own a position in a page's data, from the root down; the page itself follows.
 * Kit also counts a folder that only has an error page. That position stays empty in `__data.json`
 * and is missing from the data inside the HTML.
 */
export declare function layoutPositions(files: RouteFiles, routeId: string): {
    folder: string;
    empty: boolean;
}[];
/** The `trailingSlash` option that applies to a page, by the files Kit takes it from. */
export declare function readTrailingSlash(root: string, files: RouteFiles, routeId: string): Promise<"never" | "always" | "ignore">;
export {};
