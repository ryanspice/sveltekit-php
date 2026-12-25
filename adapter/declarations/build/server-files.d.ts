import type { AdapterMode } from '../types.js';
import { type PhpFileKind, type PhpHandlers } from '../utils/php-handlers.js';
import { type RouteFiles } from '../utils/routing.js';
import { type LoadUses } from './uses.js';
/** A `+*.php` route file that takes part in the build. */
export interface PhpFile {
    /** Its path from the routes folder, such as `/blog/+page.server.php`. */
    rel: string;
    folder: string;
    kind: PhpFileKind;
    /** `+page@.server.php` and `+layout@.server.php` leave out the layouts above them. */
    resets: boolean;
    /** The file as it goes into the output, and its name there. */
    source: string;
    copy: string;
    handlers: PhpHandlers;
    /** Whether it has code outside of functions, which may keep visitors away. */
    runs: boolean;
    /** Its other functions, by their full names. */
    helpers: string[];
    uses: LoadUses;
}
export interface ServerFiles {
    /** By folder and kind, such as `blog:page`. */
    php: Map<string, PhpFile>;
    /** Files with JavaScript that PHP does not replace, in the same way. */
    js: Map<string, string>;
    /** PHP files that JavaScript replaces, or the other way round, depending on the mode. */
    replaced: Array<{
        php: string;
        js: string;
    }>;
    conflicts: string[];
    warnings: string[];
}
/** Files that only pass requests on to PHP while the app is developed. */
export declare const isDevProxy: (source: string) => boolean;
/** Find the server files of the app, and settle which one counts where there are both kinds. */
export declare function readServerFiles(root: string, files: RouteFiles, mode: AdapterMode): Promise<ServerFiles>;
/** Whether the same folder has a JavaScript file of this kind, which ran while SvelteKit rendered. */
export declare const hasJsTwin: ({ folder, kind }: PhpFile, files: RouteFiles) => boolean;
/** The PHP files that run for a page, from the root layout down to the page itself. */
export declare function phpFilesOf(php: ServerFiles['php'], routeId: string): PhpFile[];
