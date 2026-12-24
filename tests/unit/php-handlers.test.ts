import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fnPrefixForServerFile, posixify } from '../../adapter/src/utils/paths.ts';
import { normalizePhpHandlerSource } from '../../adapter/src/utils/php-handlers.ts';

function findPhpRouteHandlers(dir: string): string[] {
	const entries = fs.readdirSync(dir, { withFileTypes: true });
	const files: string[] = [];

	for (const entry of entries) {
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...findPhpRouteHandlers(fullPath));
			continue;
		}

		if (/^\+(page\.server|layout\.server|server)\.php$/.test(entry.name)) {
			files.push(fullPath);
		}
	}

	return files;
}

describe('PHP handler normalization', () => {
	it('normalizes canonical page handlers to generated names', () => {
		const src = `<?php
function load($event) { return []; }
function action_default($event) { return ['type' => 'success']; }
`;

		const normalized = normalizePhpHandlerSource(
			src,
			'/form-basic/+page.server.php',
			'sk_form_basic_page_server'
		);

		expect(normalized).toContain('function sk_form_basic_page_server_load(');
		expect(normalized).toContain('function sk_form_basic_page_server_action_default(');
	});

	it('supports legacy prefixed page handlers and rewrites same-file references', () => {
		const src = `<?php
function sk_old_form_page_server_load($event) { return []; }
function sk_old_form_page_server_action_default($event) { return ['type' => 'success']; }
function sk_old_form_page_server_action_echo($event) {
	return sk_old_form_page_server_action_default($event);
}
`;

		const normalized = normalizePhpHandlerSource(
			src,
			'/form-basic/+page.server.php',
			'sk_form_basic_page_server'
		);

		expect(normalized).toContain('function sk_form_basic_page_server_load(');
		expect(normalized).toContain('function sk_form_basic_page_server_action_default(');
		expect(normalized).toContain('return sk_form_basic_page_server_action_default($event);');
	});

	it('rewrites same-file references between canonical action handlers', () => {
		const src = `<?php
function action_default($event) {
	return action_process($event);
}
function action_process($event) {
	return ['type' => 'success'];
}
`;

		const normalized = normalizePhpHandlerSource(
			src,
			'/actions/basic/+page.server.php',
			'sk_actions_basic_page_server'
		);

		expect(normalized).toContain('function sk_actions_basic_page_server_action_default(');
		expect(normalized).toContain('function sk_actions_basic_page_server_action_process(');
		expect(normalized).toContain('return sk_actions_basic_page_server_action_process($event);');
	});

	it('supports legacy prefixed layout handlers', () => {
		const src = `<?php
function sk_old_layout_layout_server_load($event) { return ['section' => 'old']; }
`;

		const normalized = normalizePhpHandlerSource(
			src,
			'/layout/+layout.server.php',
			'sk_layout_layout_server'
		);

		expect(normalized).toContain('function sk_layout_layout_server_load(');
	});

	it('normalizes endpoint methods', () => {
		const src = `<?php
function GET($event) { return ['body' => 'ok']; }
`;

		const normalized = normalizePhpHandlerSource(
			src,
			'/api/ping/+server.php',
			'sk_api_ping_server'
		);

		expect(normalized).toContain('function sk_api_ping_server_GET(');
	});

	it('supports legacy prefixed endpoint methods', () => {
		const src = `<?php
function sk_old_api_server_GET($event) { return ['body' => 'ok']; }
`;

		const normalized = normalizePhpHandlerSource(
			src,
			'/api/ping/+server.php',
			'sk_api_ping_server'
		);

		expect(normalized).toContain('function sk_api_ping_server_GET(');
	});

	it('fails fast for non-standard handler-shaped exports', () => {
		const src = `<?php
function actionDefault($event) { return []; }
`;

		expect(() =>
			normalizePhpHandlerSource(src, '/bad/+page.server.php', 'sk_bad_page_server')
		).toThrow(/Unsupported PHP handler export/);
	});

	it('leaves methods, other names and text alone', () => {
		// Every § marks a name that belongs to the handler and has to change.
		const marked = String.raw`<p>load (this) isn't code</p>
<?php
// load() and action_save() are called by the adapter, don't rename them here
# load()
/* load() */
#[Attribute]
class Repo extends Base {
	public function load(int $id) { return §load([$id]); }
	public static function action_save() { static::load(2); return new class(1) { function load() {} }; }
}
enum Kind: string { case A = 'a'; public static function load() { return self::A; } }
function §load(array $event): array {
	$doc = new DOMDocument();
	$doc->load('load()');
	$doc?->load("load() {$event["it's"]} load()");
	$doc->
		load ('x');
	$load('x'); $$load('x');
	Repo::load(1); Other\load(3); new load(4);
	$sql = <<<SQL
		it's load (this) from {$doc->load()}
		SQL;
	$raw = <<<'RAW'
RAWload (this)
RAW;
	$url = 'https://load(1)'; $escaped = 'don\'t load(2)'; $path = "C:\\"; $shell = ${'`load(3)`'};
	return $event ? [] : \§load ($event) + array_map(fn($x) => §load($x), []);
}
function & §action_save ($event) { return §load(['a' => §action_save(...)]); }
if (Repo::class === Repo::class) { function preload() { return reload(); } }
?>
<p>load (this) isn't code either</p>
<?= §load([]) ?>
`;
		const source = marked.replaceAll('§', '');
		const normalized = normalizePhpHandlerSource(
			source,
			'/form/+page.server.php',
			'sk_form_page_server'
		);
		expect(normalized).toBe(marked.replaceAll('§', 'sk_form_page_server_'));
	});

	it('ignores methods that share a name with an HTTP method', () => {
		const source = `<?php
final class Client {
	public function get($id) { return $this->GET($id); }
	public function GET($id) { return $id; }
	public function DELETE($id) { return null; }
}
function GET($event) { return ['body' => (new Client)->GET(1)]; }
`;
		expect(normalizePhpHandlerSource(source, '/api/+server.php', 'sk_api_server')).toBe(
			source.replace('function GET($event)', 'function sk_api_server_GET($event)')
		);
		expect(() =>
			normalizePhpHandlerSource(
				'<?php class A { function GET() {} } // function GET() {}',
				'/api/+server.php',
				'sk_api_server'
			)
		).toThrow(/No callable PHP handler/);
	});

	it('normalizes every checked-in PHP route handler', () => {
		const routesRoot = path.resolve('src/routes');
		const handlers = findPhpRouteHandlers(routesRoot);

		expect(handlers.length).toBeGreaterThan(0);

		for (const file of handlers) {
			const rel = posixify(path.relative(routesRoot, file));
			const prefix = fnPrefixForServerFile(rel);
			const normalized = normalizePhpHandlerSource(
				fs.readFileSync(file, 'utf8'),
				`/${rel}`,
				prefix
			);

			expect(normalized, rel).toMatch(new RegExp(`function\\s+${prefix}_`));
		}
	});
});
