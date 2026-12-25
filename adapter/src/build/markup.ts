import { createHash } from 'node:crypto';
import {
	findAttributes,
	findElements,
	findScripts,
	joinPhp,
	toPhp,
	type Boot,
	type Edit,
	type Range
} from '../utils/html.js';
import { phpValue } from '../utils/paths.js';

const BASE_PATH = '<?= SK_BASE_PATH ?>';
const LINKS = ['href', 'src', 'action', 'formaction', 'poster', 'xlink:href'];

/** Give a page that was built for one base path the one it is found at. */
export function moveToRuntimeBase(html: string, boot: Boot | null, base: string, appDir: string) {
	const edits: Edit[] = [];
	const isInside = (address: string) =>
		(base !== '' && address === base) ||
		(address.startsWith(base + '/') && !address.startsWith(base + '//'));
	const move = (address: string, start: number) => {
		if (isInside(address)) edits.push({ start, end: start + base.length, code: BASE_PATH });
	};
	const moveIn = (text: string, offset: number, addresses: RegExp) => {
		for (const match of text.matchAll(addresses)) move(match[1], offset + match.indices![1]![0]);
	};
	const stylesheet = /url\(\s*["']?([^)"'\s]+)/dg;

	for (const element of findElements(html)) {
		for (const { name, value, start } of findAttributes(html, element)) {
			if (LINKS.includes(name)) move(value, start);
			else if (/srcset$/.test(name)) moveIn(value, start, /(?:^|,)\s*([^\s,]\S*)/dg);
			else if (name === 'style') moveIn(value, start, stylesheet);
		}
		if (element.name === 'style') {
			const { start, end } = element.content!;
			moveIn(html.slice(start, end), start, stylesheet);
		}
	}
	for (const { value, start, after } of boot?.strings ?? []) {
		// The script also holds values of the app, such as its public environment.
		if (after === 'base:' || after === 'assets:') {
			if (value === base) edits.push({ start, end: start + base.length, code: BASE_PATH });
		} else if (value.startsWith(`${base}/${appDir}/`) || value === `${base}/service-worker.js`) {
			move(value, start);
		}
	}
	return edits;
}

/**
 * Relative addresses of a page only fit the address it was rendered for. With a slash at its end
 * they need a `<base>` that names the original.
 */
export function anchorRelativeAddresses(html: string, boot: Boot | null, folder: string): Edit[] {
	let head: number | null = null;
	for (const element of findElements(html)) {
		if (element.name === 'base') return [];
		if (element.name === 'head') head ??= element.end;
	}
	if (head === null) return [];
	const name = encodeURIComponent(folder.split('/').at(-1)!);
	return [
		{ start: head, end: head, code: `<?= sk_base_element(${phpValue(name)}) ?>` },
		...(boot?.locations ?? []).map((range) => ({ ...range, code: 'document.baseURI' }))
	];
}

const deferredIn = (source: string) =>
	[...source.matchAll(/\.defer\((\d+)\)/g)].map(([, id]) => id);

/** Everything reachable from `ids`, where `below` has what each one leads to. */
function reach(ids: string[], below: Map<string, string[]>) {
	const reached = new Set(ids);
	for (const id of reached) for (const next of below.get(id) ?? []) reached.add(next);
	return reached;
}

/** Scripts with values SvelteKit had deferred, for nodes whose data now comes from PHP. */
export function findUnusedChunks(html: string, kept: Range[]): Edit[] {
	const chunks = [...findScripts(html)].flatMap(({ start, end, content }) => {
		const source = html.slice(content.start, content.end);
		const id = /^\s*__sveltekit_\w+\.resolve\((?:\{\s*id:\s*)?(\d+)/.exec(source)?.[1];
		return id ? [{ id, start, end: html[end] === '\n' ? end + 1 : end, source }] : [];
	});
	const used = reach(
		kept.flatMap(({ start, end }) => deferredIn(html.slice(start, end))),
		new Map(chunks.map(({ id, source }) => [id, deferredIn(source)]))
	);
	return chunks
		.filter(({ id }) => !used.has(id))
		.map(({ start, end }) => ({ start, end, code: '' }));
}

/** The same for the lines after the first one of a `__data.json`. Returns the ones that stay. */
export function keepUsedChunks(nodes: unknown[], lines: string[]): string {
	// Values are in a flat list. A deferred one is `["Promise", position of its ID]`.
	const deferred = (list: unknown) =>
		(Array.isArray(list) ? list : []).flatMap((value) =>
			Array.isArray(value) && value[0] === 'Promise' ? [String((list as unknown[])[value[1]])] : []
		);
	const chunks = lines
		.filter((line) => line.trim())
		.map((line) => ({
			line,
			chunk: JSON.parse(line) as { id: number; data?: unknown; error?: unknown }
		}));
	const used = reach(
		nodes.flatMap((node) => deferred((node as { data?: unknown } | null)?.data)),
		new Map(chunks.map(({ chunk }) => [String(chunk.id), deferred(chunk.data ?? chunk.error)]))
	);
	return chunks
		.filter(({ chunk }) => used.has(String(chunk.id)))
		.map(({ line }) => line + '\n')
		.join('');
}

const hashOf = (script: string) => 'sha256-' + createHash('sha256').update(script).digest('base64');

/** Whether the page's content security policy only allows its script by a hash. */
export const hasScriptHash = (html: string, boot: Boot | null) =>
	boot !== null && html.includes(hashOf(html.slice(boot.script.start, boot.script.end)));

/**
 * Apply the edits. `setup` is code that has to run before the first output. It is not empty when
 * the page's script changes with every request, and with it the hash that comes before it.
 */
export function printPage(html: string, boot: Boot | null, edits: Edit[]) {
	const isInScript = ({ start, end }: Edit) =>
		start >= boot!.script.start && end <= boot!.script.end;
	if (!hasScriptHash(html, boot) || !edits.some(isInScript))
		return { setup: '', php: toPhp(html, edits) };

	const { start, end } = boot!.script;
	const script = toPhp(
		html.slice(start, end),
		edits
			.filter(isInScript)
			.map((edit) => ({ ...edit, start: edit.start - start, end: edit.end - start }))
	);
	const isFixed = !script.includes('<?');
	const hash = hashOf(html.slice(start, end));
	const others = edits.filter((edit) => !isInScript(edit));
	for (let at = -1; (at = html.indexOf(hash, at + 1)) >= 0; ) {
		const code = isFixed ? hashOf(script) : '<?= sk_script_hash($skScript) ?>';
		others.push({ start: at, end: at + hash.length, code });
	}
	others.push({ start, end, code: isFixed ? script : '<?= $skScript ?>' });
	return {
		setup: isFixed
			? ''
			: `${joinPhp('ob_start();', script).slice(6)}<?php\n$skScript = ob_get_clean();`,
		php: toPhp(html, others)
	};
}
