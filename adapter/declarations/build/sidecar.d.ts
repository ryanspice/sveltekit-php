import type { Builder } from '../types.js';
/** Marks a directory as one that a build may empty. */
export declare const SIDECAR_MARKER = ".sveltekit-php-server";
/** The program that runs next to PHP in js-ssr mode. Kit 3 creates the server itself. */
export declare function nodeHandler({ base, origin }: {
    base: string;
    origin: string;
}, hasInstance: boolean): Promise<string>;
/** Write the app's Node server. Its directory is not part of the public output. */
export declare function writeSidecar(builder: Builder, dir: string, paths: {
    base: string;
    origin: string;
}): Promise<void>;
