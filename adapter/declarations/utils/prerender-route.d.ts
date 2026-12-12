import type { Builder, Route } from '../types.js';
interface KitPage {
    id: string;
    pattern: RegExp;
    page: {
        layouts: (number | undefined)[];
        leaf: number;
    } | null;
    params: {
        matcher?: string;
    }[];
}
/**
 * Kit has already run the application's parameter matchers and sorted routes
 * during prerendering. Confirm that the one rendered node chain belongs to
 * the route whose dependencies we checked. Never infer this from regex priority
 * alone, execute matchers a second time or use this to omit a PHP bridge.
 */
export declare function confirmsRenderedRoute(routes: Map<string, KitPage>, matches: Route[], selected: Route, nodeIds: number[]): boolean;
/** Cache only within one adapt() call, and only load for real matcher overlaps. */
export declare function createPrerenderProof(builder: Builder): (matches: Route[], selected: Route, ids?: number[]) => Promise<boolean>;
export {};
