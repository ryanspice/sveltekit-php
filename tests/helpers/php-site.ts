/**
 * Small apps for tests of everything together. `build` hands route files and pages to the real
 * adapter, in the form SvelteKit does. `serve` also runs the result with PHP's own server, and reads
 * its answers as a browser and SvelteKit's client would.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { stringify, uneval, unflatten } from 'devalue';
import type { Builder } from '@sveltejs/kit';
import adapter, { type AdapterOptions, type PhpLoadsPlugin } from '../../adapter/src/index.ts';
import { fixture, port, start } from './runtime-security.ts';

const kit = (file: string) =>
	import(pathToFileURL(path.resolve('node_modules/@sveltejs/kit/src', file)).href);
const { sort_routes } = await kit('core/sync/create_manifest_data/sort.js');
const { parse_route_id } = await kit('utils/routing.js');
const { add_data_suffix } = await kit('pathname.js');
export { sort_routes };

/** A value SvelteKit's own load returned as a promise. */
export class Later {
	constructor(readonly value: unknown) {}
}

type Data = Record<string, unknown>;

export interface Page {
	/** Addresses SvelteKit renders at build time. The browser renders a page without any. */
	prerendered?: string[];
	/**
	 * What its nodes load in JavaScript, from the root layout to the page. `null` is a node that loads
	 * nothing, and `'empty'` the position of a folder that only has an error page.
	 */
	nodes?: Array<Data | null | 'empty'>;
	/** The numbers that SvelteKit gave the nodes, without the empty ones. */
	ids?: number[];
	csr?: boolean;
	ssr?: boolean;
	/** Goes into the page. */
	body?: string;
	head?: string;
	/** Changes the finished HTML. */
	edit?(html: string): string;
}

export interface SiteOptions extends AdapterOptions {
	/** `kit.paths`. */
	base?: string;
	relative?: boolean;
	origin?: string;
	/** `kit.csrf`. SvelteKit 3 no longer has `checkOrigin`. */
	csrf?: { checkOrigin?: boolean; trustedOrigins?: string[] };
	/** Whether pages have a content security policy that only allows scripts by their hash. */
	csp?: boolean;
	/**
	 * With 2, routes come without the kinds of their files, and pages name a deferred value without
	 * `globalThis`. SvelteKit 3 did the same in its first versions.
	 */
	kitVersion?: 2 | 3;
	/** Whether the app's client is built with the adapter's plugin, as SvelteKit 3 does. */
	plugin?: boolean;
	/** Files from `static/` and the client. */
	client?: Record<string, string>;
	/**
	 * Put the site into this folder of the host. PHP's server then finds files by itself, without the
	 * router, much like Apache does.
	 */
	folder?: string;
	/** Answers of `+server` files that SvelteKit called at build time, by address. */
	answers?: Record<string, string>;
	redirects?: Record<string, { status: number; location: string }>;
	errorTemplate?: string;
	/** What the app's `app.html` has in its body. */
	template?: string;
}

const GLOBAL = '__sveltekit_test';

export function put(root: string, name: string, text: string) {
	const file = path.join(root, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, text);
}

/** A page's data as it is in the HTML and in `__data.json`, with the values that follow it. */
function serialize(nodes: NonNullable<Page['nodes']>, kitVersion: SiteOptions['kitVersion']) {
	const scripts: string[] = [];
	const lines: string[] = [];
	const encode = (value: unknown) => {
		const own: Later[] = [];
		const source = uneval(value, (thing, js) => {
			if (!(thing instanceof Later)) return;
			own.push(thing);
			const id = scripts.length + own.length;
			return kitVersion === 2
				? js`__sveltekit_test.defer(${id})`
				: js`globalThis[${GLOBAL}].defer(${id})`;
		});
		const first = scripts.length + 1;
		let id = first;
		const wire = stringify(value, {
			Promise: (thing: unknown) => thing instanceof Later && id++
		});
		for (const { value } of own) {
			scripts.push(
				`<script>${GLOBAL}.resolve(${scripts.length + 1}, () => [${uneval(value)}])</script>\n`
			);
			lines.push(`{"type":"chunk","id":${lines.length + 1},"data":${stringify(value)}}\n`);
		}
		return { source, wire };
	};
	const parts = nodes.map((data) => {
		if (data === null || data === 'empty') return { html: data && null, json: 'null' };
		const { source, wire } = encode(data);
		return {
			html: `{type:"data",data:${source},uses:{url:1}}`,
			json: `{"type":"data","data":${wire},"uses":{"url":1}}`
		};
	});
	return {
		html: parts.flatMap(({ html }, i) => (nodes[i] === 'empty' ? [] : [html ?? 'null'])),
		json: `{"type":"data","nodes":[${parts.map(({ json }) => json)}]}\n${lines.join('')}`,
		scripts: scripts.join('')
	};
}

