export interface Range {
	start: number;
	end: number;
}

export interface Element extends Range {
	/** In lower case. `end` is the end of the start tag. */
	name: string;
	/** What is inside a script, a style or another element that holds text only. */
	content?: Range;
	/** The end of such an element. */
	close?: number;
	/** Inside a template or a noscript, whose scripts never run. */
	inert: boolean;
}

const TEXT_ELEMENTS = [
	'script',
	'style',
	'textarea',
	'title',
	'xmp',
	'iframe',
	'noembed',
	'noframes'
];

/** The elements of a page, but not what looks like one in a comment, a script or other text. */
export function* findElements(html: string): Generator<Element> {
	const tags = /<!--[\s\S]*?(?:-->|$)|<\/?([a-z][\w:-]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
	let inert = 0;
	for (let tag; (tag = tags.exec(html)); ) {
		if (!tag[1]) continue;
		const name = tag[1].toLowerCase();
		const closing = tag[0].startsWith('</');
		if (name === 'template' || name === 'noscript') inert = Math.max(0, inert + (closing ? -1 : 1));
		if (closing) continue;
		const element: Element = { name, start: tag.index, end: tags.lastIndex, inert: inert > 0 };
		if (TEXT_ELEMENTS.includes(name)) {
			const endTag = new RegExp(`</${name}\\s*>`, 'gi');
			endTag.lastIndex = tags.lastIndex;
			const end = endTag.exec(html);
			if (!end) return;
			element.content = { start: tags.lastIndex, end: end.index };
			element.close = tags.lastIndex = endTag.lastIndex;
		}
		yield element;
		if (name === 'plaintext') return;
	}
}

/** The attributes of a start tag, with the position of their values. */
export function* findAttributes(html: string, { start, end, name }: Element) {
	const attributes = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/dg;
	attributes.lastIndex = start + 1 + name.length;
	for (let match; (match = attributes.exec(html)) && match.index < end - 1; ) {
		const [from, to] = match.indices?.slice(2).find(Boolean) ?? [match.index, match.index];
		yield { name: match[1].toLowerCase(), value: html.slice(from, to), start: from, end: to };
	}
}

/** Scripts in the page itself that a browser runs. */
export function* findScripts(html: string) {
	for (const element of findElements(html)) {
		if (element.name !== 'script' || element.inert) continue;
		const attributes = new Map<string, string>();
		for (const { name, value } of findAttributes(html, element)) {
			if (!attributes.has(name)) attributes.set(name, value);
		}
		const type = (attributes.get('type') ?? '').trim().toLowerCase();
		if (attributes.has('src')) continue;
		if (!['', 'module', 'text/javascript', 'application/javascript'].includes(type)) continue;
		yield { start: element.start, end: element.close!, content: element.content! };
	}
}

type Token = { text: string; start: number; end: number };

/** A bounded lexical scan, not evaluation: quoted text/comments cannot supply signatures. */
function quotedEnd(source: string, start: number): number {
	const quote = source[start];
	for (let i = start + 1; i < source.length; ) {
		if (source[i] === '\\') i += 2;
		else if (source[i] === quote) return i + 1;
		else if (quote === '`' && source.startsWith('${', i)) {
			const expression = scanTokens(source, i + 2, true);
			if (expression.end < 0) return -1;
			i = expression.end;
		} else i++;
	}
	return -1;
}

function scanTokens(
	source: string,
	start = 0,
	stopAtBrace = false
): { tokens: Token[]; end: number } {
	const result: Token[] = [];
	let braceDepth = 0;
	for (let i = start; i < source.length; ) {
		const start = i;
		const c = source[i];
		if (/\s/.test(c)) {
			i++;
			continue;
		}
		if (source.startsWith('//', i)) {
			const end = source.indexOf('\n', i + 2);
			i = end < 0 ? source.length : end;
			continue;
		}
		if (source.startsWith('/*', i)) {
			const end = source.indexOf('*/', i + 2);
			if (end < 0) return { tokens: [], end: -1 };
			i = end + 2;
			continue;
		}
		if (c === '"' || c === "'" || c === '`') {
			i = quotedEnd(source, i);
			if (i < 0) return { tokens: [], end: -1 };
			result.push({ text: '<quoted>', start, end: i });
			continue;
		}
		// Ignore regexp bodies in expression positions (including bundled inline clients).
		const previous = result.at(-1)?.text;
		if (
			c === '/' &&
			(!previous ||
				/^[([{,:;=!?&|+*%~<>-]$/.test(previous) ||
				['return', 'throw', 'case'].includes(previous))
		) {
			let inClass = false;
			for (i++; i < source.length; i++) {
				if (source[i] === '\\') i++;
				else if (source[i] === '[') inClass = true;
				else if (source[i] === ']') inClass = false;
				else if (source[i] === '/' && !inClass) break;
				else if (source[i] === '\n') return { tokens: [], end: -1 };
			}
			if (i >= source.length) return { tokens: [], end: -1 };
			i++;
			while (/[a-z]/i.test(source[i] ?? '') && i < source.length) i++;
			result.push({ text: '<regexp>', start, end: i });
			continue;
		}
		if (/[\w$]/.test(c)) {
			while (i < source.length && /[\w$]/.test(source[i])) i++;
		} else i++;
		if (c === '{') braceDepth++;
		if (c === '}') {
			if (stopAtBrace && braceDepth === 0) return { tokens: result, end: i };
			braceDepth--;
		}
		result.push({ text: source.slice(start, i), start, end: i });
	}
	return { tokens: result, end: stopAtBrace ? -1 : source.length };
}

function closeGroup(ts: Token[], start: number): number {
	const pairs = new Map([
		['[', ']'],
		['{', '}'],
		['(', ')']
	]);
	if (!pairs.has(ts[start]?.text)) return -1;
	const stack: string[] = [];
	for (let i = start; i < ts.length; i++) {
		const text = ts[i].text;
		if (pairs.has(text)) stack.push(pairs.get(text)!);
		else if ([']', '}', ')'].includes(text)) {
			if (stack.pop() !== text) return -1;
			if (stack.length === 0) return i;
		}
	}
	return -1;
}

/** The parts of a list, an object or a call: positions of their first token and the one after the last. */
function partsOf(tokens: Token[], open: number, close: number): Array<[number, number]> {
	const parts: Array<[number, number]> = [];
	let start = open + 1;
	for (let i = start; i <= close; i++) {
		if (i === close || tokens[i].text === ',') {
			if (i > start) parts.push([start, i]);
			start = i + 1;
		} else if (['[', '(', '{'].includes(tokens[i].text)) {
			i = closeGroup(tokens, i);
		}
	}
	return parts;
}

/** The script with which SvelteKit starts a page in the browser. All positions are in the HTML. */
export interface Boot {
	script: Range;
	/** Strings in the script, without those in the page's data, and the code right before each. */
	strings: Array<Range & { value: string; after: string }>;
	/** `location` in expressions such as `new URL("..", location)`. */
	locations: Range[];
	/** What the client gets for the page. Null when it has to ask for all of it (`ssr = false`). */
	page: null | {
		nodeIds: number[];
		/** The data of every node, as JavaScript source. */
		data: Range[];
		form: Range | null;
		error: Range | null;
	};
}

/**
 * Find that script. SvelteKit writes `kit.start(app, element, { node_ids, data, form, error })` or a
 * variant of it, depending on its version and the app's configuration.
 */
export function findBoot(html: string): Boot | null {
	const found: Boot[] = [];
	for (const script of findScripts(html)) {
		const offset = script.content.start;
		const { tokens } = scanTokens(html.slice(offset, script.content.end));
		const rangeOf = ([from, to]: [number, number]): Range => ({
			start: offset + tokens[from].start,
			end: offset + tokens[to - 1].end
		});

		for (let i = 2; i < tokens.length; i++) {
			if (tokens[i].text !== 'start' || tokens[i - 1].text !== '.') continue;
			const callEnd = closeGroup(tokens, i + 1);
			if (tokens[i + 1]?.text !== '(' || callEnd < 0) continue;
			const argument = partsOf(tokens, i + 1, callEnd).at(-1);
			if (!argument) continue;

			let page: Boot['page'] = null;
			let skip: Range[] = [];
			if (tokens[argument[0]].text === '{') {
				const fields = new Map<string, [number, number]>();
				for (const [from, to] of partsOf(tokens, argument[0], argument[1] - 1)) {
					// `{ data }` is short for `{ data: data }`.
					fields.set(
						tokens[from].text,
						tokens[from + 1]?.text === ':' ? [from + 2, to] : [from, to]
					);
				}
				const ids = fields.get('node_ids');
				let data = fields.get('data');
				if (!ids || !data) continue;
				if (tokens[data[0]].text === 'data') {
					// Older versions declare `const data = [...]` first.
					const declared = tokens.findIndex(
						({ text }, at) =>
							text === 'data' &&
							/^(?:const|let|var)$/.test(tokens[at - 1]?.text) &&
							tokens[at + 1]?.text === '='
					);
					const end = declared < 0 ? -1 : closeGroup(tokens, declared + 2);
					if (end < 0) continue;
					data = [declared + 2, end + 1];
				}
				if (tokens[data[0]].text !== '[' || closeGroup(tokens, data[0]) !== data[1] - 1) continue;
				const [form, error] = ['form', 'error'].map((name) => fields.get(name));
				page = {
					nodeIds: partsOf(tokens, ids[0], ids[1] - 1).map(([from, to]) =>
						to - from === 1 ? Number(tokens[from].text) : NaN
					),
					data: partsOf(tokens, data[0], data[1] - 1).map(rangeOf),
					form: form ? rangeOf(form) : null,
					error: error ? rangeOf(error) : null
				};
				skip = [rangeOf(data), ...(page.form ? [page.form] : [])];
			} else if (!['kit', 'app'].includes(tokens[i - 2].text)) {
				continue;
			}

			const boot: Boot = { script: script.content, strings: [], locations: [], page };
			for (const [at, { text }] of tokens.entries()) {
				if (text !== '<quoted>' && text !== 'location') continue;
				const { start, end } = rangeOf([at, at + 1]);
				if (skip.some((range) => start >= range.start && end <= range.end)) continue;
				if (text === '<quoted>') {
					const after = (tokens[at - 2]?.text ?? '') + (tokens[at - 1]?.text ?? '');
					// Without the quotes.
					const value = html.slice(start + 1, end - 1);
					boot.strings.push({ start: start + 1, end: end - 1, value, after });
				} else if (tokens[at - 4]?.text === 'URL' && tokens[at - 2].text === '<quoted>') {
					boot.locations.push({ start, end });
				}
			}
			found.push(boot);
		}
	}
	// The app's own code can be in the same script, and may start other things.
	const pages = found.filter(({ page }) => page);
	const candidates = pages.length ? pages : found;
	return candidates.length === 1 ? candidates[0] : null;
}

export interface Edit extends Range {
	/** PHP code with its tags, or plain text. */
	code: string;
}

const NEWLINE = /^(?:\r\n|\n|\r)/;

/** PHP code followed by what `toPhp` returned. */
export const joinPhp = (code: string, page: string) =>
	`<?php\n${code}\n?>${NEWLINE.exec(page)?.[0] ?? ''}${page}`;

/** Turn HTML into a PHP file that prints it, with some of its parts replaced. */
export function toPhp(html: string, edits: Edit[] = []): string {
	let php = '';
	let at = 0;
	const print = (text: string) => {
		// PHP reads `<?` as the start of code, and drops a line break right after the end of code.
		const printed = text.replace(/<\?(\r\n|\n|\r|)/g, (_, line) => "<?= '<?' ?>" + line + line);
		php += (php.endsWith('?>') ? (NEWLINE.exec(text)?.[0] ?? '') : '') + printed;
	};
	for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
		print(html.slice(at, edit.start));
		php += edit.code;
		at = edit.end;
	}
	print(html.slice(at));
	return php;
}
