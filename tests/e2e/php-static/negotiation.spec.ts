import { expect, test } from '../site';

test.describe('PHP Static Content Negotiation', () => {
	// The route has both a +page.svelte and a +server.php with GET.
	for (const url of ['./negotiate', './negotiate/']) {
		test(`GET ${url} gives browsers the page`, async ({ request }) => {
			const response = await request.get(url, {
				headers: { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }
			});
			expect(response.status()).toBe(200);
			expect(response.headers()['content-type']).toContain('text/html');
			expect(await response.text()).toContain('Negotiated Page');
		});

		test(`GET ${url} gives JSON when asked for it`, async ({ request }) => {
			const response = await request.get(url, { headers: { accept: 'application/json' } });
			expect(response.status()).toBe(200);
			expect(response.headers()['content-type']).toContain('application/json');
			expect(await response.json()).toMatchObject({ message: 'Negotiated API' });
		});

		test(`POST ${url} is for the page, which has no actions`, async ({ request, site }) => {
			const response = await request.post(url, {
				headers: { accept: 'text/html', origin: site.origin }
			});
			expect(response.status()).toBe(405);
			expect(await response.text()).not.toContain('Negotiated Page');
		});
	}
});
