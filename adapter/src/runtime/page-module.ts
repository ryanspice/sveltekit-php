import { createHash } from 'node:crypto';
import { getBootstrapPhp } from './php-templates.js';

type ModuleInput = {
	dataPhp: string;
	relToRoot: string;
	templateJson: string;
	staticGet: boolean;
};

const MAX_BYTES = 16 * 1024;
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

/** A page and its public data endpoint pin the same private metadata generation. */
export function buildPageModule({ dataPhp, relToRoot, templateJson, staticGet }: ModuleInput) {
	const entry = '<?php\ndeclare(strict_types=1);\n';
	if (!dataPhp.startsWith(entry) || !/^(?:\.\/)?(?:\.\.\/)*$/.test(relToRoot))
		throw new Error('Unexpected generated page entry or relative path');
	const source =
		entry +
		"if (!defined('SK_PAGE_ENTRY')) { http_response_code(404); exit; }\n" +
		dataPhp
			.slice(entry.length)
			.replaceAll("__DIR__ . '/" + relToRoot + '_runtime/', "__DIR__ . '/")
			.replaceAll("__DIR__ . '/" + relToRoot + '_protected/', "__DIR__ . '/../_protected/");
	const filename =
		'page-' + createHash('sha256').update(source).digest('hex').slice(0, 24) + '.php';
	const load =
		"if (!defined('SK_PAGE_ENTRY')) define('SK_PAGE_ENTRY', true);\n" +
		"require_once __DIR__ . '/" +
		relToRoot +
		'_runtime/' +
		filename +
		"';";
	const dataEntry = '<?php\n' + load + '\n';
	const inline = staticGet ? precomputeNodes(templateJson) : null;
	const bootstrap = getBootstrapPhp('', relToRoot, load, inline);
	return { filename, source, dataEntry, bootstrap, precomputed: inline !== null };
}
