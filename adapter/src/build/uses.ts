import { withoutComments } from '../utils/php-handlers.js';

/** What a load reads of the request, in the form SvelteKit's client expects in a page's data. */
export interface LoadUses {
	url?: 1;
	params?: 1;
	route?: 1;
	parent?: 1;
}

/** The part of the request behind every key of the event. Null for what cannot make data outdated. */
const EVENT_KEYS: Record<string, keyof LoadUses | null> = {
	url: 'url',
	query: 'url',
	server: 'url',
	params: 'params',
	route: 'route',
	routeid: 'route',
	parent: 'parent',
	parentdata: 'parent',
	request: null,
	cookies: null,
	locals: null,
	fetch: null,
	setHeaders: null,
	getClientAddress: null,
	depends: null,
	isDataRequest: null,
	method: null
};

/** Code that can read the address without the event, or run code that is not in the file. */
const HIDDEN_USE = new RegExp(
	[
		String.raw`\$(?:_GET|_REQUEST|_SERVER|GLOBALS)\b`,
		String.raw`\$[{$]`,
		String.raw`\b(?:REQUEST_URI|QUERY_STRING|PATH_INFO|PHP_SELF|(?:include|require)(?:_once)?)\b`,
		String.raw`\b(?:eval|extract|compact|func_get_args?|get_defined_vars|filter_input(?:_array)?|sk_request_\w+)\s*\(`
	].join('|'),
	'i'
);

const EVERYTHING: LoadUses = { url: 1, parent: 1 };

/**
 * Find out when the client has to run a load again. JavaScript loads are watched while they run. PHP
 * passes the event as a plain array, so this reads the source, and assumes the most when in doubt:
 * that costs a request, while the opposite would show data of the page before.
 */
export function findUses(source: string, load: string): LoadUses {
	const code = withoutComments(source);
	if (HIDDEN_USE.test(code)) return EVERYTHING;
	const name = load.split('\\').at(-1);
	const declaration = new RegExp(`function\\s+&?\\s*${name}\\s*\\(([^)]*)\\)`, 'i').exec(code);
	if (!declaration) return EVERYTHING;
	const event = /\$(\w+)/.exec(declaration[1])?.[1];
	if (!event) return {};

	const uses: LoadUses = {};
	const rest = code.replace(declaration[0], '');
	for (const { index, 0: variable } of rest.matchAll(new RegExp(`\\$${event}\\b`, 'g'))) {
		const after = rest.slice(index + variable.length);
		const access = /^\s*(?:\[\s*(['"])(\w+)\1\s*\]|->\s*(\w+))\s*(->\s*\w+)?/.exec(after);
		const key = access?.[2] ?? access?.[3] ?? '';
		if (!Object.hasOwn(EVENT_KEYS, key)) return EVERYTHING;
		// The request has the address as well, but it is mostly used for its headers.
		const isAddress = key === 'request' && !/^->\s*(?!url)\w/.test(access![4] ?? '');
		const use = isAddress ? 'url' : EVENT_KEYS[key];
		if (use) uses[use] = 1;
	}
	return uses;
}
