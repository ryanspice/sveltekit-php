import { type PhpFile } from './server-files.js';
import { type Site } from './site.js';
export interface PageRoute {
    id: string;
    /** The `+server.php` at the same address. */
    endpoint?: PhpFile;
}
export declare function writeEndpoint(site: Site, folder: string, file: PhpFile, hasPage?: boolean): Promise<void>;
/** Turn a page that SvelteKit rendered at build time into PHP. */
export declare function writeRenderedPage(site: Site, { folder, file, slash }: {
    folder: string;
    file: string;
    slash: boolean;
}, route: PageRoute): Promise<void>;
/** Write the entry of a page that SvelteKit could not render at build time. The client does it. */
export declare function writeShellPage(site: Site, folder: string, route: PageRoute, { slash }?: {
    slash?: boolean | undefined;
}): Promise<void>;
/** Write the page that only starts the client. */
export declare function convertShell(site: Site, html: string): string;
/** Write a redirect that SvelteKit found while it rendered the site. */
export declare function writeRedirect(site: Site, folder: string, { status, location }: {
    status: number;
    location: string;
}): Promise<void>;
/** The folder of an address of the built site, which begins with the base path. */
export declare function folderOfAddress(site: Site, address: string): string;
