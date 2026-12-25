import type { AdapterMode } from '../types.js';
import type { RouteFiles } from '../utils/routing.js';
import type { PhpFile, ServerFiles } from './server-files.js';
/** What the steps of a build share. */
export interface Site {
    mode: AdapterMode;
    /** The output. On the host its content goes into the folder that the site's address names. */
    out: string;
    routesRoot: string;
    files: RouteFiles;
    php: ServerFiles['php'];
    /** The base path in what SvelteKit rendered. */
    builtBase: string;
    /** The base path the site gets on the host. Null when PHP finds it by the folder the site is in. */
    base: string | null;
    /** Whether pages name other files relative to their own address. */
    relative: boolean;
    /** The site's own origin, if the config of SvelteKit has it, and others that may send forms. */
    origins: {
        own: string;
        trusted: string[];
    };
    /** The folder with the client's files, `_app` by default. */
    appDir: string;
    /** Whether the client was built to ask for the data of PHP loads. */
    clientAsksForPhp: boolean;
    /** Folders that have an `index.php`. */
    entries: Set<string>;
    /** PHP files that an entry runs. */
    used: Set<PhpFile>;
    /** Routes with PHP loads that the client does not know about. */
    unannounced: Set<string>;
    /** Set when an entry shows the page that only starts the client. */
    needsShell: boolean;
    /** Set when PHP answers for the data of a page. */
    hasData: boolean;
    warn(message: string): void;
    /** Stop the build in strict mode, otherwise warn. */
    problem(message: string): void;
}
export declare const depthOf: (folder: string) => number;
/** Code that loads a file of the output from an entry in `folder`. */
export declare const phpRequire: (folder: string, file: string, once?: boolean) => string;
export declare function writeOutput(site: Site, file: string, text: string): Promise<void>;
/** Whether the base path in the pages has to be replaced when they are shown. */
export declare const isMoved: (site: Site) => boolean;
