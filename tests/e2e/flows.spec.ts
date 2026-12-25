import { expect, test } from './site';

test('hydrates, navigates, submits actions, and uploads under its base path', async ({
	page,
	site
}) => {
	const { origin, url } = site;
	const errors: string[] = [];
	const failedAssets: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	const isClientAsset = (type: string, url: string) =>
		['script', 'stylesheet', 'image', 'font'].includes(type) && new URL(url).origin === origin;
	page.on('requestfailed', (request) => {
		if (isClientAsset(request.resourceType(), request.url())) {
			failedAssets.push(`${request.failure()?.errorText}: ${request.url()}`);
		}
	});
	page.on('response', (response) => {
		if (
			response.status() >= 400 &&
			isClientAsset(response.request().resourceType(), response.url())
		) {
			failedAssets.push(`HTTP ${response.status()}: ${response.url()}`);
		}
	});
	const home = await page.goto('./');
	expect(home?.status()).toBe(200);
	await expect(
		page.getByRole('heading', { name: 'SvelteKit PHP Adapter', exact: true })
	).toBeVisible();

	await page.getByRole('link', { name: 'Client-Side Rendering (Hydration)' }).click();
	await expect(page).toHaveURL(`${url}/client-side`);
	await expect(page.getByRole('heading', { name: '✔ Hydrated' })).toBeVisible();
	await page.evaluate(() => Object.assign(window, { stayed: true }));
	await page.getByRole('link', { name: 'Back to Home' }).click();
	await page.getByRole('link', { name: 'Form Actions (POST)' }).click();
	await expect(page).toHaveURL(`${url}/form-basic`);
	expect(await page.evaluate(() => Reflect.get(window, 'stayed'))).toBe(true);
	await page.getByRole('textbox').fill('browser-value');
	const successResponse = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('/form-basic')
	);
	await page.getByRole('button', { name: 'Submit' }).click();
	expect((await successResponse).status()).toBe(200);
	await expect(page.locator('pre')).toContainText('browser-value');

	await page.getByRole('textbox').fill('fail');
	const failureResponse = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('/form-basic')
	);
	await page.getByRole('button', { name: 'Submit' }).click();
	expect((await failureResponse).status()).toBe(400);
	await expect(page.locator('pre')).toContainText('invalid');

	await page.getByRole('link', { name: 'Back to Home' }).click();
	await page.getByRole('link', { name: 'Multipart Form Actions', exact: true }).click();
	await expect(page).toHaveURL(`${url}/actions/multipart`);
	expect(await page.evaluate(() => Reflect.get(window, 'stayed'))).toBe(true);
	await page.getByLabel('Title', { exact: true }).fill('Browser proof');
	await page.getByLabel('Description').fill('Synthetic multipart verification');
	await page.locator('input[type="file"]').setInputFiles({
		name: 'proof.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('uploaded')
	});
	await expect(page.locator('.file-info')).toContainText('proof.txt');
	await page.getByRole('checkbox').check();
	const uploadResponse = page.waitForResponse(
		(response) =>
			response.request().method() === 'POST' && response.url().includes('/actions/multipart')
	);
	await page.getByRole('button', { name: 'Upload File' }).click();
	const uploaded = await uploadResponse;
	expect(uploaded.status()).toBe(200);
	expect(await uploaded.text()).toContain('proof.txt');
	await expect(page.locator('.success')).toContainText('proof.txt');
	expect(errors).toEqual([]);
	expect(failedAssets).toEqual([]);
});

test('preserves parameterized links, breadcrumbs, and readiness downloads', async ({
	page,
	site
}) => {
	const { base } = site;
	await page.goto('./optional/test-id');
	await expect(page.getByRole('heading', { name: 'Route with ID: test-id' })).toBeVisible();
	await expect(page.getByRole('link', { name: '/optional/123', exact: true })).toHaveAttribute(
		'href',
		`${base}/optional/123`
	);
	await page.goto('./path-viewer/docs/readme.md');
	await expect(page.getByRole('heading', { name: 'Path: docs/readme.md' })).toBeVisible();
	const breadcrumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
	await expect(breadcrumbs.getByRole('link', { name: 'Root', exact: true })).toHaveAttribute(
		'href',
		`${base}/path-viewer`
	);
	await expect(breadcrumbs.getByRole('link', { name: 'docs', exact: true })).toHaveAttribute(
		'href',
		`${base}/path-viewer/docs`
	);
	await page.goto('./alpha-readiness');
	const report = page.getByRole('link', { name: 'Download report JSON', exact: true });
	await expect(report).toHaveAttribute('href', `${base}/alpha-readiness/report.json`);
	const [download] = await Promise.all([page.waitForEvent('download'), report.click()]);
	expect(download.suggestedFilename()).toBe('sveltekit-php-alpha-readiness-report.json');
	const stream = await download.createReadStream();
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(Buffer.from(chunk));
	const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
	expect(payload).toHaveProperty('target');
	expect(payload.readinessAreas).toEqual(expect.any(Array));
});

test('keeps csr=false documents and private output boundaries', async ({ page, request, site }) => {
	const response = await page.goto('./alpha-readiness/no-hydration');
	expect(response?.status()).toBe(200);
	await expect(page.getByRole('heading', { name: 'No hydration prerender fixture' })).toBeVisible();
	const html = await response!.text();
	expect(html).toContain('csr-disabled-prerender-contract');
	expect(html).not.toMatch(/<script\b|sveltekit:start|data-sveltekit-hydrate/i);
	for (const privatePath of ['/.server/server/index.js', '/_protected/runtime.php']) {
		const denied = await request.get(`${site.url}${privatePath}`);
		expect(denied.status()).toBe(403);
		expect(await denied.text()).not.toContain('<?php');
	}
	const missing = await request.get('./_app/immutable/missing.js', {
		maxRedirects: 0
	});
	expect(missing.status()).toBe(404);
	// PHP's default Content-Type can be text/html even for a plain error body.
	// Verify this is a real miss rather than a successful SPA document fallback.
	expect(await missing.text()).not.toMatch(/<!doctype|<html\b|sveltekit:start|<script\b/i);
});

test('shows the result of a form without JavaScript in js-ssr', async ({
	browser,
	site
}, testInfo) => {
	test.skip(site.mode !== 'js-ssr', 'php-static shows it with the client');
	const device = testInfo.project.use;
	const context = await browser.newContext({
		javaScriptEnabled: false,
		viewport: device.viewport,
		isMobile: device.isMobile,
		hasTouch: device.hasTouch,
		deviceScaleFactor: device.deviceScaleFactor,
		userAgent: device.userAgent
	});
	try {
		const page = await context.newPage();
		await page.goto(`${site.url}/form-basic`);
		await page.getByRole('textbox').fill('native-value');
		await Promise.all([
			page.waitForNavigation(),
			page.getByRole('button', { name: 'Submit' }).click()
		]);
		await expect(page.locator('pre')).toContainText('native-value');
		await page.getByRole('textbox').fill('fail');
		const [failure] = await Promise.all([
			page.waitForNavigation(),
			page.getByRole('button', { name: 'Submit' }).click()
		]);
		expect(failure?.status()).toBe(400);
		await expect(page.locator('pre')).toContainText('invalid');
	} finally {
		await context.close();
	}
});
