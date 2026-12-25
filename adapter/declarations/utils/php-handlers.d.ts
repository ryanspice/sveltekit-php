export type PhpFileKind = 'page' | 'layout' | 'endpoint';
/** The functions of a route file that the runtime calls, by their names in the build. */
export interface PhpHandlers {
    load?: string;
    /** By the name of the form action. */
    actions: Record<string, string>;
    /** By HTTP method. */
    methods: Record<string, string>;
}
/** The file without its comments. Strings stay: they can use variables. */
export declare const withoutComments: (source: string) => string;
/**
 * Read a route file. Its handlers get names of their own, because the files of a page's layouts
 * run in the same process and may all have a `load`.
 */
export declare function readPhpHandlers(source: string, rel: string, kind: PhpFileKind, prefix: string): {
    source: string;
    handlers: PhpHandlers;
    runs: boolean;
    /** Functions that PHP declares in any case. No other file of the same page may have them. */
    helpers: string[];
    declares: string[];
    /** Functions the file calls but does not declare. */
    calls: string[];
};
