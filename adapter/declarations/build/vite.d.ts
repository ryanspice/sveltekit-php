/** Whether the plugin has worked on the client of the current build. */
export declare const clientKnowsPhp: () => boolean;
/** The part of a Vite plugin that this one uses. It fits every version of Vite. */
export interface PhpLoadsPlugin {
    name: string;
    apply: 'build';
    enforce: 'pre';
    transform(code: string, id: string): Promise<string | undefined>;
}
/**
 * Tell SvelteKit's client which pages and layouts have a PHP `load`. It asks the server for data only
 * where it knows of a `load`, and it does not look at PHP files.
 *
 * With SvelteKit 3 the adapter adds this plugin by itself. With SvelteKit 2, add it to the plugins in
 * `vite.config.js`, before `sveltekit()`. `routes` is the routes folder if it is not `src/routes`.
 */
export declare function phpLoads({ routes }?: {
    routes?: string;
}): PhpLoadsPlugin;
