import type { Dirent } from 'node:fs';
import { access, readdir } from 'node:fs/promises';
import path from 'node:path';

/** Bound open files. Finish the current batch before returning results or reporting its first error. */
export async function mapFiles<T, R>(files: T[], work: (file: T) => Promise<R>): Promise<R[]> {
	const results: R[] = [];
	const limit = 16;
	for (let i = 0; i < files.length; i += limit) {
		const batch = await Promise.allSettled(files.slice(i, i + limit).map(work));
		for (const item of batch) {
			if (item.status === 'rejected') throw item.reason;
			results.push(item.value);
		}
	}
	return results;
}

/** Share directory reads between overlapping source, lib and route scans for one build only. */
export function directoryReader() {
	const pending = new Map<string, Promise<Dirent[]>>();
	return async (root: string, skip?: ReadonlySet<string>) => {
		const tree = new Map<string, Dirent[]>();
		let level = [''];
		while (level.length) {
			const children = await mapFiles(level, async (folder) => {
				const dir = path.join(root, folder);
				let read = pending.get(dir);
				if (!read) {
					read = readdir(dir, { withFileTypes: true }).catch(() => []);
					pending.set(dir, read);
				}
				const entries = await read;
				tree.set(folder, entries);
				return entries
					.filter((entry) => entry.isDirectory() && !skip?.has(entry.name))
					.map((entry) => path.posix.join(folder, entry.name));
			});
			level = children.flat();
		}

		// Walk in filesystem order. Route precedence, generated names and warnings
		// must not depend on the order in which directory reads finished.
		const ordered = new Map<string, Dirent[]>();
		function visit(folder: string) {
			const entries = tree.get(folder)!;
			ordered.set(folder, entries);
			for (const entry of entries) {
				if (entry.isDirectory() && !skip?.has(entry.name))
					visit(path.posix.join(folder, entry.name));
			}
		}
		visit('');
		return ordered;
	};
}

export async function exists(p: string) {
	try {
		await access(p);
		return true;
	} catch {
		return false;
	}
}
