import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { compilePhpRouteMatcher } from '../../adapter/src/utils/routing.ts';
import { build } from '../helpers/php-site.ts';
import { port, start } from '../helpers/runtime-security.ts';

describe('the router.php of this repository', () => {
	it('passes requests on to the router of the build in the document root', async () => {
		const page = { '/about': { prerendered: ['/about'] } };
		const { owned, out } = await build({ 'about/+page.svelte': '' }, page);
		const origin = 'http://127.0.0.1:' + (await port());
		const router = path.resolve('router.php');
		await start(owned, 'php', ['-n', '-S', origin.slice(7), '-t', out, router], origin);
		const response = await fetch(origin + '/about');
		expect([response.status, response.headers.has('etag')]).toEqual([200, true]);
		expect((await fetch(origin + '/_protected/x')).status).toBe(403);

		fs.rmSync(path.join(out, 'router.php'));
		const missing = await fetch(origin + '/about');
		expect(missing.status).toBe(500);
		expect(await missing.text()).toContain('Generated build/router.php not found');
	});
});

describe('the patterns of routes', () => {
	it('leave out the names of matchers', () => {
		for (const [id, regex, names] of [
			['/[lang=lang]/[slug]', '~^/([^/]+?)/([^/]+?)/?$~D', ['lang', 'slug']],
			[
				'/[lang=lang]/docs/[...path=localized]',
				'~^/([^/]+?)/docs(?:/([\\s\\S]*))?/?$~D',
				['lang', '...path']
			],
			['/[[lang=lang]]/rss-reader', '~^(?:/([^/]+))?/rss-reader/?$~D', ['lang']]
		] as const) {
			const { phpRegex, names: found } = compilePhpRouteMatcher(id);
			expect([phpRegex, found], id).toEqual([regex, names]);
		}
	});
});

describe('the i18n fixture', () => {
	it('has every kind of localized route', () => {
		const root = path.resolve('tests/fixtures/i18n-php-static/app/src');
		for (const file of [
			'params/lang.ts',
			'routes/[lang=lang]/+page.server.ts',
			'routes/[lang=lang]/[slug]/+page.server.ts',
			'routes/[lang=lang]/rss.xml/+server.ts',
			'routes/[lang=lang]/rss-reader/+page.server.ts',
			'routes/[lang=lang]/action-test/+page.server.ts',
			'routes/[lang=lang]/api/locale/+server.ts'
		]) {
			expect(fs.existsSync(path.join(root, file)), file).toBe(true);
		}
	});
});