/** The HTML SvelteKit 3 writes for a page, or for the fallback when there is no page. */
function renderPage(
	id: string,
	address: string,
	page: Page | null,
	{ base = '', relative = false, csp = false, template = '', kitVersion }: SiteOptions
) {
	// Like SvelteKit: the last part of the address does not count as a folder.
	const up =
		address
			.split('/')
			.slice(2)
			.map(() => '..')
			.join('/') || '.';
	const isRelative = relative && page !== null;
	const assets = isRelative ? up : base;
	const baseCode = isRelative
		? `new URL(${JSON.stringify(up)}, location).pathname.slice(0, -1)`
		: JSON.stringify(base);
	const nodes = page?.nodes ?? [null, null];
	const data = serialize(nodes, kitVersion);
	const ids = page?.ids ?? data.html.map((_, i) => i && i + 1);
	const options = `, {
							node_ids: [${ids.join(', ')}],
							data: [${data.html}],
							form: null,
							error: null
						}`;
	// SvelteKit writes these parts only into pages with values that follow later.
	const properties = data.scripts
		? `,
						defer: (id) => {
							const promise = new Promise((fulfil, reject) => {
								deferred.set(id, { fulfil, reject });
							});
							promise.catch(() => {});
							return promise;
						},
						resolve: async (id, fn) => {
							const [data, error] = fn();

							const try_to_resolve = () => {
								if (!deferred.has(id)) {
									setTimeout(try_to_resolve, 0);
									return;
								}
								const { fulfil, reject } = deferred.get(id);
								deferred.delete(id);
								if (error) reject(error);
								else fulfil(data);
							}
							try_to_resolve();
						}`
		: '';
	const script = `
				{${data.scripts ? '\n\t\t\t\t\tconst deferred = new Map();\n' : ''}
					${GLOBAL} = {
						base: ${baseCode},
						version: "1"${properties}
					};

					const element = document.currentScript.parentElement;

					import("${assets}/_app/immutable/entry/start.js").then(async (kit) => {
						kit.init(${GLOBAL});
						const app = await import("${assets}/_app/immutable/entry/app.js");
						kit.start(app, element${page && page.ssr !== false ? options : ''});
					});
				}
			`;
	const hash = createHash('sha256').update(script).digest('base64');
	const policy = `<meta http-equiv="content-security-policy" content="script-src 'self' 'sha256-${hash}'">`;
	const html = `<!doctype html>
<html lang="en">
	<head>
		<meta charset="utf-8" />
		${csp ? policy : ''}
		<link href="${assets}/_app/immutable/assets/0.css" rel="stylesheet">${page?.head ?? ''}
	</head>
	<body data-sveltekit-preload-data="hover">
		<div style="display: contents">${page ? `<h1>${id}</h1>` : ''}${page?.body ?? ''}${template}${
			page?.csr === false ? '' : `\n\t\t\t<script>${script}</script>`
		}
		</div>
	</body>
</html>
${page?.csr === false || !data.scripts ? '' : '\n' + data.scripts}`;
	return page?.edit ? page.edit(html) : html;
}

/** Run the adapter's Vite plugin on the client, as SvelteKit 3 does. */
async function buildClient(instance: unknown, routes: string, ids: string[]) {
	const { vite } = instance as { vite?: (context: unknown) => { plugins: PhpLoadsPlugin[] } };
	const { plugins } = vite?.({ config: { files: { routes } } }) ?? { plugins: [] };
	const dictionary = Object.fromEntries(ids.map((id, i) => [id, [i + 2]]));
	const code = `export const server_loads = [];\nexport const dictionary = ${JSON.stringify(dictionary)};\n`;
	for (const plugin of plugins) {
		await plugin.buildStart.call({ addWatchFile() {} });
		plugin.transform(code, '/app/.svelte-kit/generated/client-optimized/app.js');
	}
}

