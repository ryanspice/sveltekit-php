/** Build the demo app in every way the checks need, or only for `--mode=php-static|js-ssr`. */
import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { getEnvForMode, normalizeAdapterMode } from './utils/config.mjs';
import { builds } from './utils/e2e-builds.mjs';

const { values } = parseArgs({ options: { mode: { type: 'string' } } });
const wanted = values.mode && normalizeAdapterMode(values.mode);

execSync('pnpm run build:adapter', { stdio: 'inherit' });
for (const { out, mode, base, baseMode, precompress = false } of builds) {
	if (wanted && mode !== wanted) continue;
	console.log(`\nBuilding ${out} (${mode} at ${base || '/'}, baseMode ${baseMode})`);
	rmSync(out, { recursive: true, force: true });
	execSync('pnpm run build', {
		stdio: 'inherit',
		env: {
			...getEnvForMode(mode, base),
			ADAPTER_OUT: out,
			ADAPTER_ASSETS: out,
			ADAPTER_BASE_MODE: baseMode,
			ADAPTER_FALLBACK: '200.html',
			PRECOMPRESS: String(precompress),
			SVELTEKIT_OUTDIR: `.svelte-kit-${out.slice('build-e2e-'.length)}`
		}
	});
}
