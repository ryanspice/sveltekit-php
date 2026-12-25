import type { Builder, Route } from '../types.js';
/** File names in every folder of the routes. A folder is `''` for the root, otherwise like `(app)/blog`. */
export type RouteFiles = Map<string, string[]>;
export declare function readRouteFiles(root: string, folder?: string): Promise<RouteFiles>;
/** The folder of a route, as it is in `RouteFiles`. */
export declare const folderOf: (routeId: string) => string;
/** The parts of a route that are in its address. `(groups)` are not. */
export declare const addressParts: (routeId: string) => string[];
/** Whether a parameter has a matcher, which is JavaScript and cannot run in PHP. */
export declare const hasMatcher: (routeId: string) => boolean;
/** From a route's own folder up to the root, `''`. */
export declare function foldersUp(routeId: string): string[];
/** Routes that match an address, by Kit's precedence. The address has no base path. */
export declare function matchingRoutes(builder: Builder, address: string): Route[];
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
/** Kit's own order of precedence (`sort_routes`), for routes that Kit does not know. */
export declare function compareRouteIds(idA: string, idB: string): number;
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
