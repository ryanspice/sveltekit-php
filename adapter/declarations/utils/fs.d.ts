import type { Dirent } from 'node:fs';
/** Bound open files. Finish the current batch before returning results or reporting its first error. */
export declare function mapFiles<T, R>(files: T[], work: (file: T) => Promise<R>): Promise<R[]>;
/** Share directory reads between overlapping source, lib and route scans for one build only. */
export declare function directoryReader(): (root: string, skip?: ReadonlySet<string>) => Promise<Map<string, Dirent<string>[]>>;
export declare function exists(p: string): Promise<boolean>;
