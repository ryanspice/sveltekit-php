export interface AdapterOptions {
    /** Production runtime strategy. Defaults to `php-static`. */
    mode?: AdapterMode;
    /** Generated route/runtime output directory. */
    out?: string;
    /** Client asset output directory (defaults to out), or an absolute asset URL. */
    assets?: string;
    /** Generate Brotli and gzip variants for emitted assets. */
    precompress?: boolean;
    /** Let the browser render pages that have no file. True writes `200.html`, a string names the file. */
    fallback?: boolean | string;
    /** Fail instead of warning when safety or compatibility checks fail. */
    strict?: boolean;
    /** Fixed public base path such as `/sites/example.test`. */
    basePath?: string;
    /** Use the configured base path, or the folder that the site is in on the host (`php-static`). */
    baseMode?: 'fixed' | 'auto';
    /** Optional markers used to reject a build from the wrong consumer repository. */
    buildIdentity?: BuildIdentityContract | false;
}
export type AdapterMode = 'php-static' | 'js-ssr';
export interface BuildIdentityContract {
    name?: string;
    required?: string[];
    forbidden?: string[];
    extensions?: string[];
}
