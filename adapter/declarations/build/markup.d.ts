import { type Boot, type Edit, type Range } from '../utils/html.js';
/** Give a page that was built for one base path the one it is found at. */
export declare function moveToRuntimeBase(html: string, boot: Boot | null, base: string, appDir: string): Edit[];
/**
 * Relative addresses of a page only fit the address it was rendered for. With a slash at its end
 * they need a `<base>` that names the original.
 */
export declare function anchorRelativeAddresses(html: string, boot: Boot | null, folder: string): Edit[];
/** Scripts with values SvelteKit had deferred, for nodes whose data now comes from PHP. */
export declare function findUnusedChunks(html: string, kept: Range[]): Edit[];
/** The same for the lines after the first one of a `__data.json`. Returns the ones that stay. */
export declare function keepUsedChunks(nodes: unknown[], lines: string[]): string;
/** Whether the page's content security policy only allows its script by a hash. */
export declare const hasScriptHash: (html: string, boot: Boot | null) => boolean;
/**
 * Apply the edits. `setup` is code that has to run before the first output. It is not empty when
 * the page's script changes with every request, and with it the hash that comes before it.
 */
export declare function printPage(html: string, boot: Boot | null, edits: Edit[]): {
    setup: string;
    php: string;
};
