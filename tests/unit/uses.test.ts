import { describe, expect, it } from 'vitest';
import { findUses } from '../../adapter/src/build/uses.ts';
import { build, openPage, serve } from '../helpers/php-site.ts';

const EVERYTHING = { url: 1, parent: 1 };
const usesOf = (body: string, parameters = 'array $event', rest = '') =>
	findUses(`<?php\nfunction load(${parameters}) { ${body} }\n${rest}`, 'load');

describe('what a PHP load reads, for the client to know when its data is outdated', () => {
	it.each([
		["return $event['params'];", { params: 1 }],
		['return $event["params"]["id"];', { params: 1 }],
		["return $event[ 'query' ];", { url: 1 }],
		["return $event['url']->pathname;", { url: 1 }],
		["return $event['server'];", { url: 1 }],
		["return $event['route']->id . $event['routeid'];", { route: 1 }],
		["return $event['parentdata'] + ($event['parent'])();", { parent: 1 }],
		["return [$event['cookies'], $event['locals'], ($event['fetch'])('/x')];", {}],
		['return $event->params;', { params: 1 }],
		// The request has the address, but its headers do not depend on it.
		["return $event['request']->headers;", {}],
		["return $event['request']->header('accept');", {}],
		["return $event['request']->url;", { url: 1 }],
		["$request = $event['request']; return $request;", { url: 1 }],
		// Comments are no code.
		["// $event['url']\nreturn [];", {}],
		['/* $_GET */ return [];', {}]
	])('finds it in %s', (body, uses) => {
		expect(usesOf(body)).toEqual(uses);
	});

	it.each([
		// The event goes somewhere else, or its key is not plain to see.
		'return helper($event);',
		'return $event[$key];',
		"return $event['unknown'];",
		'foreach ($event as $part) {}',
		'return "$event[url]";',
		// The address is there without the event.
		"return $_GET['id'];",
		"return $_SERVER['REQUEST_URI'];",
		"return $GLOBALS['_GET'];",
		"return filter_input(INPUT_GET, 'id');",
		'return getenv("QUERY_STRING");',
		'return sk_request_url();',
		// This runs code from elsewhere.
		"return require __DIR__ . '/other.php';",
		'return eval($code);',
		'return $$name;',
		'return func_get_args();'
	])('expects the most of %s', (body) => {
		expect(usesOf(body)).toEqual(EVERYTHING);
	});

	it('is nothing for a load that does not take the event', () => {
		expect(usesOf("return ['a' => 1];", '')).toEqual({});
		expect(usesOf("return ['a' => 1];", 'array $data')).toEqual({});
		expect(usesOf("return $data['url'];", 'array $data')).toEqual({ url: 1 });
	});

	it('is unknown when the load is not a function that the file declares', () => {
		expect(findUses('<?php $load = fn() => [];', 'load')).toEqual(EVERYTHING);
	});

	it('includes what functions of other route files may read', async () => {
		const { ask, origin } = await serve(
			{
				'+layout.server.php':
					"<?php\nfunction load() { return ['a' => 1]; }\nfunction who() { return $_GET['who'] ?? ''; }",
				'+page.svelte': '',
				'+page.server.php': "<?php\nfunction load() { return ['who' => who()]; }"
			},
			{ '/': { prerendered: ['/'] } }
		);
		const { options } = await openPage((await ask('/?who=me')).text, origin);
		expect(options!.data.map((node) => node!.uses)).toEqual([EVERYTHING, EVERYTHING]);
		expect(options!.data[1]!.data).toEqual({ who: 'me' });
	});
});

describe('PHP layouts above a page', () => {
	const load = (body: string) => `<?php\nfunction load() { ${body} }`;

	it('do not run for a page or a layout that leaves them out', async () => {
		const { ask, data } = await serve(
			{
				'+layout.server.php': load("sk_error(401, 'Sign in');"),
				'closed/+page.svelte': '',
				'open/+page.svelte': '',
				'open/+page@.server.php': load("return ['open' => 'page'];"),
				'public/+layout@.server.php': load("return ['open' => 'layout'];"),
				'public/+layout.svelte': '',
				'public/area/+page.svelte': '',
				'public/area/+page.server.php': load("return ['area' => 1];")
			},
			{
				'/closed': { prerendered: ['/closed'] },
				'/open': { prerendered: ['/open'] },
				'/public/area': { prerendered: ['/public/area'], nodes: [null, null, null] }
			}
		);
		expect((await ask('/closed')).status).toBe(401);
		expect(await data('/open')).toEqual([null, { open: 'page' }]);
		expect(await data('/public/area')).toEqual([null, { open: 'layout' }, { area: 1 }]);
	});

	it('cannot be there twice', async () => {
		const files = {
			'+page.svelte': '',
			'+page.server.php': load('return [];'),
			'+page@.server.php': load('return [];')
		};
		const pages = { '/': { prerendered: ['/'] } };
		await expect(build(files, pages)).rejects.toThrow('Multiple PHP modules for :page');
		const { warnings } = await build(files, pages, { strict: false });
		expect(warnings.join()).toContain('Conflicting server modules');
	});
});
