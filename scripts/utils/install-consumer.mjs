import { exec } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(exec);

/** @param {string} cwd */
export async function writeConsumerWorkspace(cwd) {
	// Fixtures can be nested in the checkout. Share package links without
	// inheriting this project's engine policy, overrides or workspace members.
	await writeFile(path.join(cwd, 'pnpm-workspace.yaml'), 'enableGlobalVirtualStore: true\n', {
		flag: 'wx'
	});
}

/** @param {string} cwd */
export async function installConsumer(cwd) {
	await writeConsumerWorkspace(cwd);
	try {
		await run('pnpm install --no-frozen-lockfile --ignore-scripts', {
			cwd,
			windowsHide: true,
			maxBuffer: 10 * 1024 * 1024
		});
	} catch (error) {
		if (!(error instanceof Error && 'stdout' in error)) throw error;
		throw new Error(`Consumer install failed in ${cwd}\n${error.stdout}\n${error.message}`, {
			cause: error
		});
	}
}
