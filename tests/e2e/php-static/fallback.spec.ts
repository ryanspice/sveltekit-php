import { expect, test } from '../site';

test.describe('the option fallback', () => {
	test('lets the browser render addresses that PHP has no page for', async ({ page }) => {
		const response = await page.goto('./this/does/not/exist');
		expect(response?.status()).toBe(200);
		await expect(page.getByRole('heading', { name: '404' })).toBeVisible();
	});

	test('does not answer for missing files of the build', async ({ request }) => {
		const response = await request.get('./_app/immutable/missing.js');
		expect(response.status()).toBe(404);
	});

	test('leaves addresses outside of the site alone', async ({ request, site }) => {
		test.skip(!site.base, 'The site is all of the host');
		const response = await request.get(`${site.url}s/about`);
		expect(response.status()).toBe(404);
	});
});
