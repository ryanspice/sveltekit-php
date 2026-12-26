import { exec } from 'node:child_process';
import { copyFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(exec);

/** @param {string} cwd */
export async function installConsumer(cwd) {
	// A fixture can live under the checkout in CI. Keep its manifest and lock
	// independent while reusing the same pnpm store and package links.
	await copyFile(
		new URL('../../pnpm-workspace.yaml', import.meta.url),
		path.join(cwd, 'pnpm-workspace.yaml')
	);
	try {
		await run('pnpm install --no-frozen-lockfile --ignore-scripts', { cwd, windowsHide: true });
	} catch (error) {
		if (!(error instanceof Error && 'stdout' in error)) throw error;
		throw new Error(`Consumer install failed in ${cwd}\n${error.stdout}\n${error.message}`, {
			cause: error
		});
	}
}
