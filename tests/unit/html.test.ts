import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { findAttributes, findBoot, findElements, toPhp } from '../../adapter/src/utils/html.ts';

const start = (data = '[null, {type:"data", data:{message:"KIT"}}]') =>
	`kit.start(app, element, {node_ids:[0, 2], data:${data}, form:null, error:null});`;
const boot = (data?: string) =>
	`<script nonce="test">__sveltekit_test = {}; ${start(data)}</script>`;

/** The page with every part of SvelteKit's data replaced. Null when there is no such script. */
function fill(html: string) {
	const page = findBoot(html)?.page;
	return page
		? toPhp(
				html,
				page.data.map((range) => ({ ...range, code: 'PHP' }))
			)
		: null;
}

describe('the script that starts SvelteKit', () => {
	it('is found next to samples of code that look like it', () => {
		const sample =
			'<pre>const data = ["EXAMPLE"]; kit.start(1, 2, {node_ids:[7,8], data:[]})</pre>';
		expect(fill(sample + boot())).toBe(sample + boot('[PHP, PHP]'));
		expect(findBoot(sample + boot())?.page?.nodeIds).toEqual([0, 2]);
		expect(findBoot('<script>kit.start(app, element);</script>')).toMatchObject({ page: null });
	});

	it.each([
		'<pre>const data = [1, 2];</pre>',
		'<script>const data = [1, 2];</script>',
		'<script>server.start(1, 2);</script>',
		'<script type="application/json">{"data":[],"node_ids":[0,2]}</script>',
		`<!-- ${boot()} -->`,
		`<textarea>${boot()}</textarea>`,
		`<template>${boot()}</template>`,
		`<noscript>${boot()}</noscript>`,
		`<script>const sample = '${start('[]')}';</script>`,
		`<script>/* ${start('[]')} */</script>`,
		`<script>// ${start('[]')}\n</script>`,
		`<script src="app.js">${start('[]')}</script>`,
		`<script type="text/plain">${start('[]')}</script>`,
		'<script>const sample = /kit.start(app, element, {node_ids:[0,2], data:[]})/;</script>',
		`<script>const sample = \`${start('[]')}\`;</script>`,
		// Broken, or not what SvelteKit writes.
		boot('[null'),
		boot('load()'),
		boot().replace('data:', 'metadata:'),
		boot().replace('node_ids:', 'ids:')
	])('is not found in %s', (html) => {
		expect(findBoot(html)).toBeNull();
	});

	it('is not guessed when there are two', () => {
		expect(findBoot(boot() + boot())).toBeNull();
	});

	it.each([
		'kit.start(app, element, ',
		'app.start(element, ',
		'__sveltekit_test.app.start(element, '
	])('can have the form %s', (call) => {
		const html = (data: string) =>
			`<script>${call}{node_ids:[0,2], data:${data}, form:null, error:null});</script>`;
		const nested = '[null,{data:{nested:["\\" ]", {value:[1, 2], data:[3]}]}}]';
		expect(fill(html(nested))).toBe(html('[PHP,PHP]'));
	});

	it.each(['const', 'let', 'var'])('can declare its data with %s', (kind) => {
		const html = (data: string) =>
			`<script>${kind} data = ${data}; kit.start(app, element, {node_ids:[0,2], data, form, error:null});</script>`;
		expect(fill(html('[null, 1]'))).toBe(html('[PHP, PHP]'));
		expect(fill(html('[null, 1]').replace('data, form', 'data:data, form'))).toContain(
			'[PHP, PHP]'
		);
	});

	it('can come after the whole client, inlined into the same script', () => {
		const client =
			'const sample = `outer ${(() => { return `inner ${"kit.start(app, element, {node_ids:[0,2], data:[]})"}`; })()}`; const half = a / b; if (/[/"]/.test(x)) kit.start(1);';
		expect(fill(`<script>${client}${start()}</script>`)).toBe(
			`<script>${client}${start('[PHP, PHP]')}</script>`
		);
	});

	it('has its parts at the right places', () => {
		const html =
			'é<script>__sveltekit_x = { base: "/b", assets: "/a" }; import("/b/_app/start.js"); new URL(".", location); kit.start(app, element, { node_ids: [0, 1 + 1, "3", 4], data: [{ a: "in the data" }], form: { b: "/b" }, error: null })</script>';
		const { strings, locations, page, script } = findBoot(html)!;
		const text = ({ start, end }: { start: number; end: number }) => html.slice(start, end);
		expect(strings.map(({ value, after }) => [after, value])).toEqual([
			['base:', '/b'],
			['assets:', '/a'],
			['import(', '/b/_app/start.js'],
			['URL(', '.'],
			['1,', '3']
		]);
		expect(strings.map(text)).toEqual(strings.map(({ value }) => value));
		expect(locations.map(text)).toEqual(['location']);
		expect(text(page!.form!)).toBe('{ b: "/b" }');
		expect(text(page!.error!)).toBe('null');
		expect(text(script)).toMatch(/^__sveltekit_x[\s\S]*\}\)$/);
		// Numbers that are not plain numbers say nothing about the page.
		expect(page!.nodeIds).toEqual([0, NaN, NaN, 4]);
	});
});

describe('elements and attributes', () => {
	it('are read as a browser does', () => {
		const html = `<!-- <a href="1"> --><A
	HREF='2' data-x=3 title="a > b" hidden></A><img src=/4.png><title><b></title><style>a > b {}</style><p>1 < 2</p><br/>`;
		const found = [...findElements(html)].map((element) => [
			element.name,
			Object.fromEntries([...findAttributes(html, element)].map(({ name, value }) => [name, value]))
		]);
		expect(found).toEqual([
			['a', { href: '2', 'data-x': '3', title: 'a > b', hidden: '' }],
			['img', { src: '/4.png' }],
			['title', {}],
			['style', {}],
			['p', {}],
			['br', {}]
		]);
	});
});

describe('HTML as a PHP file', () => {
	const run = (php: string) => execFileSync('php', ['-n'], { input: php, encoding: 'utf8' });

	it.each([
		'<p><?xml version="1.0"?><? echo 1 ?><?= 1 ?><?php echo 1; ?></p>',
		'<?\n\n?>\n<?php\r\n<?',
		'\n\n<!doctype html>\n',
		'?>\n<?php'
	])('prints exactly %j', (html) => {
		expect(run(toPhp(html))).toBe(html);
	});

	it('keeps the line breaks around code that is put into it', () => {
		const php = toPhp('a\nb\r\n\nc', [
			{ start: 1, end: 1, code: '<?= 1 ?>' },
			{ start: 3, end: 3, code: '<?php echo 2 ?>' },
			{ start: 7, end: 7, code: '<?= 3 ?>' }
		]);
		expect(run(php)).toBe('a1\nb2\r\n\nc3');
	});
});
