import { execFileSync } from 'node:child_process';
import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { mapFiles } from '../adapter/src/utils/fs.ts';

export function isProtectedName(name: string) {
	return name.replace(/[. ]+$/, '').toLowerCase() === '_protected';
}

// Only include the PHP copies the adapter wrote, never other private files in
// the same folder. The local inventory stays out of the transfer.
async function handlers(folder: string) {
	const present = new Set(
		(await readdir(folder, { withFileTypes: true }))
			.filter((entry) => entry.isFile())
			.map((entry) => entry.name)
	);
	const list = '.sveltekit-php.json';
	if (
		!present.has(list) ||
		!present.has('.htaccess') ||
		(await readFile(path.join(folder, '.htaccess'), 'utf8')).trim() !== 'Require all denied'
	) {
		throw new Error(
			'Rebuild the site with the current adapter. The protected file list or deny rule is missing or invalid.'
		);
	}
	const names: unknown = JSON.parse(await readFile(path.join(folder, list), 'utf8'));
	if (
		!Array.isArray(names) ||
		!names.every(
			(name) =>
				typeof name === 'string' &&
				/^(?:.+__)?_(?:page|layout|server)(?:_\d+)?\.php$/.test(name) &&
				present.has(name)
		)
	)
		throw new Error('Missing or invalid protected PHP handler. Rebuild the site.');
	return ['.htaccess', ...new Set<string>(names)].map((name) => path.join(folder, name));
}

/** Select files once for preview, patch, full transfer and the remote keep list. */
export async function deploymentFiles(root: string) {
	if (!(await lstat(root)).isDirectory())
		throw new Error('Expected a local build directory, not a link.');
	const files: string[] = [];
	const runtime = path.join(root, '_runtime');
	let protectedDir = false;
	let generated = false;
	let level = [root];
	while (level.length) {
		const rows = await mapFiles(level, (dir) => readdir(dir, { withFileTypes: true }));
		const next: string[] = [];
		for (const [index, entries] of rows.entries()) {
			const dir = level[index];
			for (const entry of entries) {
				const name = entry.name;
				if (name === '.sveltekit-php-server') {
					throw new Error('The private Node server cannot be deployed under the web root.');
				}
				if (dir === runtime && name === 'build-stamp.json' && entry.isFile()) generated = true;
				if (dir === root && name === '_protected' && entry.isDirectory()) protectedDir = true;
				if (isProtectedName(name) || entry.isSymbolicLink()) continue;
				const file = path.join(dir, name);
				if (entry.isDirectory()) next.push(file);
				else if (entry.isFile()) files.push(file);
			}
		}
		level = next;
	}
	if (generated) {
		if (!protectedDir) throw new Error('Missing protected directory. Rebuild the site.');
		files.push(...(await handlers(path.join(root, '_protected'))));
	}
	if (!files.length) throw new Error('The deployment file list is empty.');
	// The SFTP batch and the cleanup list both use one record per line.
	if (files.some((file) => /[\r\n]/.test(file) || (path.sep === '/' && file.includes('\\')))) {
		throw new Error('A deployment path contains a line break or an ambiguous separator.');
	}
	return files;
}

/** GNU tar and bsdtar accept a NUL-separated list. A leading dash is part of the filename. */
export function archiveFiles(root: string, archive: string, names: string[], fast: boolean) {
	execFileSync('tar', ['-czf', archive, '-C', root, '--no-recursion', '--null', '-T', '-'], {
		input: names.map((name) => './' + name + '\0').join(''),
		env: fast ? { ...process.env, GZIP: '-1' } : process.env,
		windowsHide: true
	});
}
