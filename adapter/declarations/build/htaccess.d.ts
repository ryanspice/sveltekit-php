/**
 * Rules for Apache, and for servers that read its files. They are the same in every folder: what
 * answers there is found by where this file is, not by a base path.
 */
export declare function getHtaccess({ appDir, hasData, precompress }: {
    appDir: string;
    /** Whether pages have PHP files that load data. */
    hasData: boolean;
    precompress: boolean;
}): string;
