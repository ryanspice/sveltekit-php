import type { Builder } from '../types.js';
import { type ServerFiles } from './server-files.js';
import type { Site } from './site.js';
/** Write what answers at every address: rendered pages, redirects, endpoints and other pages. */
export declare function writeEntries(site: Site, builder: Builder, js: ServerFiles['js'], hasFallback: boolean): Promise<void>;
