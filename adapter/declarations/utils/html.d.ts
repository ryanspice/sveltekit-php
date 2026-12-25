export interface Range {
    start: number;
    end: number;
}
export interface Element extends Range {
    /** In lower case. `end` is the end of the start tag. */
    name: string;
    /** What is inside a script, a style or another element that holds text only. */
    content?: Range;
    /** The end of such an element. */
    close?: number;
    /** Inside a template or a noscript, whose scripts never run. */
    inert: boolean;
}
/** The elements of a page, but not what looks like one in a comment, a script or other text. */
export declare function findElements(html: string): Generator<Element>;
/** The attributes of a start tag, with the position of their values. */
export declare function findAttributes(html: string, { start, end, name }: Element): Generator<{
    name: string;
    value: string;
    start: number;
    end: number;
}, void, unknown>;
/** Scripts in the page itself that a browser runs. */
export declare function findScripts(html: string): Generator<{
    start: number;
    end: number;
    content: Range;
}, void, unknown>;
/** The script with which SvelteKit starts a page in the browser. All positions are in the HTML. */
export interface Boot {
    script: Range;
    /** Strings in the script, without those in the page's data, and the code right before each. */
    strings: Array<Range & {
        value: string;
        after: string;
    }>;
    /** `location` in expressions such as `new URL("..", location)`. */
    locations: Range[];
    /** What the client gets for the page. Null when it has to ask for all of it (`ssr = false`). */
    page: null | {
        nodeIds: number[];
        /** The data of every node, as JavaScript source. */
        data: Range[];
        form: Range | null;
        error: Range | null;
    };
}
/**
 * Find that script. SvelteKit writes `kit.start(app, element, { node_ids, data, form, error })` or a
 * variant of it, depending on its version and the app's configuration.
 */
export declare function findBoot(html: string): Boot | null;
export interface Edit extends Range {
    /** PHP code with its tags, or plain text. */
    code: string;
}
/** PHP code followed by what `toPhp` returned. */
export declare const joinPhp: (code: string, page: string) => string;
/** Turn HTML into a PHP file that prints it, with some of its parts replaced. */
export declare function toPhp(html: string, edits?: Edit[]): string;
