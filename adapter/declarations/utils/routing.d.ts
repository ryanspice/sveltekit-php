import type { Builder, Route } from '../types.js';
export declare function matchingRoutes(builder: Builder, navPath: string): Route[];
export declare function findRouteForNavPath(builder: Builder, navPath: string): Route | null;
export declare function compilePhpRouteMatcher(routeId: string): {
    phpRegex: string;
    phpMap: string;
};
export declare function buildLayoutChainCandidates(routeIdPosix: string): string[];
/** Kit's own order of precedence (`sort_routes`), for routes that Kit does not know. */
export declare function compareRouteIds(idA: string, idB: string): number;
/**
 * The folders that own a position in a page's data, from the root down; the page itself follows.
 * Kit also counts a folder that only has an error page. That position stays empty in `__data.json`
 * and is missing from the data inside the HTML.
 */
export declare function pageDataFolders(routeId: string, routesBasePath: string): Promise<{
    folder: string;
    empty: boolean;
}[]>;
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
 * The route list for router.php, in Kit's order: the first match wins, as it does in Kit.
 * `phpEndpoints` are `+server.php` routes; Kit never sees those. With `written`, routes without
 * a generated file are left out.
 */
export declare function generateRouteManifest(builder: Builder, { phpEndpoints, written }?: {
    phpEndpoints?: string[];
    written?: (file: string) => Promise<boolean>;
}): Promise<RouteManifestEntry[]>;
/**
 * Read trailingSlash configuration from route files
 */
export declare function readTrailingSlashFromRoute(routeId: string, routesBasePath: string): Promise<'never' | 'always' | 'ignore' | undefined>;
