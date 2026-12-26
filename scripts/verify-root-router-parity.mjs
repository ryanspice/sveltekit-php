// This runs with Node. The HTTP client of Bun 1.2 waits forever for some answers of PHP's own server.
import { access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
	parseParityArgs,
	parityPorts,
	compareResponses,
	normalizeBodyForComparison
} from './utils/root-router-parity.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseParityArgs(process.argv.slice(2));
const buildDir = path.resolve(repoRoot, args.build ?? process.env.VERIFY_BUILD_DIR ?? 'build');
const host = args.host ?? process.env.VERIFY_PHP_HOST ?? '127.0.0.1';
const { generatedPort, rootPort } = parityPorts(
	args.generatedPort ?? process.env.VERIFY_GENERATED_PORT,
	args.rootPort ?? process.env.VERIFY_ROOT_ROUTER_PORT
);
const basePath = normalizeBasePath(args.basePath ?? process.env.VERIFY_BASE_PATH ?? '');

const generatedRouter = path.join(buildDir, 'router.php');
const rootRouter = path.join(repoRoot, 'router.php');
// Both PHP servers must share one canonical origin so state-changing fixtures exercise the same guard.
const parityOrigin = 'https://parity.example';
const servers = [];
let cleaningUp = false;

process.on('exit', cleanupServers);
process.on('SIGINT', () => {
	cleanupServers();
	process.exit(130);
});
process.on('SIGTERM', () => {
	cleanupServers();
	process.exit(143);
});

await requireFile(generatedRouter, 'generated build router');
await requireFile(rootRouter, 'root compatibility router');

try {
	const generated = await startPhpServer('generated', generatedPort, generatedRouter);
	const root = await startPhpServer('root', rootPort, rootRouter);

	const fixtures = createFixtures(basePath);
	const failures = [];

	for (const fixture of fixtures) {
		let generatedResponse;
		let rootResponse;
		let comparison;
		// Some answers have the time in them, and that may move on between the two requests.
		for (let attempt = 0; attempt < 3 && !comparison?.ok; attempt++) {
			[generatedResponse, rootResponse] = await Promise.all([
				request(generated.port, fixture),
				request(root.port, fixture)
			]);
			comparison = compareResponses(generatedResponse, rootResponse);
		}

		if (comparison.ok) {
			console.log(`ok: ${fixture.name} ${fixture.path} status=${generatedResponse.statusCode}`);
		} else {
			failures.push({
				fixture,
				generated: generatedResponse,
				root: rootResponse,
				reason: comparison.reason
			});
			console.log(`fail: ${fixture.name} ${fixture.path} ${comparison.reason}`);
		}
	}

	if (failures.length > 0) {
		console.log('');
		console.log(`Root router parity failed (${failures.length} mismatches)`);
		for (const failure of failures) {
			console.log(`- ${failure.fixture.name}: ${failure.reason}`);
			console.log(
				`  generated: status=${failure.generated.statusCode} type=${failure.generated.contentType || '(none)'} hash=${failure.generated.bodyHash}`
			);
			console.log(
				`  root: status=${failure.root.statusCode} type=${failure.root.contentType || '(none)'} hash=${failure.root.bodyHash}`
			);
		}
		process.exitCode = 1;
	} else {
		console.log('');
		console.log(
			`PASS root-router-parity: ${fixtures.length} representative requests matched generated router behavior.`
		);
	}
} finally {
	cleanupServers();
}

function normalizeBasePath(value) {
	if (!value) return '';
	const trimmed = String(value).trim();
	if (trimmed === '' || trimmed === '/') return '';
	const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
	return normalized.replace(/\/$/, '');
}

async function requireFile(filePath, label) {
	try {
		await access(filePath);
	} catch {
		throw new Error(
			`${label} missing at ${filePath}. Build the adapter output before running parity.`
		);
	}
}

async function startPhpServer(name, port, routerPath) {
	let stderr = '';
	const proc = spawn(
		'php',
		['-d', 'opcache.enable=0', '-S', `${host}:${port}`, '-t', buildDir, routerPath],
		{
			cwd: repoRoot,
			stdio: ['ignore', 'ignore', 'pipe'],
			env: {
				...process.env,
				SK_BASE_PATH: basePath,
				SK_ORIGIN: parityOrigin
			}
		}
	);

	// Register before waiting so a failed second launch also stops the first server.
	servers.push(proc);
	// PHP binds port 0 atomically. Its own startup message proves this process
	// acquired the port, even when an explicit port has another listener on it.
	let timer;
	try {
		const actual = await new Promise((resolve, reject) => {
			timer = setTimeout(() => reject(new Error('startup timed out')), 10_000);
			proc.once('error', reject);
			proc.once('exit', (code) => reject(new Error('exited with code ' + code)));
			proc.stderr.setEncoding('utf8').on('data', (chunk) => {
				stderr = (stderr + chunk).slice(-8192);
				const started = /Development Server \(http:\/\/[^\n]+:(\d+)\) started/.exec(stderr);
				if (started) resolve(Number(started[1]));
			});
		});
		if (!actual || (port && actual !== port)) throw new Error('unexpected listening port');
		return { port: actual };
	} catch (error) {
		throw new Error(
			name +
				' php server did not start on ' +
				host +
				':' +
				port +
				': ' +
				error.message +
				'\n' +
				stderr
		);
	} finally {
		clearTimeout(timer);
	}
}

