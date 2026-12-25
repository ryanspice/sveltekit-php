import { expect, test } from '../site';

test.describe('js-ssr E2E', () => {
	test('renders the home page', async ({ page }) => {
		await page.goto('./');
		await expect(page.locator('body')).toContainText('SvelteKit PHP Adapter');
	});

	test('renders a page below it on the server', async ({ request }) => {
		const response = await request.get('./ssr/basic');
		expect(await response.text()).toContain('Server-Side Rendering Basic Demo');
	});

	test('hydrates a page with its data', async ({ page }) => {
		await page.goto('./ssr-data');
		await expect(page.locator('strong').filter({ hasText: 'hello-from-server' })).toBeVisible();
		await expect(page.getByText('Waiting for PHP...')).not.toBeVisible();
	});

	test('streams what comes later', async ({ page }) => {
		await page.goto('./ssr/stream');
		await expect(page.locator('body')).toContainText('Stream Messages');
		await expect(page.locator('ul li')).toHaveCount(4, { timeout: 15000 });
	});

	test('answers data requests with JSON', async ({ request }) => {
		const response = await request.get('./ssr/basic/__data.json');
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toContain('application/json');
		expect(await response.json()).toMatchObject({ type: 'data', nodes: expect.any(Array) });
	});

	test('runs form actions', async ({ page }) => {
		await page.goto('./form-basic');
		await page.fill('input[name="val"]', 'Playwright');
		await page.click('button');
		await expect(page.locator('pre')).toContainText('Playwright');
	});
});