export async function build(
	files: Record<string, string>,
	pages: Record<string, Page> = {},
	options: SiteOptions = {}
) {
	const {
		base = '',
		relative = false,
		origin,
		csrf,
		csp = false,
		kitVersion = 3,
		plugin = true,
		client = {},
		answers = {},
		redirects = {},
		errorTemplate,
		template,
		folder = '',
		...adapterOptions
	} = options;
	const owned = fixture();
	const out = options.out ?? path.join(owned.root, 'out', folder);
	const routes = path.join(owned.root, 'routes');
	fs.mkdirSync(routes, { recursive: true });
	for (const [name, text] of Object.entries(files)) put(routes, name, text);

	const warnings: string[] = [];
	const notes: string[] = [];
	const calls: string[] = [];
	const rendered = Object.entries(pages).flatMap(([id, page]) =>
		(page.prerendered ?? []).map((address) => ({ id, address, page }))
	);
	const fileOf = (address: string) =>
		address.slice(1) +
		(address.endsWith('/') ? 'index.html' : address.endsWith('.html') ? '' : '.html');
	const methodsOf = (id: string, name: RegExp) =>
		Object.keys(files).some(
			(file) => path.dirname('/' + file) === id && name.test(path.basename(file))
		)
			? ['GET']
			: [];
	const ids: string[] = sort_routes(Object.keys(pages).map((id) => ({ id }))).map(
		({ id }: { id: string }) => id
	);
	if (errorTemplate) put(owned.root, 'error.html', errorTemplate);
	const config = {
		appDir: '_app',
		paths: { base, assets: '', relative, origin },
		csrf,
		files: { routes, errorTemplate: errorTemplate && path.join(owned.root, 'error.html') }
	};
	const nodesOf = ({ ids, nodes = [null, null] }: Page) =>
		ids ?? nodes.filter((node) => node !== 'empty').map((_, i) => i && i + 1);
	const leaves = [...new Set(ids.map((id) => nodesOf(pages[id]).at(-1)!))];

	const builder = {
		log: {
			minor: (message: string) => notes.push(message),
			warn: (message: string) => warnings.push(message),
			error: (message: string) => warnings.push(message)
		},
		rimraf: (dir: string) => fs.rmSync(dir, { recursive: true, force: true }),
		mkdirp: (dir: string) => fs.mkdirSync(dir, { recursive: true }),
		getBuildDirectory: (name: string) => path.join(owned.root, '.svelte-kit', name),
		getServerDirectory: () => path.join(owned.root, '.svelte-kit/output/server'),
		generateEnvModule: () => void calls.push('generateEnvModule'),
		writeClient(dest: string) {
			calls.push('writeClient');
			const all = {
				'_app/immutable/entry/start.js': 'export {}',
				'_app/version.json': '{"version":"1"}',
				...client
			};
			for (const [name, text] of Object.entries(all)) put(dest, name, text);
			return [];
		},
		writePrerendered(dest: string) {
			calls.push('writePrerendered');
			for (const { id, address, page } of rendered) {
				put(
					dest,
					fileOf(address),
					renderPage(id, address, page, { base, relative, csp, template })
				);
				if (page.nodes?.some((node) => node && node !== 'empty')) {
					put(dest, add_data_suffix(address), serialize(page.nodes, options.kitVersion).json);
				}
			}
			for (const [address, text] of Object.entries(answers)) put(dest, address, text);
			for (const [address, { location }] of Object.entries(redirects)) {
				put(dest, fileOf(address), `<meta http-equiv="refresh" content="0;url=${location}">`);
			}
		},
		generateFallback(dest: string) {
			calls.push('generateFallback');
			fs.writeFileSync(dest, renderPage('', '/[fallback]', null, { base, csp, template }));
		},
		copy(from: string, to: string) {
			fs.mkdirSync(path.dirname(to), { recursive: true });
			fs.cpSync(from, to, { recursive: true });
		},
		compress(dir: string) {
			calls.push(`compress ${path.basename(dir)}`);
		},
		writeServer: (dest: string) => put(dest, 'index.js', ''),
		generateManifest: () => '{}',
		generateServerInstance: (dest: string) =>
			put(
				path.dirname(dest),
				'instance.js',
				`export const server = {
	async init() {},
	async respond(request, { getClientAddress }) {
		const { pathname, search, origin } = new URL(request.url);
		const body = await request.text();
		return Response.json({ node: pathname + search, origin, method: request.method, address: getClientAddress(), body });
	}
};
`
			),
		config: kitVersion === 3 ? config : { kit: config },
		routes: ids.map((id) => ({
			id,
			pattern: parse_route_id(id).pattern,
			prerender: Boolean(pages[id].prerendered) && (id.includes('[') ? 'auto' : true),
			...(kitVersion === 3 && {
				page: { methods: methodsOf(id, /^\+page[@.](?!.*php$)/) },
				api: { methods: methodsOf(id, /^\+server\.[jt]s$/) }
			})
		})),
		prerendered: {
			pages: new Map(rendered.map(({ address }) => [base + address, { file: fileOf(address) }])),
			assets: new Map(Object.keys(answers).map((address) => [base + address, { type: '' }])),
			redirects: new Map(Object.entries(redirects).map(([address, to]) => [base + address, to])),
			paths: rendered.map(({ address }) => base + address)
		}
	};
	// The part of SvelteKit's manifest that names the node of every page.
	put(
		builder.getServerDirectory(),
		'manifest-full.js',
		`export const manifest = { nodes: [${leaves.map((node) => `() => import('./nodes/${node}.js')`)}],
routes: [${ids.map((id) => `{ id: ${JSON.stringify(id)}, page: { layouts: [0,], errors: [1,], leaf: ${leaves.indexOf(nodesOf(pages[id]).at(-1)!)} } }`)}] };`
	);

	const instance = adapter({ out, assets: out, ...adapterOptions });
	if (plugin && kitVersion === 3) await buildClient(instance, routes, ids);
	try {
		await instance.adapt(builder as unknown as Builder);
	} finally {
		// Another test may be about a client without the plugin.
		delete (globalThis as Record<symbol, unknown>)[Symbol.for('sveltekit-php.client')];
	}

	return {
		owned,
		out,
		warnings,
		notes,
		calls,
		has: (file: string) => fs.existsSync(path.join(out, file)),
		read: (file: string) => fs.readFileSync(path.join(out, file), 'utf8')
	};
}

