import type { Builder } from '../types.js';
import type { RouteManifest } from './manifest.js';
import { type Site } from './site.js';
/** The path of a file that the adapter brings along, from its bundle or from its source. */
export declare function runtimeFile(name: string): Promise<string>;
/** Write the PHP files that the entries of the site use, and the router that finds the entries. */
export declare function writeRuntime(site: Site, builder: Builder, { manifest, fallback }: {
    manifest: RouteManifest;
    fallback: string | null;
}): Promise<void>;
/** Write the app's own PHP files. They only define functions, and nobody may ask for them. */
export declare function writeProtectedFiles(site: Site): Promise<void>;
