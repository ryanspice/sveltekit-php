const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD'] as const;

type PhpHandlerKind = 'page' | 'layout' | 'endpoint';

// Everything in a PHP file that is not code: the HTML around it, comments, strings and heredocs.
const END = String.raw`(?![\s\S])`;
const [SINGLE, DOUBLE, BACKTICK] = [`'`, `"`, '`'].map(
	(quote) => String.raw`${quote}[^${quote}\\]*(?:\\[\s\S][^${quote}\\]*)*${quote}`
);
// "{$row["name"]}" holds a string inside a string.
const EXPRESSION = String.raw`(?:\{(?=\$)|(?<=\$)\{)(?:[^"'{}]|${SINGLE}|${DOUBLE})*\}`;
const PHP_TEXT_RE = new RegExp(
	[
		String.raw`(?:(?<![\s\S])|\?>)[\s\S]*?(?:<\?(?:[pP][hH][pP]\b|=|(?=\s))|${END})`,
		String.raw`(?:\/\/|#(?!\[)).*?(?=\?>|[\r\n]|${END})`,
		String.raw`\/\*[\s\S]*?(?:\*\/|${END})`,
		SINGLE,
		String.raw`"[^"\\{]*(?:(?:\\[\s\S]|${EXPRESSION}|\{)[^"\\{]*)*"`,
		BACKTICK,
		String.raw`<<<[ \t]*(["']?)(\w+)\1\r?\n(?:[\s\S]*?\n)?[ \t]*\2\b`
	].join('|'),
	'g'
);
const PHP_TOKEN_RE = /\??->|::|[$\\]*[A-Za-z_\x80-\uffff][\w\\\x80-\uffff]*|[{}();]/g;

type PhpFunction = { name: string; at: number; declared: boolean };

/**
 * Functions a file declares and calls by plain name. Methods are left out on both sides:
 * `$document->load()` and `Repository::load()` have nothing to do with the page's own `load()`.
 */
function phpFunctions(source: string) {
	const code = source.replace(PHP_TEXT_RE, (text) => ' '.repeat(text.length));
	const tokens = [...code.matchAll(PHP_TOKEN_RE)];
	const found: PhpFunction[] = [];
	const classes: number[] = []; // brace depth of every class body around the current token
	let classHead: number | null = null; // parenthesis depth of a class whose body has yet to open
	let depth = 0;
	let parens = 0;

	tokens.forEach((token, i) => {
		const text = token[0];
		const before = tokens[i - 1]?.[0].toLowerCase() ?? '';
		const next = tokens[i + 1];
		if (text === '{') {
			if (classHead === parens) {
				classes.push(depth);
				classHead = null;
			}
			depth++;
		} else if (text === '}') {
			depth--;
			if (classes.at(-1) === depth) classes.pop();
		} else if (text === '(') parens++;
		else if (text === ')') parens--;
		else if (text === ';') classHead = null;

		if (!/^\\?\w+$/.test(text) || ['->', '?->', '::'].includes(before)) return;
		if (/^(?:class|interface|trait)$/i.test(text) && before !== 'function') classHead = parens;
		// `enum` only opens a body when a name follows; it is an ordinary identifier otherwise.
		if (/^enum$/i.test(text) && /^\w/.test(next?.[0] ?? '')) classHead = parens;

		const called = next?.[0] === '(' && !code.slice(token.index + text.length, next.index).trim();
		const declared = before === 'function';
		const body = classes.at(-1);
		const method = body !== undefined && depth === body + 1;
		if (!called || before === 'new' || (declared && method)) return;
		const slash = text.startsWith('\\') ? 1 : 0;
		found.push({ name: text.slice(slash), at: token.index + slash, declared });
	});
	return found;
}

function escapeRegExp(value: string) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function kindForServerFile(rel: string): PhpHandlerKind {
	if (rel.endsWith('+server.php')) return 'endpoint';
	if (rel.includes('+layout')) return 'layout';
	return 'page';
}

function actionName(name: string, prefix: string, kind: PhpHandlerKind) {
	const canonical = name.match(/^action_([A-Za-z0-9_]+)$/);
	if (canonical) return canonical[1];

	const expected = name.match(new RegExp(`^${escapeRegExp(prefix)}_action_([A-Za-z0-9_]+)$`));
	if (expected) return expected[1];

	const legacy = name.match(new RegExp(`^sk_[A-Za-z0-9_]+_${kind}_server_action_([A-Za-z0-9_]+)$`));
	return legacy?.[1] ?? null;
}

function loadTarget(name: string, prefix: string, kind: PhpHandlerKind) {
	if (name === 'load' || name === `${prefix}_load`) return `${prefix}_load`;
	if (new RegExp(`^sk_[A-Za-z0-9_]+_${kind}_server_load$`).test(name)) {
		return `${prefix}_load`;
	}
	return null;
}

function endpointTarget(name: string, prefix: string) {
	if ((HTTP_METHODS as readonly string[]).includes(name)) return `${prefix}_${name}`;

	const expected = name.match(new RegExp(`^${escapeRegExp(prefix)}_(${HTTP_METHODS.join('|')})$`));
	if (expected) return `${prefix}_${expected[1]}`;

	const legacy = name.match(new RegExp(`^sk_[A-Za-z0-9_]+_server_(${HTTP_METHODS.join('|')})$`));
	if (legacy) return `${prefix}_${legacy[1]}`;

	return null;
}

function handlerTarget(name: string, kind: PhpHandlerKind, prefix: string) {
	if (kind === 'endpoint') return endpointTarget(name, prefix);

	const load = loadTarget(name, prefix, kind);
	if (load) return load;

	const action = actionName(name, prefix, kind);
	return action ? `${prefix}_action_${action}` : null;
}

function looksLikeUnsupportedHandler(name: string, kind: PhpHandlerKind) {
	if (kind === 'endpoint') {
		if (HTTP_METHODS.some((method) => method.toLowerCase() === name.toLowerCase())) return true;
		return /^sk_[A-Za-z0-9_]+_server_(get|post|put|delete|patch|options|head)$/i.test(name);
	}

	if (name === 'action' || /^action[A-Z]/.test(name)) return true;
	return /_(page|layout)_server_(load|action)(_|$)/.test(name);
}

export function normalizePhpHandlerSource(source: string, rel: string, prefix: string) {
	const kind = kindForServerFile(rel);
	const renames = new Map<string, string>();
	const targets = new Map<string, string>();
	const errors: string[] = [];

	const functions = phpFunctions(source);
	for (const { name, declared } of functions) {
		if (!declared) continue;
		const target = handlerTarget(name, kind, prefix);

		if (!target) {
			if (looksLikeUnsupportedHandler(name, kind)) {
				errors.push(`Unsupported PHP handler export "${name}" in ${rel}`);
			}
			continue;
		}

		const existing = targets.get(target);
		if (existing && existing !== name) {
			errors.push(`Duplicate PHP handler export for "${target}" in ${rel}: ${existing}, ${name}`);
		}

		targets.set(target, name);
		renames.set(name, target);
	}

	if (targets.size === 0) {
		errors.push(`No callable PHP handler exports found in ${rel}`);
	}

	if (errors.length > 0) {
		throw new Error(errors.join('\n'));
	}

	let normalized = '';
	let end = 0;
	for (const { name, at } of functions) {
		normalized += source.slice(end, at) + (renames.get(name) ?? name);
		end = at + name.length;
	}
	return normalized + source.slice(end);
}
