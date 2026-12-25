import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '../site';

test.describe('PHP Static Output Structure', () => {
	test('every page is a folder with an index.php', () => {
		const { outDir } = test.info().project.metadata;
		const files = fs.readdirSync(path.join(outDir, 'client-side'));
		expect(files.sort()).toEqual(['__data.php', 'index.php']);
		expect(fs.existsSync(path.join(outDir, 'client-side.html'))).toBe(false);
	});

	test('a page may be below /api', async ({ page }) => {
		const response = await page.goto('./api/demo');
		expect(response?.status()).toBe(200);
		await expect(page.locator('h1')).toHaveText('API Demo Page');
	});

	test('a page answers with and without a slash, and names its real address', async ({
		page,
		request
	}) => {
		const plain = await request.get('./status', { maxRedirects: 0 });
		expect(plain.status()).toBe(200);
		expect(plain.headers()['link']).toBeUndefined();

		const slash = await request.get('./status/', { maxRedirects: 0 });
		expect(slash.status()).toBe(200);
		expect(slash.headers()['link']).toMatch(/\/status>; rel="canonical"$/);

		await page.goto('./status/');
		await page.evaluate(() => Object.assign(window, { stayed: true }));
		await page.getByRole('link', { name: 'Back to Home' }).click();
		await expect(page.getByRole('heading', { name: 'Test Scenarios' })).toBeVisible();
		expect(await page.evaluate(() => Reflect.get(window, 'stayed'))).toBe(true);
	});
});
