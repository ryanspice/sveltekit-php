export type ModuleInput = {
    dataPhp: string;
    relToRoot: string;
    templateJson: string;
    staticGet: boolean;
    precompute?: boolean;
};
export declare function canShareLayout(input: ModuleInput): boolean;
/**
 * Mirror sk_build_embed_data only for small JSON node lists. Every unsupported
 * shape goes through PHP, including deferred and cyclic devalue tables. Limit
 * expanded output while walking references, before materializing a large tree.
 */
export declare function precomputeNodes(template: string): string | null;
type Layout = {
    filename: string;
    source: string;
};
export declare function buildPageModule(input: ModuleInput): {
    filename: string;
    source: string;
    dataEntry: string;
    bootstrap: string;
    precomputed: boolean;
    layout: Layout | undefined;
};
/** Factor only repeated, bounded, static layouts that yield a measurable net reduction. */
export declare function buildPageModules(inputs: ModuleInput[]): {
    filename: string;
    source: string;
    dataEntry: string;
    bootstrap: string;
    precomputed: boolean;
    layout: Layout | undefined;
}[];
export {};
