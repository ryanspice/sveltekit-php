type ModuleInput = {
    dataPhp: string;
    relToRoot: string;
    templateJson: string;
    staticGet: boolean;
};
/**
 * Mirror sk_build_embed_data only for small JSON node lists. Every unsupported
 * shape goes through PHP, including deferred and cyclic devalue tables. Limit
 * expanded output while walking references, before materializing a large tree.
 */
export declare function precomputeNodes(template: string): string | null;
/** A page and its public data endpoint pin the same private metadata generation. */
export declare function buildPageModule({ dataPhp, relToRoot, templateJson, staticGet }: ModuleInput): {
    filename: string;
    source: string;
    dataEntry: string;
    bootstrap: string;
    precomputed: boolean;
};
export {};
