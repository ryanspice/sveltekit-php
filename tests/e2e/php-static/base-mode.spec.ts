import { test, expect } from '@playwright/test';
import { serveBuild } from '../../../scripts/utils/serve-build.mjs';

// SvelteKit built this output for /test-subdirectory, see scripts/build-e2e.mjs. With the option
// `baseMode: 'auto'` it also has to work wherever else SK_BASE_PATH says it is.
for (const base of ['/test-subdirectory', '/moved/further', '/']) {
	test.describe(`baseMode auto at ${base}`, () => {
		test.describe.configure({ mode: 'serial' });
		let server: Awaited<ReturnType<typeof serveBuild>>;
		let site: string;

		test.beforeAll(async () => {
			server = await serveBuild('build-e2e-php-static-base-auto', { basePath: base });
			site = server.url;
		});

		test.afterAll(async () => server?.stop());

		test('starts the client, follows links and loads PHP data below that address', async ({
			page
		}) => {
			const failed: string[] = [];
			const elsewhere: string[] = [];
			page.on('response', (response) => {
				if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
				if (!response.url().startsWith(site)) elsewhere.push(response.url());
			});

			await page.goto(`${site}/parent-child/nested`);
			await expect(page.getByRole('heading', { name: 'Nested Deep Child' })).toBeVisible();
			await expect(page.getByText('Inherited Grandparent & Own Data')).toBeVisible();

			await page.evaluate(() => Object.assign(window, { stayed: true }));
			const data = page.waitForResponse(/__data\.json/);
			await page.getByRole('link', { name: 'Back to Level 1' }).click();
			await expect(page).toHaveURL(`${site}/parent-child`);
			await expect(page.getByText('Merged Successfully')).toBeVisible();
			expect(new URL((await data).url()).pathname).toBe(
				new URL(`${site}/parent-child/__data.json`).pathname
			);
			expect(await page.evaluate(() => Reflect.get(window, 'stayed'))).toBe(true);

			expect(failed).toEqual([]);
			expect(elsewhere).toEqual([]);
		});

		test('answers at the folder of the site itself', async ({ page }) => {
			const response = await page.goto(`${site}/`);
			expect(response?.status()).toBe(200);
			await expect(page.getByRole('link', { name: 'Form Actions (POST)' })).toHaveAttribute(
				'href',
				`${server.base}/form-basic`
			);
		});
	});
}
