import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';

/** @returns {Promise<number>} */
const freePort = () =>
	new Promise((resolve, reject) => {
		const server = createServer()
			.on('error', reject)
			.listen(0, '127.0.0.1', () => {
				const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
				server.close(() => resolve(port));
			});
	});

/**
 * Serve a finished build with PHP's own server, in js-ssr mode together with Node.
 *
 * @param {string} outDir
 * @param {{ basePath?: string, port?: number, env?: Record<string, string> }} [options] The base
 *   path is only needed for a build with `baseMode: 'auto'`.
 */
export async function serveBuild(outDir, { basePath, port, env = {} } = {}) {
	const stamp = await readFile(path.join(outDir, '_runtime', 'build-stamp.json'), 'utf8').catch(
		() => {
			throw new Error(`There is no build in ${outDir}. Run \`bun run build:e2e\` first.`);
		}
	);
	/** @type {{ mode: 'php-static' | 'js-ssr', basePath: string }} */
	const { mode, basePath: builtBase } = JSON.parse(stamp);
	const base = (basePath ?? builtBase).replace(/\/$/, '');
	const origin = `http://127.0.0.1:${port ?? (await freePort())}`;
	/** @type {Record<string, string>} */
	const settings = { SK_ORIGIN: origin, SK_BASE_PATH: base || '/', ...env };
	/** @type {import('node:child_process').ChildProcess[]} */
	const children = [];
	let log = '';

	async function stop() {
		await Promise.all(
			children.map((child) => {
				if (child.exitCode !== null || child.signalCode !== null) return;
				const gone = new Promise((resolve) => child.once('exit', resolve));
				child.kill();
				return gone;
			})
		);
	}

	/** @param {string} command @param {string[]} args @param {string} address */
	async function start(command, args, address) {
		const child = spawn(command, args, {
			env: { ...process.env, ...settings },
			stdio: ['ignore', 'pipe', 'pipe']
		});
		children.push(child);
		child.on('error', (error) => (log += `${error}\n`));
		for (const stream of [child.stdout, child.stderr]) {
			stream.on('data', (data) => (log += data));
		}
		for (let attempt = 0; attempt < 100 && child.exitCode === null; attempt++) {
			const answer = await fetch(address, { redirect: 'manual' }).catch(() => null);
			if (answer) return;
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		throw new Error(`${command} does not answer at ${address}:\n${log}`);
	}

	try {
		if (mode === 'js-ssr') {
			settings.PORT = String(await freePort());
			settings.PHP_SIDECAR_URL = `http://127.0.0.1:${settings.PORT}`;
			const program = path.join(`${outDir}-server`, 'handler.mjs');
			await start('node', [program], `${settings.PHP_SIDECAR_URL}/__health`);
		}
		const router = path.join(outDir, 'router.php');
		await start('php', ['-S', origin.slice(7), '-t', outDir, router], `${origin}${base}/`);
	} catch (error) {
		await stop();
		throw error;
	}
	/** What the servers printed, without the three lines that PHP has for every request. */
	const messages = () =>
		log.replace(/^\[[^\]]+\] [\d.]+:\d+ (?:Accepted|Closing|\[\d+\]:.*)\r?\n/gm, '');
	return { mode, origin, base, url: origin + base, stop, messages };
}
