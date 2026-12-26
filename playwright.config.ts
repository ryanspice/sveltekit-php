import { defineConfig, devices } from '@playwright/test';

/** From `pnpm run build:e2e`. Every worker serves the build of its project, see tests/e2e/site.ts. */
const sites = [
	{ name: 'php-static', outDir: 'build-e2e-php-static', ignore: ['js-ssr/*'] },
	{
		name: 'php-static-subdir',
		outDir: 'build-e2e-php-static-fallback',
		// The last one serves a build of its own.
		ignore: ['js-ssr/*', 'base-mode.spec.ts']
	},
	{ name: 'js-ssr', outDir: 'build-e2e-js-ssr-root', ignore: ['php-static/*'] },
	{ name: 'js-ssr-subdir', outDir: 'build-e2e-js-ssr-subdir', ignore: ['php-static/*'] }
];

export default defineConfig({
	testDir: 'tests/e2e',
	outputDir: process.env.PLAYWRIGHT_TEST_OUTPUT_DIR,
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	workers: process.env.CI ? 2 : undefined,
	reporter: [['list'], ['html', { open: 'never' }]],
	use: { trace: 'on-first-retry' },
	projects: sites.flatMap(({ name, outDir, ignore }) => [
		{
			name,
			metadata: { outDir },
			testIgnore: ignore.map((files) => `**/${files}`),
			use: devices['Desktop Chrome']
		},
		{
			name: `${name}-mobile`,
			metadata: { outDir },
			testIgnore: ['**/php-static/*', '**/js-ssr/*'],
			use: devices['Pixel 7']
		}
	])
});
