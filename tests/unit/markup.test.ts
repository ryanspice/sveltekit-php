import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
	anchorRelativeAddresses,
	findUnusedChunks,
	hasScriptHash,
	keepUsedChunks,
	moveToRuntimeBase,
	printPage
} from '../../adapter/src/build/markup.ts';
import { findBoot, toPhp } from '../../adapter/src/utils/html.ts';

const BASE = '<?= SK_BASE_PATH ?>';
const hashOf = (text: string) => 'sha256-' + createHash('sha256').update(text).digest('base64');

describe('the base path in the page that starts the client', () => {
	const shell = (
		base: string
	) => `<link href="${base}/x.css"><script src="//cdn.example/x.js"></script>
<script>{ __sveltekit_1 = { base: "${base}", assets: "https://cdn.example", env: { API: "${base}/api" } };
const element = document.currentScript.parentElement;
import("${base}/_app/immutable/entry/start.js").then((kit) => kit.start(app, element));
navigator.serviceWorker.register("${base}/service-worker.js"); }</script>`;

	it.each(['/built', ''])('is replaced where it stands for "%s"', (base) => {
		const html = shell(base);
		const moved = toPhp(html, moveToRuntimeBase(html, findBoot(html), base, '_app'));
		expect(moved).toContain(`<link href="${BASE}/x.css"><script src="//cdn.example/x.js">`);
		expect(moved).toContain(`base: "${BASE}", assets: "https://cdn.example"`);
		expect(moved).toContain(`import("${BASE}/_app/immutable/entry/start.js")`);
		expect(moved).toContain(`register("${BASE}/service-worker.js")`);
		// A value of the app is not an address of the site.
		expect(moved).toContain(`API: "${base}/api"`);
	});
});

describe('values that SvelteKit rendered to follow the page', () => {
	const chunk = (id: number, value: string) =>
		`<script>__sveltekit_1.resolve(${id}, () => [${value}])</script>\n`;

	it('stay in the page when the part that needs them stays, directly or not', () => {
		const kept = 'data:{later:__sveltekit_1.defer(1)}';
		const html =
			kept + chunk(1, '{inner:__sveltekit_1.defer(2)}') + chunk(2, '"two"') + chunk(3, '"three"');
		const unused = findUnusedChunks(html, [{ start: 0, end: kept.length }]);
		expect(unused.map(({ start, end }) => html.slice(start, end))).toEqual([chunk(3, '"three"')]);
	});

	it('stay in the data in the same way', () => {
		const lines = [
			'{"type":"chunk","id":1,"data":[{"inner":1},["Promise",2],2]}',
			'{"type":"chunk","id":2,"data":["two"]}',
			'{"type":"chunk","id":3,"data":["three"]}'
		];
		const node = { type: 'data', data: [{ later: 1 }, ['Promise', 2], 1] };
		expect(keepUsedChunks([null, node], [...lines, ''])).toBe(`${lines[0]}\n${lines[1]}\n`);
		expect(keepUsedChunks([null, null], lines)).toBe('');
	});
});

describe('the hash of the script in a content security policy', () => {
	const script =
		'__sveltekit_1 = { base: new URL("..", location).pathname }; kit.start(app, element);';
	const html = `<head><meta content="script-src '${hashOf(script)}'"></head><script>${script}</script>`;

	it('is settled by the build when every visitor gets the same script', () => {
		const boot = findBoot(html);
		expect(hasScriptHash(html, boot)).toBe(true);
		const edits = anchorRelativeAddresses(html, boot, 'a/b');
		const { setup, php } = printPage(html, boot, edits);
		const [, printed] = /<script>(.*)<\/script>/.exec(php)!;
		expect(printed).toBe(script.replace(', location)', ', document.baseURI)'));
		expect([setup, php.includes(hashOf(printed))]).toEqual(['', true]);
	});

	it('is computed for each visitor when the script has their data', () => {
		const boot = findBoot(html)!;
		const at = html.indexOf('kit.start');
		const { setup, php } = printPage(html, boot, [{ start: at, end: at, code: '<?= $data ?>' }]);
		expect(setup).toContain('$skScript = ob_get_clean();');
		expect(php).toContain("'<?= sk_script_hash($skScript) ?>'");
	});
});