/** The nodes that SvelteKit's client makes of a `__data.json`. Deferred values are promises. */
export function readData(text: string) {
	const waiting = new Map<number, { fulfil(value: unknown): void; reject(error: unknown): void }>();
	const revive = (data: unknown) =>
		unflatten(data as number[], {
			Promise: (id: number) => new Promise((fulfil, reject) => waiting.set(id, { fulfil, reject }))
		});
	const [first, ...chunks] = text
		.split('\n')
		.filter(Boolean)
		.map((line) => JSON.parse(line));
	if (first.type !== 'data') return first;
	const nodes = first.nodes.map((node: { type: string; data: unknown } | null) =>
		node?.type === 'data' ? revive(node.data) : node
	);
	for (const { id, data, error } of chunks) {
		const { fulfil, reject } = waiting.get(id)!;
		if (error) reject(revive(error));
		else fulfil(revive(data));
	}
	return nodes;
}

/** Run a page's scripts as a browser does, up to the point where SvelteKit's client takes over. */
export async function openPage(html: string, address: string) {
	const started: {
		base?: string;
		imports: string[];
		options?: {
			node_ids: number[];
			data: Array<{ type: string; data: Data; uses: Data } | null>;
			form: unknown;
			error: unknown;
			status?: number;
		};
		count: number;
	} = { imports: [], count: 0 };
	const module = {
		init: ({ base }: { base: string }) => (started.base = base),
		start(_app: unknown, _element: unknown, options: (typeof started)['options']) {
			started.options = options;
			started.count++;
		}
	};
	const baseUri = new URL(/<base href="([^"]*)"/.exec(html)?.[1] ?? '', address).href;
	const context = vm.createContext({
		URL,
		setTimeout,
		location: new URL(address),
		document: { currentScript: { parentElement: {} }, baseURI: baseUri },
		load: async (file: string) => {
			started.imports.push(new URL(file, baseUri).pathname);
			return module;
		}
	});
	for (const [, script] of html.matchAll(/<script(?: nonce="[^"]*")?>([\s\S]*?)<\/script>/g)) {
		vm.runInContext(script.replaceAll('import(', 'load('), context);
	}
	await new Promise((resolve) => setTimeout(resolve, 5));
	return started;
}

