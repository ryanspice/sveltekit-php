import { describe, expect, it } from 'vitest';
import { normalizeBuilder } from '../../adapter/src/utils/builder.js';
import { nodeHandler } from '../../adapter/src/build/sidecar.js';
import { REMOTE_FUNCTION_FILE_RE } from '../../adapter/src/utils/guards.js';

describe('Kit builder compatibility', () => {
	it('keeps Kit 3 remote runes modules inside the unsupported-feature guard', () => {
		expect(REMOTE_FUNCTION_FILE_RE.test('query.remote.svelte.ts')).toBe(true);
		expect(REMOTE_FUNCTION_FILE_RE.test('query.remote.js')).toBe(true);
		expect(REMOTE_FUNCTION_FILE_RE.test('ordinary.svelte.ts')).toBe(false);
	});
	it('retains the Kit 2 builder and nested configuration', () => {
		const builder = { config: { kit: { paths: { base: '/sites/cos' } } } };
		expect(normalizeBuilder(builder)).toBe(builder);
	});
	it('normalizes Kit 3 config without mutating its builder or losing method context', () => {
		const config = Object.freeze({
			paths: { base: '/sites/cos' },
			files: { routes: 'src/marketing' }
		});
		const builder = Object.freeze({
			config,
			getBuildDirectory: () => '.svelte-kit',
			generateServerInstance() {
				return this.getBuildDirectory();
			}
		});
		const normalized = normalizeBuilder(builder);
		expect(normalized.config.kit).toBe(config);
		expect(builder.config).toBe(config);
		expect(normalized.generateServerInstance?.('instance.js')).toBe('.svelte-kit');
	});
	it('does not invoke the deprecated Kit 3 config.kit compatibility getter', () => {
		const config = { paths: { base: '/base' }, files: { routes: 'src/marketing' } };
		Object.defineProperty(config, 'kit', {
			get() {
				throw new Error('Deprecated config.kit getter invoked');
			}
		});
		const normalized = normalizeBuilder({ config });
		expect(normalized.config.kit).toBe(config);
		expect(normalized.config.kit.paths.base).toBe('/base');
	});
	it('uses the server that Kit 3 generates, and creates one for Kit 2', async () => {
		const kit3 = await nodeHandler({ base: '/base', origin: 'https://app.example' }, true);
		expect(kit3.split('\n').slice(0, 3)).toEqual([
			"import { server } from './instance.js';",
			'const base = "/base";',
			'const builtOrigin = "https://app.example";'
		]);
		expect(kit3).not.toContain('new Server');
		const kit2 = await nodeHandler({ base: '', origin: '' }, false);
		expect(kit2).toContain('const server = new Server(manifest);');
	});
});
