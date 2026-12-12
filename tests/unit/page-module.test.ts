import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stringify } from 'devalue';
import {
	buildPageModule,
	buildPageModules,
	precomputeNodes
} from '../../adapter/src/runtime/page-module';
import {
	getDataPhp,
	getBridgeRuntime,
	getMissingActionPhp
} from '../../adapter/src/runtime/php-templates';
import { fixture } from '../helpers/runtime-security';

const value = {
	lang: 'fr-CA',
	text: 'l\'été </script> <?php $foo ".\\" & \u2028 🎉',
	list: [false, null, 2.5, {}, []]
};
const payload = (data: unknown) =>
	JSON.stringify({ type: 'data', nodes: [null, { type: 'data', data, uses: {} }] });
const templateJson = payload(JSON.parse(stringify(value)));
function input(template: string, staticGet: boolean) {
	const relToRoot = './../../';
	const dataPhp = getDataPhp([], '/base', relToRoot)
		.replaceAll('PLACEHOLDER_ROUTE_REGEX', '~^/notes/?$~')
		.replaceAll('PLACEHOLDER_ROUTE_PARAM_MAP', '[]')
		.replaceAll('PLACEHOLDER_ROUTE_ID', "'/notes'")
		.replaceAll('PLACEHOLDER_TEMPLATE_B64', Buffer.from(template).toString('base64'))
		.replaceAll('PLACEHOLDER_LOAD_FNS', '[]')
		.replaceAll('PLACEHOLDER_APP_ID', '__sveltekit_fixture')
		.replaceAll('PLACEHOLDER_INLINE_MODE', '"nodes"');
	return { dataPhp, staticGet, relToRoot, templateJson: template };
}
function make(template: string, staticGet: boolean) {
	return buildPageModule(input(template, staticGet));
}

describe('content addressed hydration', () => {
	const repeated = (id: string, locale = 'fr') =>
		input(
			JSON.stringify({
				type: 'data',
				nodes: [
					{ type: 'data', data: JSON.parse(stringify({ locale, ui: value.text.repeat(28) })) },
					{ type: 'data', data: JSON.parse(stringify({ id })) }
				]
			}),
			true
		);
	it('shares only profitable static groups and pins both data and inline generations', () => {
		const group = ['🥕', '🥘', '🥝'].map((id) => repeated(id));
		const other = repeated('other', 'en');
		const batch = buildPageModules([...group, other, { ...group[0], staticGet: false }]);
		const first = batch[0].layout!;
		expect(first.filename).toBe(
			'layout-' + createHash('sha256').update(first.source).digest('hex').slice(0, 24) + '.php'
		);
		expect(first.source).not.toContain('�');
		for (const m of batch.slice(0, 3)) {
			expect(m.layout).toEqual(first);
			expect(m.bootstrap).toContain(first.filename);
			expect(m.source).toContain(first.filename);
		}
		expect(batch[3]).toEqual(buildPageModule(other));
		expect(batch[4].layout).toBeUndefined();
		expect(buildPageModules(group.slice(0, 2))).toEqual(group.slice(0, 2).map(buildPageModule));
		expect(buildPageModules([...group].reverse()).reverse()).toEqual(batch.slice(0, 3));
		const off = buildPageModules(group.map((item) => ({ ...item, precompute: false })));
		expect(off[0].source).toContain(off[0].layout!.filename);
		expect(off[0].bootstrap).not.toContain('layout-');
		expect(off[0].precomputed).toBe(false);
		expect(off[0].filename).not.toBe(batch[0].filename);
	});
	it('keeps PHP serialization and script escaping for typed values', () => {
		const json = precomputeNodes(templateJson)!;
		expect(JSON.parse(json)).toEqual([null, { type: 'data', data: value, uses: [] }]);
		expect(json).not.toMatch(/[<>&'\u2028]/);
		expect(precomputeNodes('{"type":"data","nodes":[null,null]}')).toBe('[null,null]');
	});
	it('defers sentinels, cycles, tagged values, expansion and unsupported templates to PHP', () => {
		for (const data of [
			[[0]],
			[[-1]],
			[['Promise', 1], 5],
			[['Set', 1]],
			[[2]],
			[...Array.from({ length: 20 }, (_, i) => [i + 1, i + 1]), 'x'],
			['a'.repeat(17000)],
			[{ a: 1 }, 1e-9]
		]) {
			expect(precomputeNodes(payload(data))).toBeNull();
		}
		for (const text of ['{', 'null', '[]', '{"type":"redirect","nodes":[]}'])
			expect(precomputeNodes(text)).toBeNull();
		expect(make(templateJson, false).precomputed).toBe(false);
	});
	it('pins a private immutable module, supports both cache generations and keeps unsafe methods guarded', () => {
		const owned = fixture(),
			runtime = path.join(owned.root, '_runtime'),
			dir = path.join(owned.root, 'base', 'notes');
		mkdirSync(runtime);
		mkdirSync(dir, { recursive: true });
		for (const [f, code] of Object.entries(getBridgeRuntime()))
			writeFileSync(path.join(runtime, f), code);
		copyFileSync('adapter/src/runtime/php-compat.php', path.join(runtime, 'compat.php'));
		const page = make(templateJson, true),
			previous = make(payload(['old']), true);
		expect(page.filename).toBe(
			'page-' + createHash('sha256').update(page.source).digest('hex').slice(0, 24) + '.php'
		);
		expect(previous.filename).not.toBe(page.filename);
		for (const m of [previous, page]) writeFileSync(path.join(runtime, m.filename), m.source);
		const call = (file: string, method = 'GET', debug = false) => {
			const input =
				"<?php $_SERVER['REQUEST_METHOD']='" +
				method +
				"'; $_SERVER['SCRIPT_FILENAME']=realpath('" +
				file +
				"'); $_SERVER['REQUEST_URI']='/base/notes/'; register_shutdown_function(function(){echo '|'.(http_response_code() ?: 200);});require $_SERVER['SCRIPT_FILENAME'];";
			const result = spawnSync('php', ['-n'], {
				input,
				env: {
					...process.env,
					SK_ORIGIN: 'https://test.invalid',
					SK_DEBUG: debug ? '1' : undefined,
					ADAPTER_DEBUG: undefined
				},
				cwd: dir,
				encoding: 'utf8',
				timeout: 5000
			});
			expect(result.status, result.stderr).toBe(0);
			return result.stdout;
		};
		const document = (m: ReturnType<typeof make>) =>
			writeFileSync(path.join(dir, 'index.php'), m.bootstrap + '<?php echo $dataPayload; ?>');
		writeFileSync(path.join(dir, '__action.php'), getMissingActionPhp('./../../'));
		writeFileSync(path.join(dir, '__data.php'), previous.dataEntry);
		document(page);
		const fast = call('index.php');
		expect(fast).toBe(precomputeNodes(templateJson) + '|200');
		expect(call('index.php', 'GET', true)).toBe(fast);
		expect(call('index.php', 'HEAD')).toBe(fast);
		expect(call('__data.php')).toContain('old');
		expect(call('index.php', 'POST')).toMatch(/\|403$/);
		expect(call('index.php', 'OPTIONS')).toMatch(/\|405$/);
		expect(call('../../_runtime/' + page.filename)).toBe('|404');
		writeFileSync(path.join(dir, '__data.php'), page.dataEntry);
		document(previous);
		expect(call('index.php', 'GET', true)).toContain('old');
		expect(JSON.parse(call('__data.php').split('|')[0]).nodes[1].data).toEqual(
			JSON.parse(stringify(value))
		);
	});
});
