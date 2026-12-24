/** Shared by generated action entrypoints and the PHP-to-JavaScript proxy. */
export declare function getPhpRequestSecurity(): string;
export declare function getBridgeRuntime(inline?: boolean): Record<string, string>;
export declare function getDataPhp(includes: string[], base?: string, relToRoot?: string, gaps?: number[]): string;
export declare function getMissingActionPhp(relToRoot?: string): string;
export declare function getActionPhp(includes: string[], routeId: string, pagePrefix: string | null, relToRoot?: string): string;
export declare function getBootstrapPhp(requirePrefix?: string, relToRoot?: string, load?: string, inline?: string | null, layoutFile?: string): string;
export declare function getFooterPhp(relToRoot?: string): string;
export declare function getMinimalBootstrapPhp(requirePrefix?: string, relToRoot?: string): string;
export declare function getApiPhp(includes: string[], prefix: string, base: string, routeRegex: string, routeParamMapPhp: string, compatRel?: string, relToRoot?: string): string;
export declare function getSharedApiPhp(): string;
export declare function getRouterPhp(base: string, mode: 'php-static' | 'js-ssr', fallback?: string | boolean): string;
