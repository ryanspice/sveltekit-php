import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const steps = [
	{
		name: 'Generate alpha report and community analytics',
		command: 'pnpm',
		args: ['run', 'alpha:report:full']
	},
	{
		name: 'Verify alpha report/native/community gate',
		command: 'pnpm',
		args: ['run', 'verify:alpha']
	},
	{
		name: 'Verify latest SvelteKit audit freshness',
		command: 'pnpm',
		args: ['run', 'verify:latest-sveltekit-audit']
	},
	{
		name: 'Smoke latest same-major Svelte/SvelteKit consumer build',
		command: 'pnpm',
		args: ['run', 'alpha:latest-same-major:smoke']
	},
	{
		name: 'Verify release-prep safety',
		command: 'pnpm',
		args: ['run', 'verify:release-prep']
	},
	{
		name: 'Run Svelte/TypeScript check',
		command: 'pnpm',
		args: ['run', 'check']
	},
	{
		name: 'Verify generated adapter artifacts',
		command: 'pnpm',
		args: ['run', 'verify:artifacts', '--strict']
	},
	{
		name: 'Build the demo and run unit, PHP, HTTP and browser checks',
		command: 'pnpm',
		args: ['run', 'verify:all']
	},
	{
		name: 'Smoke external consumer adapter import',
		command: 'pnpm',
		args: ['run', 'alpha:consumer:smoke']
	},
	{
		name: 'Smoke native host wrapper handoff',
		command: 'pnpm',
		args: ['run', 'alpha:native:smoke']
	}
];

function runStep(step) {
	return new Promise((resolve, reject) => {
		console.log(`\n==> ${step.name}`);
		console.log(`$ ${step.command} ${step.args.join(' ')}`);

		const child = spawn(step.command, step.args, {
			cwd: repoRoot,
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

async function main() {
	const started = Date.now();
	for (const step of steps) {
		await runStep(step);
	}

	const elapsedSeconds = Math.round((Date.now() - started) / 1000);
	console.log(`\nAlpha release gate passed in ${elapsedSeconds}s.`);
	console.log(
		'If this was a clean checkout, the repo is ready for a package-version alpha bump review.'
	);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await main();
}