/** Build the app and run it with PHP, and in js-ssr mode with Node behind it. */
export async function serve(
	files: Record<string, string>,
	pages: Record<string, Page> = {},
	{ env = {}, php = [], ...options }: SiteOptions & { env?: NodeJS.ProcessEnv; php?: string[] } = {}
) {
	const site = await build(files, pages, options);
	const { owned, out } = site;
	const base = options.folder
		? '/' + options.folder
		: (env.SK_BASE_PATH ?? options.basePath ?? options.base ?? '').replace(/^\/$/, '');
	const origin = 'http://127.0.0.1:' + (await port());
	const settings: NodeJS.ProcessEnv = { SK_ORIGIN: origin, ...env };
	if (options.mode === 'js-ssr') {
		const node = 'http://127.0.0.1:' + (await port());
		const program = path.join(`${out}-server`, 'handler.mjs');
		put(`${out}-server`, 'package.json', '{"type":"module"}');
		await start(owned, process.execPath, [program], node, {
			SK_ORIGIN: settings.SK_ORIGIN,
			PORT: node.split(':').at(-1)
		});
		settings.PHP_SIDECAR_URL = node;
	}
	const host = path.join(owned.root, 'out');
	const router = options.folder ? [] : [path.join(out, 'router.php')];
	const args = ['-n', ...php, '-S', origin.slice(7), '-t', host, ...router];
	await start(owned, 'php', args, origin, settings);

	const request = (address: string, init: RequestInit = {}) =>
		fetch(origin + base + address, { redirect: 'manual', ...init });
	const ask = async (address: string, init?: RequestInit) => {
		const response = await request(address, init);
		return {
			status: response.status,
			location: response.headers.get('location'),
			headers: response.headers,
			text: await response.text()
		};
	};
	/** A request as it is written here. `fetch` would tidy up the address first. */
	const raw = (
		address: string,
		{ body, ...options }: http.RequestOptions & { body?: string } = {}
	) =>
		new Promise<{ status?: number; headers: http.IncomingHttpHeaders; text: string }>(
			(resolve, reject) => {
				const { hostname, port } = new URL(origin);
				const target = { hostname, port, path: address, ...options };
				const request = http.request(target, (response) => {
					let text = '';
					response.setEncoding('utf8').on('data', (part) => (text += part));
					response.on('end', () =>
						resolve({ status: response.statusCode, headers: response.headers, text })
					);
				});
				request.on('error', reject).end(body);
			}
		);
	const open = async (address: string, init?: RequestInit) => {
		const { status, headers, text } = await ask(address, init);
		return { status, headers, html: text, ...(await openPage(text, origin + base + address)) };
	};

	return {
		...site,
		origin,
		base,
		request,
		raw,
		ask,
		open,
		json: async (address: string, init?: RequestInit) =>
			JSON.parse((await ask(address, init)).text),
		/** The heading of a page. The page that only starts the client has none. */
		heading: async (address: string) => {
			const { status, text } = await ask(address);
			if (text.includes('kit.start(app, element);')) return 'app shell';
			return /<h1>(.*?)<\/h1>/.exec(text)?.[1] ?? status;
		},
		/** The data inside a page's HTML, one entry for each of its nodes. */
		inline: async (address: string) =>
			(await open(address)).options!.data.map((node) => node?.data ?? null),
		/**
		 * What the client receives when it navigates to a page: the data of its nodes, or a redirect.
		 * `invalidated` has a 0 for every node that the client still has.
		 */
		data: async (address: string, invalidated = '') => {
			const url = new URL(origin + base + address);
			if (url.pathname.endsWith('/')) url.searchParams.append('x-sveltekit-trailing-slash', '1');
			url.pathname = add_data_suffix(url.pathname);
			url.searchParams.append('x-sveltekit-invalidated', invalidated);
			const response = await fetch(url);
			const text = await response.text();
			return response.ok ? readData(text) : response.status;
		},
		/** Send a form. `enhance` is what SvelteKit's `use:enhance` does. */
		submit: async (
			address: string,
			fields: Record<string, string> | FormData = {},
			{ enhance = false, headers = {} as Record<string, string> } = {}
		) =>
			ask(address, {
				method: 'POST',
				body: fields instanceof FormData ? fields : new URLSearchParams(fields),
				headers: {
					origin,
					accept: enhance ? 'application/json' : 'text/html',
					...(enhance && { 'x-sveltekit-action': 'true' }),
					...headers
				}
			})
	};
}
