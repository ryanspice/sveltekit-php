import { assertHostedSmokeEnv } from './utils/config.mjs';
import { config as loadEnv } from 'dotenv';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

loadEnv({ quiet: true });

assertHostedSmokeEnv('Hosted alpha gate');

const args = new Set(process.argv.slice(2));
const skipLocal = args.has('--skip-local');

const steps = [
	{
		name: 'Run local alpha release gate',
		command: 'pnpm',
		args: ['run', 'alpha:gate'],
		local: true
	},
	{
		name: 'Run hosted alpha remote smoke',
		command: 'pnpm',
		args: ['run', 'alpha:remote:smoke']
	},
	{
		name: 'Regenerate alpha report with hosted evidence',
		command: 'pnpm',
		args: ['run', 'alpha:report']
	},
	{
		name: 'Verify alpha report includes hosted evidence',
		command: 'pnpm',
		args: ['run', 'verify:alpha']
	}
].filter((step) => !(skipLocal && step.local));

function runStep(step) {
	return new Promise((resolve, reject) => {
		console.log(`\n==> ${step.name}`);
		console.log(`$ ${step.command} ${step.args.join(' ')}`);

		const child = spawn(step.command, step.args, {
			cwd: repoRoot,
			env: process.env,
			stdio: 'inherit',
			shell: process.platform === 'win32'
		});

		child.on('error', reject);
		child.on('close', (code) => {
			if (code === 0) {
				resolve();
				return;
			}
			reject(new Error(`${step.name} failed with exit code ${code}`));
		});
	});
}

function fail(message) {
	console.error(message);
	process.exit(1);
}

async function main() {
	if (!process.env.ALPHA_SMOKE_BASE_URL) {
		fail('Set ALPHA_SMOKE_BASE_URL before running the hosted alpha gate.');
	}
	if (skipLocal) {
		console.log('Skipping local alpha release gate because --skip-local was provided.');
	}

	const started = Date.now();
	for (const step of steps) {
		await runStep(step);
	}

	const elapsedSeconds = Math.round((Date.now() - started) / 1000);
	console.log(`\nHosted alpha gate passed in ${elapsedSeconds}s.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await main();
}
