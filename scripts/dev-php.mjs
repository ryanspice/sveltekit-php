/**
 * Local development: PHP's server with the last good build, Vite's dev server, and a new build
 * whenever a source file changes.
 */
import { spawn } from 'node:child_process';
import { existsSync, statSync, watch } from 'node:fs';
import { resolve } from 'node:path';

const PORT = process.env.PHP_PORT ?? '8080';
const HOST = process.env.PHP_HOST ?? '127.0.0.1';
const ROUTER = resolve(process.env.PHP_ROUTER ?? 'router.php');

if (!existsSync(ROUTER)) {
	throw new Error(`Router script not found: ${ROUTER}. Set PHP_ROUTER to an existing file.`);
}

const WATCHED = [
	'src',
	'adapter/src',
	'static',
	'vite.config.ts',
	'app.config.mjs',
	'scripts/utils/config.mjs'
];

const servers = [];
let building = false;
let pending = false;
let started = 0;

function start(command, args, options = {}) {
	return spawn(command, args, {
		stdio: 'inherit',
		shell: process.platform === 'win32',
		...options
	});
}

function finish(command, args) {
	return new Promise((done, fail) => {
		start(command, args)
			.on('error', fail)
			.on('exit', (code) =>
				code === 0 ? done() : fail(new Error(`${args.join(' ')} exited with code ${code}`))
			);
	});
}

/** Build the adapter too, because it is developed here. Its result is part of the app's build. */
async function build() {
	if (building) {
		pending = true;
		return;
	}
	building = true;
	do {
		pending = false;
		started = Date.now();
		try {
			console.log('[dev-php] building...');
			await finish('bun', ['run', 'build:adapter']);
			await finish('bun', ['run', 'build']);
			console.log('[dev-php] build complete');
		} catch (error) {
			console.error(`[dev-php] build failed, the last good one stays in use: ${error.message}`);
		}
	} while (pending);
	building = false;
}

for (const signal of ['SIGINT', 'SIGTERM']) {
	process.on(signal, () => {
		for (const server of servers) server.kill('SIGTERM');
		process.exit(0);
	});
}

await build();

console.log(`[dev-php] PHP server: http://${HOST}:${PORT}`);
servers.push(
	start('php', ['-S', `${HOST}:${PORT}`, '-t', 'build', ROUTER], {
		// Forms only count if PHP knows the address of the site.
		env: { SK_ORIGIN: `http://${HOST}:${PORT}`, ...process.env, APP_ENV: 'dev' }
	}),
	start('bun', ['run', 'dev:vite'])
);

let timer;
for (const name of WATCHED) {
	try {
		const isFolder = statSync(name).isDirectory();
		watch(resolve(name), { recursive: true }, (event, file) => {
			// Windows also reports files that were only read, and a build reads all of them.
			const path = isFolder ? resolve(name, file ?? '') : resolve(name);
			const changed = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
			if (event === 'change' && changed < started) return;
			clearTimeout(timer);
			timer = setTimeout(build, 120);
		});
	} catch {
		console.warn(`[dev-php] cannot watch ${name}, start again after a change there`);
	}
}
console.log(`[dev-php] watching ${WATCHED.join(', ')}`);
