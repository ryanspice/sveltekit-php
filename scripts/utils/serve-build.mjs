import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { webServers } from './web-servers.mjs';
import { phpServerFlags } from './php-server.mjs';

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

/** Whether something answers at a port. @param {string} port */
const isOpen = (port) =>
	new Promise((resolve) => {
		const socket = connect(Number(port), '127.0.0.1')
			.on('connect', () => resolve(socket.destroy() && true))
			.on('error', () => resolve(false));
	});

/**
 * Serve a finished build with PHP's own server, in js-ssr mode together with Node.
 *
 * @param {string} outDir
 * @param {{
 *   basePath?: string,
 *   port?: number,
 *   env?: Record<string, string>,
 *   signal?: AbortSignal,
 *   server?: 'php' | keyof typeof webServers
 * }} [options] The base path is only needed for a build with `baseMode: 'auto'`. Other servers than
 *   PHP's own serve a copy of the build, in the folder that the base path names.
 */
export async function serveBuild(
	outDir,
	{ basePath, port, env = {}, server = 'php', signal } = {}
) {
	signal?.throwIfAborted();
	const stamp = await readFile(path.join(outDir, '_runtime', 'build-stamp.json'), 'utf8').catch(
		() => {
			throw new Error(`There is no build in ${outDir}. Run \`pnpm run build:e2e\` first.`);
		}
	);
	/** @type {{ mode: 'php-static' | 'js-ssr', basePath: string }} */
	const { mode, basePath: builtBase } = JSON.parse(stamp);
	const base = (basePath ?? builtBase).replace(/\/$/, '');
	const origin = `http://127.0.0.1:${port ?? (await freePort())}`;
	/** @type {Record<string, string>} */
	const settings = { SK_ORIGIN: origin, ...env };
	/** @type {string | undefined} */
	let copy;
	/** @type {import('node:child_process').ChildProcess[]} */
	const children = [];
	let log = '';
	const errorLog = () => path.join(copy ?? '', 'error.log');
	/** What the servers printed, without the three lines that PHP has for every request. */
	const messages = () =>
		log.replace(/^\[[^\]]+\] [\d.]+:\d+ (?:Accepted|Closing|\[\d+\]:.*)\r?\n/gm, '') +
		(copy && existsSync(errorLog()) ? readFileSync(errorLog(), 'utf8') : '');

	async function stop() {
		await Promise.all(
			children.map((child) => {
				if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
				const gone = new Promise((resolve) => child.once('exit', resolve));
				child.kill();
				return gone;
			})
		);
		if (copy) await rm(copy, { recursive: true, force: true });
	}

	/** @param {string} command @param {string[]} args @param {string} address An URL, or a port. */
	async function start(command, args, address) {
		signal?.throwIfAborted();
		const child = spawn(command, args, {
			env: { ...process.env, ...settings },
			stdio: ['ignore', 'pipe', 'pipe']
		});
		children.push(child);
		child.on('error', (error) => (log += `${error}\n`));
		for (const stream of [child.stdout, child.stderr]) {
			stream.on('data', (data) => (log += data));
		}
		for (
			const end = Date.now() + 30_000;
			Date.now() < end && child.exitCode === null && child.signalCode === null;
		) {
			signal?.throwIfAborted();
			if (address.includes(':')) {
				const timeout = AbortSignal.timeout(2000);
				const answer = await fetch(address, {
					redirect: 'manual',
					signal: signal ? AbortSignal.any([signal, timeout]) : timeout
				}).catch(() => null);
				if (answer) {
					await answer.body?.cancel();
					return;
				}
			} else if (await isOpen(address)) return;
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		throw new Error(`${command} does not answer at ${address}:\n${messages()}`);
	}

	try {
		if (mode === 'js-ssr') {
			settings.PORT = String(await freePort());
			settings.PHP_SIDECAR_URL = `http://127.0.0.1:${settings.PORT}`;
			const program = path.join(`${outDir}-server`, 'handler.mjs');
			await start('node', [program], `${settings.PHP_SIDECAR_URL}/__health`);
		}
		if (server === 'php') {
			// This server cannot tell where the site is.
			settings.SK_BASE_PATH ??= base || '/';
			const router = path.join(outDir, 'router.php');
			await start(
				'php',
				[...phpServerFlags, '-S', origin.slice(7), '-t', outDir, router],
				`${origin}${base}/`
			);
		} else {
			copy = await mkdtemp(path.join(os.tmpdir(), 'sk-host-'));
			const root = path.join(copy, 'public');
			await cp(outDir, path.join(root, base), { recursive: true });
			const phpPort = await freePort();
			settings.PHP_FCGI_CHILDREN = '4';
			await start('php-cgi', ['-b', `127.0.0.1:${phpPort}`], String(phpPort));
			const host = { dir: copy, root, base, port: Number(new URL(origin).port), phpPort };
			const { command, args, config } = webServers[server](host);
			await writeFile(path.join(copy, 'server.conf'), config);
			await start(command, args, `${origin}${base}/`);
		}
	} catch (error) {
		await stop();
		throw error;
	}
	return { mode, origin, base, url: origin + base, stop, messages };
}