function createFixtures(base) {
	const withBase = (requestPath) => {
		const normalized = requestPath.startsWith('/') ? requestPath : `/${requestPath}`;
		if (!base) return normalized;
		if (normalized === '/') return `${base}/`;
		return `${base}${normalized}`;
	};

	const fixtures = [
		{ name: 'root', path: withBase('/'), headers: { accept: 'text/html' } },
		{ name: 'head', method: 'HEAD', path: withBase('/status'), headers: { accept: 'text/html' } },
		{ name: 'form-options', method: 'OPTIONS', path: withBase('/form-basic') },
		{ name: 'page', path: withBase('/form-basic'), headers: { accept: 'text/html' } },
		{
			name: 'data',
			path: withBase('/preload/__data.json'),
			headers: { accept: 'application/json' }
		},
		{ name: 'negotiate-html', path: withBase('/negotiate'), headers: { accept: 'text/html' } },
		{
			name: 'negotiate-json',
			path: withBase('/negotiate'),
			headers: { accept: 'application/json' }
		},
		{ name: 'missing-asset', path: withBase('/_app/missing.js'), headers: { accept: '*/*' } },
		{
			name: 'encoded-traversal',
			path: withBase('/%2e%2e/secret.txt'),
			headers: { accept: 'text/plain' }
		},
		{
			name: 'double-encoded-traversal',
			path: withBase('/%252e%252e/secret.txt'),
			headers: { accept: 'text/plain' }
		},
		{
			name: 'encoded-backslash-traversal',
			path: withBase('/safe/%5c..%5csecret.txt'),
			headers: { accept: 'text/plain' }
		},
		{ name: 'protected', path: withBase('/_protected/secret.txt'), headers: { accept: '*/*' } },
		{
			name: 'double-slash-protected',
			path: withBase('//_protected/private.txt'),
			headers: { accept: '*/*' }
		},
		{
			name: 'double-slash-runtime',
			path: withBase('//_runtime/compat.php'),
			headers: { accept: '*/*' }
		},
		{
			name: 'double-slash-delegation',
			path: withBase('//foo/bar'),
			headers: { accept: '*/*' }
		},
		{
			name: 'missing-route',
			path: withBase('/definitely-missing'),
			headers: { accept: 'text/html' }
		},
		{
			name: 'post-cross-origin-action',
			method: 'POST',
			path: withBase('/form-basic'),
			headers: {
				accept: 'text/html',
				origin: 'https://evil.example',
				'content-type': 'application/x-www-form-urlencoded'
			},
			body: 'probe=1'
		},
		{
			name: 'post-null-origin-action',
			method: 'POST',
			path: withBase('/form-basic'),
			headers: {
				accept: 'text/html',
				origin: 'null',
				'content-type': 'application/x-www-form-urlencoded'
			},
			body: 'probe=1'
		},
		{
			name: 'post-missing-origin-action',
			method: 'POST',
			path: withBase('/form-basic'),
			headers: { accept: 'text/html', 'content-type': 'application/x-www-form-urlencoded' },
			body: 'probe=1'
		},
		{
			name: 'put-cross-origin-action',
			method: 'PUT',
			path: withBase('/form-basic'),
			headers: {
				accept: 'text/html',
				origin: 'https://evil.example',
				'content-type': 'application/x-www-form-urlencoded'
			},
			body: 'probe=1'
		},
		{
			name: 'post-same-origin-action',
			method: 'POST',
			path: withBase('/form-basic'),
			headers: {
				accept: 'text/html',
				origin: parityOrigin,
				'content-type': 'application/x-www-form-urlencoded'
			},
			body: 'probe=1'
		},
		{
			name: 'post-double-slash-protected',
			method: 'POST',
			path: withBase('//_protected/private.txt'),
			headers: { accept: '*/*', origin: parityOrigin },
			body: 'probe=1'
		}
	];

	if (base) {
		fixtures.push({
			name: 'base-mismatch',
			path: '/outside-configured-base',
			headers: { accept: 'text/html' }
		});
	}

	return fixtures;
}

function request(port, fixture) {
	const body = fixture.body === undefined ? null : Buffer.from(fixture.body, 'utf8');
	const headers = { ...(fixture.headers ?? {}) };
	if (body) headers['content-length'] = String(body.length);
	return new Promise((resolve, reject) => {
		const req = http.request(
			{
				host,
				port,
				method: fixture.method ?? 'GET',
				path: fixture.path,
				headers,
				timeout: 5000
			},
			(res) => {
				const chunks = [];
				res.on('error', reject);
				res.on('data', (chunk) => chunks.push(chunk));
				res.on('end', () => {
					const body = Buffer.concat(chunks);
					const normalizedBody = normalizeBodyForComparison(body, port, host);
					resolve({
						statusCode: res.statusCode ?? 0,
						contentType: normalizeHeader(res.headers['content-type']),
						location: normalizeHeader(res.headers.location),
						cacheControl: normalizeHeader(res.headers['cache-control']),
						vary: normalizeHeader(res.headers.vary),
						allow: normalizeHeader(res.headers.allow),
						bodyLength: body.length,
						bodyHash: createHash('sha256').update(body).digest('hex'),
						normalizedBodyHash: createHash('sha256').update(normalizedBody).digest('hex'),
						normalizedBody
					});
				});
			}
		);
		req.on('timeout', () => {
			req.destroy(new Error(`request timed out: ${fixture.path}`));
		});
		req.on('error', reject);
		// Send exactly the bytes advertised above. PHP waits for the entire body.
		req.end(body ?? undefined);
	});
}

function normalizeHeader(value) {
	if (Array.isArray(value)) return value.join(', ');
	return value ?? '';
}

function cleanupServers() {
	if (cleaningUp) return;
	cleaningUp = true;
	for (const proc of servers) {
		if (proc.pid && proc.exitCode === null && proc.signalCode === null && !proc.killed) proc.kill();
	}
}
