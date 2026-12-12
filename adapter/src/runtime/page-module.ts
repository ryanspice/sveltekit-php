import { createHash } from 'node:crypto';
import { getBootstrapPhp } from './php-templates.js';

export type ModuleInput = {
	dataPhp: string;
	relToRoot: string;
	templateJson: string;
	staticGet: boolean;
	precompute?: boolean;
};

const MAX_BYTES = 16 * 1024;
const MIN_LAYOUT = 512;
export function canShareLayout(input: ModuleInput) {
	return (
		input.staticGet &&
		input.templateJson.length >= MIN_LAYOUT &&
		input.templateJson.length <= MAX_BYTES
	);
}
const unsupported = new Error('Use the regular hydration runtime');

function object(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Mirror sk_build_embed_data only for small JSON node lists. Every unsupported
 * shape goes through PHP, including deferred and cyclic devalue tables. Limit
 * expanded output while walking references, before materializing a large tree.
 */
export function precomputeNodes(template: string): string | null {
	if (Buffer.byteLength(template) > MAX_BYTES) return null;
	try {
		const payload: unknown = JSON.parse(template);
		if (!object(payload) || payload.type !== 'data' || !Array.isArray(payload.nodes)) return null;
		let remaining = MAX_BYTES;
		function visit(value: unknown, depth: number, table?: unknown[]): unknown {
			if (depth > 64 || --remaining < 0) throw unsupported;
			function child(item: unknown) {
				if (!table) return visit(item, depth + 1);
				if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item >= table.length)
					throw unsupported;
				return visit(table[item], depth + 1, table);
			}
			if (Array.isArray(value)) return value.map(child);
			if (object(value)) {
				const fields = Object.entries(value);
				// PHP decodes metadata associatively, but preserves typed values in data tables.
				if (!table && !fields.length) return [];
				return Object.fromEntries(
					fields.map(([key, v]) => {
						remaining -= key.length;
						if (/^(?:\d+|__proto__)$/.test(key) || key.includes('\0')) throw unsupported;
						return [key, child(v)];
					})
				);
			}
			if (
				typeof value === 'number' &&
				(!Number.isFinite(value) ||
					Math.abs(value) > Number.MAX_SAFE_INTEGER ||
					(value !== 0 && Math.abs(value) < 0.0001))
			)
				throw unsupported;
			if (typeof value === 'string') remaining -= value.length;
			if (remaining < 0) throw unsupported;
			return value;
		}
		const nodes = payload.nodes.map((node: unknown) => {
			if (node === null) return null;
			if (!object(node) || node.type !== 'data' || !Array.isArray(node.data)) throw unsupported;
			const table = node.data;
			if (Object.keys(node).some((k) => !['type', 'data', 'uses', 'slash'].includes(k)))
				throw unsupported;
			return Object.fromEntries(
				Object.entries(node).map(([key, value]) => [
					key,
					key === 'data' ? (table.length ? visit(table[0], 0, table) : null) : visit(value, 0)
				])
			);
		});
		// Match JSON_HEX_{TAG,AMP,APOS,QUOT} and PHP's line separator escaping.
		const escaped = JSON.stringify(nodes).replace(/\\\\|\\"|[<>&'\u2028\u2029]/g, (s) =>
			s === '\\\\'
				? s
				: '\\u' +
					s
						.charCodeAt(s.length - 1)
						.toString(16)
						.toUpperCase()
						.padStart(4, '0')
		);
		return Buffer.byteLength(escaped) <= MAX_BYTES ? escaped : null;
	} catch (error) {
		if (error === unsupported || error instanceof SyntaxError) return null;
		throw error;
	}
}

type Layout = { filename: string; source: string };

function hash(source: string) {
	return createHash('sha256').update(source).digest('hex').slice(0, 24);
}

