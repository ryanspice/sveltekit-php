import { test as base } from '@playwright/test';
import { serveBuild } from '../../scripts/utils/serve-build.mjs';

type Site = Awaited<ReturnType<typeof serveBuild>>;

/** Tests of the build that the project names. Every worker serves it by itself. */
export const test = base.extend<object, { site: Site }>({
	site: [
		// Playwright reads the names of the fixtures from this parameter.
		// eslint-disable-next-line no-empty-pattern
		async ({}, use, { project }) => {
			const site = await serveBuild(project.metadata.outDir);
			await use(site);
			await site.stop();
		},
		{ scope: 'worker' }
	],
	// Tests write addresses like `./about`, which are then below the base path.
	baseURL: async ({ site }, use) => use(`${site.url}/`)
});

export { expect } from '@playwright/test';
