import http from 'node:http';
import { expect, test } from '../site';

test('serves the home page with the data of its PHP files', async ({ request }) => {
	const response = await request.get('./');
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toContain('text/html');
	expect(await response.text()).toContain(
		'Running SvelteKit on PHP runtime with full SSR support.'
	);
});

test('does not show the home page at unknown addresses', async ({ page }) => {
	await page.goto('./any/deep/route');
	await expect(page.getByRole('heading', { name: '404' })).toBeVisible();
});

test('rejects traversal-looking paths without disclosure', async ({ site }) => {
	const probes = [
		'/%2e%2e/router.php',
		'/_app/%2e%2e/router.php',
		'/status/%2e%2e/__data.json',
		'/%252e%252e/router.php'
	];
	for (const probe of probes) {
		const { status, text } = await getRaw(site.origin, site.base + probe);
		expect([400, 403], probe).toContain(status);
		expect(text).not.toContain('<?php');
		expect(text).not.toContain('SvelteKit PHP Adapter');
	}
});

test('answers data requests with JSON', async ({ request }) => {
	const response = await request.get('./preload/__data.json');
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toContain('application/json');
});

test('includes the data of layouts', async ({ request }) => {
	const text = await (await request.get('./__data.json')).text();
	expect(text).toContain('SvelteKit PHP Demo');
	expect(text).toContain('global_layout_loaded');
});

test('follows a redirect that PHP sends', async ({ page }) => {
	await page.goto('./redirect-me');
	await page.waitForURL(/\/ssr-data\/?\?.*redirected_from=/);
});

test('keeps the status code that PHP sets', async ({ request }) => {
	const response = await request.get('./status?code=404');
	expect(response.status()).toBe(404);
});

test('serves static files', async ({ request }) => {
	expect((await request.get('./robots.txt')).status()).toBe(200);
});

/** Request a path exactly as it is, without the corrections that a browser makes. */
function getRaw(origin: string, path: string) {
	const { hostname, port } = new URL(origin);
	return new Promise<{ status: number; text: string }>((resolve, reject) => {
		http
			.get({ hostname, port, path }, (response) => {
				let text = '';
				response.setEncoding('utf8');
				response.on('data', (chunk) => (text += chunk));
				response.on('end', () => resolve({ status: response.statusCode ?? 0, text }));
			})
			.on('error', reject);
	});
}
