export declare const posixify: (p: string) => string;
export declare function toPhpIdentifier(s: string): string;
/** What the functions of a route file start with in the build, such as `sk_blog_page_server`. */
export declare function fnPrefixForServerFile(serverRelPosix: string): string;
/** A value as PHP source. */
export declare function phpValue(value: unknown): string;
