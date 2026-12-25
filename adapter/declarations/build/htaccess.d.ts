/**
 * Rules for Apache, and for servers that read its files. They are the same in every folder: what
 * answers there is found by where this file is, not by a base path.
 */
export declare function getHtaccess({ appDir, hasData, precompress, own }: {
    appDir: string;
    /** Whether PHP answers for the data of a page. */
    hasData: boolean;
    precompress: boolean;
    /** The app's own rules. They come first, because the rules here end with one for every address. */
    own?: string;
}): string;