/** A page and its public data endpoint pin the same private metadata generation. */
function render(input: ModuleInput, inline: string | null, layout?: Layout, encodedPrefix = '') {
	const { dataPhp, relToRoot, templateJson } = input;
	const entry = '<?php\ndeclare(strict_types=1);\n';
	if (!dataPhp.startsWith(entry) || !/^(?:\.\/)?(?:\.\.\/)*$/.test(relToRoot))
		throw new Error('Unexpected generated page entry or relative path');
	let source =
		entry +
		"if (!defined('SK_PAGE_ENTRY')) { http_response_code(404); exit; }\n" +
		dataPhp
			.slice(entry.length)
			.replaceAll("__DIR__ . '/" + relToRoot + '_runtime/', "__DIR__ . '/")
			.replaceAll("__DIR__ . '/" + relToRoot + '_protected/', "__DIR__ . '/../_protected/");
	if (layout) {
		const encoded = Buffer.from(templateJson).toString('base64');
		const assignment = "$skPageTemplate = '" + encoded + "';";
		if (!source.includes(assignment) || !encoded.startsWith(encodedPrefix))
			throw new Error('Shared layout does not match generated data template');
		source = source.replace(
			assignment,
			() =>
				"$skPageTemplate = (require __DIR__ . '/" +
				layout.filename +
				"')[1] . '" +
				encoded.slice(encodedPrefix.length) +
				"';"
		);
	}
	const filename = 'page-' + hash(source) + '.php';
	const load =
		"if (!defined('SK_PAGE_ENTRY')) define('SK_PAGE_ENTRY', true);\n" +
		"require_once __DIR__ . '/" +
		relToRoot +
		'_runtime/' +
		filename +
		"';";
	const dataEntry = '<?php\n' + load + '\n';
	const bootstrap = getBootstrapPhp('', relToRoot, load, inline, layout?.filename);
	return { filename, source, dataEntry, bootstrap, precomputed: inline !== null, layout };
}

export function buildPageModule(input: ModuleInput) {
	const inline =
		input.staticGet && input.precompute !== false ? precomputeNodes(input.templateJson) : null;
	return render(input, inline);
}

// Use the exact emitted byte representations, including Kit escape choices. No
// decoding or re-serialization on the PHP request path. Never split a surrogate pair.
function commonPrefix(parts: string[]) {
	const first = parts[0];
	let length = first.length;
	for (const part of parts) {
		let i = 0;
		while (i < length && first[i] === part[i]) i++;
		length = i;
	}
	if (length && /[\uD800-\uDBFF]/.test(first[length - 1])) length--;
	return first.slice(0, length);
}

function bytes(page: ReturnType<typeof render>) {
	return (
		Buffer.byteLength(page.bootstrap) +
		Buffer.byteLength(page.source) +
		Buffer.byteLength(page.dataEntry)
	);
}

/** Factor only repeated, bounded, static layouts that yield a measurable net reduction. */
export function buildPageModules(inputs: ModuleInput[]) {
	const groups = new Map<string, number[]>();
	const inline: string[] = [];
	const pages = inputs.map((input, i) => {
		if (!canShareLayout(input)) return buildPageModule(input);
		const payload = precomputeNodes(input.templateJson);
		if (!payload) return render(input, null);
		const page = render(input, input.precompute === false ? null : payload);
		const nodes = JSON.parse(payload);
		if (nodes.length < 2) return page;
		const ancestors = JSON.stringify(nodes.slice(0, -1));
		if (Buffer.byteLength(ancestors) < MIN_LAYOUT) return page;
		const key = (page.precomputed ? 'inline:' : 'data:') + ancestors;
		const group = groups.get(key) ?? [];
		group.push(i);
		groups.set(key, group);
		inline[i] = page.precomputed ? payload : '';
		return page;
	});
	for (const group of groups.values()) {
		if (group.length < 3) continue;
		const encoded = commonPrefix(
			group.map((i) => Buffer.from(inputs[i].templateJson).toString('base64'))
		);
		if (encoded.length < MIN_LAYOUT) continue;
		const prefix = commonPrefix(group.map((i) => inline[i]));
		const literal = prefix.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
		const source =
			"<?php\nif (!defined('SK_PAGE_ENTRY')) { http_response_code(404); exit; }\n" +
			"return ['" +
			literal +
			"','" +
			encoded +
			"'];\n";
		const layout = { source, filename: 'layout-' + hash(source) + '.php' };
		const shared = group.map((i) =>
			render(
				inputs[i],
				pages[i].precomputed ? inline[i].slice(prefix.length) : null,
				layout,
				encoded
			)
		);
		const before = group.reduce((sum, i) => sum + bytes(pages[i]), 0);
		const after = shared.reduce((sum, page) => sum + bytes(page), Buffer.byteLength(source));
		if (before - after >= 1024)
			group.forEach((pageIndex, i) => {
				pages[pageIndex] = shared[i];
			});
	}
	return pages;
}
