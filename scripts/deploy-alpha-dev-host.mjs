#!/usr/bin/env bun
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { assertDeployEnv, assertHostedSmokeEnv, normalizeBase } from './utils/config.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const devBasePath = normalizeBase(process.env.ALPHA_DEV_BASE_PATH || '/dev/sveltekitphp');
const args = new Set(process.argv.slice(2));

const apply = args.has('--apply');
const smoke = args.has('--smoke') || args.has('--hosted-smoke');
const skipBuild = args.has('--skip-build');
const buildOnly = args.has('--build-only');

loadEnv({ quiet: true });

process.env.SK_BASE_PATH = devBasePath;
process.env.DEPLOY_BASE = devBasePath;
process.env.ADAPTER_MODE = process.env.ADAPTER_MODE || 'php-static';
process.env.DEPLOY_LOCAL = process.env.DEPLOY_LOCAL || 'build';
process.env.DEPLOY_PROFILE = process.env.DEPLOY_PROFILE || 'alpha-dev-sveltekitphp';
// The demo has forms, which need the address of the site.
if (URL.canParse(process.env.ALPHA_SMOKE_BASE_URL ?? '')) {
	process.env.SK_ORIGIN ||= new URL(process.env.ALPHA_SMOKE_BASE_URL).origin;
}

function fail(message) {
	console.error(message);
	process.exit(1);
}

function normalizeRemotePath(raw) {
	return String(raw || '')
		.trim()
		.replace(/\\/g, '/')
		.replace(/\/+$/, '');
}

function assertDevRemotePath(remotePath) {
	const normalized = normalizeRemotePath(remotePath);
	const expectedSuffix = devBasePath.replace(/^\//, '');

	if (!normalized) {
		fail('DEPLOY_REMOTE is required and must point at the isolated alpha dev directory.');
	}

	if (normalized !== expectedSuffix && !normalized.endsWith(`/${expectedSuffix}`)) {
		fail(`DEPLOY_REMOTE must end with ${devBasePath} for the alpha dev-host lane.`);
	}

	if (/^(\/?|\.|~|public_html|domains\/[^/]+\/public_html)$/i.test(normalized)) {
		fail(`Refusing broad DEPLOY_REMOTE for alpha dev-host lane: ${normalized}`);
	}
}

function assertSmokeBasePath(raw) {
	const url = new URL(String(raw || ''));
	const normalizedPath = normalizeBase(url.pathname);

	if (normalizedPath !== devBasePath) {
		fail(`ALPHA_SMOKE_BASE_URL must target ${devBasePath} for the alpha dev-host lane.`);
	}
}

function runStep(name, command, stepArgs, env = process.env) {
	return new Promise((resolve, reject) => {
		console.log(`\n==> ${name}`);
		console.log(`$ ${command} ${stepArgs.join(' ')}`);

		const child = spawn(command, stepArgs, {
			cwd: repoRoot,
			env,
			stdio: 'inherit',
			shell: process.platform === 'win32'
		});

		child.on('error', reject);
		child.on('close', (code) => {
			if (code === 0) {
				resolve();
				return;
			}
			reject(new Error(`${name} failed with exit code ${code}`));
		});
	});
}

async function main() {
	if (devBasePath !== '/dev/sveltekitphp') {
		fail('ALPHA_DEV_BASE_PATH is intentionally pinned to /dev/sveltekitphp for this proof lane.');
	}

	if (!skipBuild) {
		await runStep('Build adapter bundle', 'bun', ['run', 'build:adapter']);
		await runStep('Build Apache/PHP output for /dev/sveltekitphp', 'bun', ['run', 'build']);
	}

	if (buildOnly) {
		console.log('\nAlpha dev-host build completed without upload.');
		return;
	}

	assertDeployEnv('Alpha dev-host deploy');
	assertDevRemotePath(process.env.DEPLOY_REMOTE);

	if (!apply) {
		console.log('\nAlpha dev-host deploy precheck passed.');
		console.log(
			'No upload performed. Re-run with --apply to upload to the guarded /dev/sveltekitphp target.'
		);
		return;
	}

	await runStep('Upload build to guarded alpha dev-host directory', 'bun', [
		'tools/deploy-build.ts',
		'--archive',
		'--cleanup-wait',
		'--yes'
	]);

	if (smoke) {
		assertHostedSmokeEnv('Alpha dev-host smoke');
		assertSmokeBasePath(process.env.ALPHA_SMOKE_BASE_URL);
		await runStep('Run hosted alpha smoke against /dev/sveltekitphp', 'bun', [
			'run',
			'alpha:remote:smoke'
		]);
		await runStep('Regenerate alpha report with hosted evidence', 'bun', ['run', 'alpha:report']);
		await runStep('Verify alpha report with hosted evidence', 'bun', ['run', 'verify:alpha']);
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await main();
}
