const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD'];

export type PhpFileKind = 'page' | 'layout' | 'endpoint';

/** The functions of a route file that the runtime calls, by their names in the build. */
export interface PhpHandlers {
	load?: string;
	/** By the name of the form action. */
	actions: Record<string, string>;
	/** By HTTP method. */
	methods: Record<string, string>;
}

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

type PhpFunction = {
	name: string;
	at: number;
	declared: boolean;
	/** Not inside of anything, so that PHP declares it as soon as it loads the file. */
	outermost: boolean;
};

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
		found.push({
			name: text.slice(slash),
			at: token.index + slash,
			declared,
			outermost: depth === 0
		});
	});
	return found;
}

/** The file without its comments. Strings stay: they can use variables. */
export const withoutComments = (source: string) =>
	source.replace(PHP_TEXT_RE, (text) => (/^(?:\/[/*]|#)/.test(text) ? ' ' : text));

const DECLARATION =
	/(?:#\[[^;]*?\]\s*)*(?:(?:abstract|final|readonly)\s+)*(?:function\s+&?\s*\w+\s*\(|(?:class|interface|trait|enum)\s+\w|(?:namespace|use|const)\s|declare\s*\()[^;]*;/gi;

/**
 * Whether PHP does more than declare functions and classes when it loads the file. That may be a
 * guard, also in a file that this one includes.
 */
function runsWhenLoaded(source: string) {
	let code = source.replace(PHP_TEXT_RE, ' ');
	// Such a namespace has braces around all of its code.
	if (/\bnamespace\b[^;{]*\{/i.test(code)) return true;
	for (let before = ''; before !== code; ) {
		before = code;
		code = code.replace(/\{[^{}]*\}/g, ';');
	}
	return /\w/.test(code.replace(DECLARATION, ' '));
}

/** What a function is for, from its name: `load`, `action_save` or `POST`. */
function roleOf(name: string, kind: PhpFileKind, prefix: string) {
	// Version 1 also accepted names it had generated itself, and those of a file that has moved.
	const own = name.startsWith(prefix + '_') ? name.slice(prefix.length + 1) : null;
	if (kind === 'endpoint') {
		const method = own ?? /^sk_\w+_server_([A-Z]+)$/.exec(name)?.[1] ?? name;
		return HTTP_METHODS.includes(method) ? method : null;
	}
	const role =
		own ?? new RegExp(`^sk_\\w+_${kind}_server_(load|action_\\w+)$`).exec(name)?.[1] ?? name;
	return /^(?:load|action_\w+)$/.test(role) ? role : null;
}

function looksLikeUnsupportedHandler(name: string, kind: PhpFileKind) {
	if (kind === 'endpoint') {
		const method = /^sk_\w+_server_([a-z]+)$/i.exec(name)?.[1] ?? name;
		return HTTP_METHODS.includes(method.toUpperCase());
	}
	return /^action(?:$|[A-Z])/.test(name) || /_(page|layout)_server_(load|action)(_|$)/.test(name);
}

/**
 * Read a route file. Its handlers get names of their own, because the files of a page's layouts
 * run in the same process and may all have a `load`.
 */
export function readPhpHandlers(source: string, rel: string, kind: PhpFileKind, prefix: string) {
	const handlers: PhpHandlers = { actions: {}, methods: {} };
	const renames = new Map<string, string>();
	const errors: string[] = [];
	const functions = phpFunctions(source);
	const code = source.replace(PHP_TEXT_RE, ' ');
	const namespace = /(?:^|[;\s])namespace\s+([\w\\]+)\s*[;{]/i.exec(code)?.[1];

	for (const { name, declared } of functions) {
		if (!declared) continue;
		const role = roleOf(name, kind, prefix);
		if (!role) {
			if (looksLikeUnsupportedHandler(name, kind)) {
				errors.push(`Unsupported PHP handler export "${name}" in ${rel}`);
			}
			continue;
		}
		const target = `${prefix}_${role}`;
		const existing = [...renames].find(([, renamed]) => renamed === target)?.[0];
		if (existing && existing !== name) {
			errors.push(`Duplicate PHP handler export for "${target}" in ${rel}: ${existing}, ${name}`);
		}
		renames.set(name, target);

		const callable = namespace ? `${namespace}\\${target}` : target;
		if (role === 'load') handlers.load = callable;
		else if (kind === 'endpoint') handlers.methods[role] = callable;
		else handlers.actions[role.slice('action_'.length)] = callable;
	}
	const runs = runsWhenLoaded(source);
	if (renames.size === 0 && (kind === 'endpoint' || !runs)) {
		errors.push(`No callable PHP handler exports found in ${rel}`);
	}
	if (errors.length > 0) throw new Error(errors.join('\n'));

	let renamed = '';
	let end = 0;
	for (const { name, at } of functions) {
		renamed += source.slice(end, at) + (renames.get(name) ?? name);
		end = at + name.length;
	}
	const names = functions.map(({ name }) => name);
	const declares = names.filter((_, i) => functions[i].declared);
	const helpers = functions
		.filter(({ name, declared, outermost }) => declared && outermost && !renames.has(name))
		.map(({ name }) => (namespace ? `${namespace}\\${name}` : name));
	return {
		source: renamed + source.slice(end),
		handlers,
		runs,
		/** Functions that PHP declares in any case. No other file of the same page may have them. */
		helpers: [...new Set(helpers)],
		declares,
		/** Functions the file calls but does not declare. */
		calls: names.filter((name) => !declares.includes(name))
	};
}
