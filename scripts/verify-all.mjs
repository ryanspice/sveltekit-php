/**
 * Build the demo app and check the adapter with it. `--mode=php-static` or `--mode=js-ssr` limits
 * the builds, and `--skipBuild`, `--skipUnit` and `--skipE2E` each leave out a step.
 */
import { execSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { normalizeAdapterMode } from './utils/config.mjs';
import { builds } from './utils/e2e-builds.mjs';

const { values } = parseArgs({
	options: {
		mode: { type: 'string', default: 'all' },
		skipBuild: { type: 'boolean' },
		skipUnit: { type: 'boolean' },
		skipE2E: { type: 'boolean' }
	}
});
const modes =
	values.mode === 'all' ? ['php-static', 'js-ssr'] : [normalizeAdapterMode(values.mode)];
const folders = builds.filter(({ mode }) => modes.includes(mode)).map(({ out }) => out);

const commands = [
	values.skipBuild
		? 'bun run verify:artifacts -- --strict'
		: `bun scripts/build-e2e.mjs ${modes.length === 1 ? `--mode=${modes[0]}` : ''}`,
	!values.skipUnit && 'bun run test:unit',
	`bun run test:php ${folders.join(' ')}`,
	`bun run verify:build ${folders.join(' ')}`,
	!values.skipE2E && `bun run test:e2e ${modes.map((mode) => `--project=${mode}*`).join(' ')}`
];

for (const command of commands) {
	if (!command) continue;
	console.log(`\n$ ${command}`);
	try {
		execSync(command, { stdio: 'inherit' });
	} catch {
		console.error(`\nFAIL: ${command}`);
		process.exit(1);
	}
}
console.log('\nAll checks passed.');
