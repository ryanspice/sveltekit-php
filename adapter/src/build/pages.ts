import { createHash } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { exists } from '../utils/fs.js';
import { findBoot, findScripts, joinPhp, type Boot, type Edit } from '../utils/html.js';
import { phpValue } from '../utils/paths.js';
import {
	compilePhpRouteMatcher,
	folderOf,
	foldersUp,
	layoutPositions,
	type RouteFiles
} from '../utils/routing.js';
import {
	anchorRelativeAddresses,
	findUnusedChunks,
	hasScriptHash,
	keepUsedChunks,
	moveToRuntimeBase,
	printPage
} from './markup.js';
import { phpFilesOf, type PhpFile } from './server-files.js';
import { depthOf, isMoved, phpRequire, writeOutput, type Site } from './site.js';

export interface PageRoute {
	id: string;
	/** The `+server.php` at the same address. */
	endpoint?: PhpFile;
}

/** What PHP does for a page. */
interface PhpPage {
	files: PhpFile[];
	/** Position in the page's data, whether SvelteKit has data at that position, and the function. */
	loads: Array<{ position: number; hasNode: boolean; name: string; uses: Record<string, unknown> }>;
	/** Whether PHP has to run before a visitor sees the page, for its data or because it may refuse. */
	comesFirst: boolean;
	positions: ReturnType<typeof layoutPositions>;
}

const warnedLayouts = new WeakMap<RouteFiles, Set<string>>();

function planPage(site: Site, id: string): PhpPage {
	const files = phpFilesOf(site.php, id);
	if (!files.length) return { files, loads: [], comesFirst: false, positions: [] };
	const declared = new Map<string, string>();
	for (const { rel, helpers } of files) {
		for (const name of helpers) {
			// PHP does not look at the letter case of a function.
			const other = declared.get(name.toLowerCase());
			if (other) {
				site.problem(
					`${other} and ${rel} both declare the function ${name}(). They run together for ${id}, where PHP would stop with an error. Give one of them another name.`
				);
			}
			declared.set(name.toLowerCase(), rel);
		}
	}
	const positions = layoutPositions(site.files, id);
	const params = compilePhpRouteMatcher(id).names.map((name) => name.replace(/^\.{3}/, ''));
	const loads = files.flatMap(({ kind, folder, rel, handlers, uses }) => {
		if (!handlers.load) return [];
		const own =
			kind === 'page'
				? positions.length
				: positions.findIndex((position) => position.folder === folder && !position.empty);
		if (own < 0) {
			const warned = warnedLayouts.get(site.files) ?? new Set();
			warnedLayouts.set(site.files, warned);
			if (!warned.has(rel)) {
				site.warn(
					`${rel} runs, but the browser does not receive its data: SvelteKit has no layout in that folder. That is fine for a guard. For data, add a +layout.svelte or +layout.server.js next to it, or read it in PHP through parentdata.`
				);
			}
			warned.add(rel);
		}
		// An error of such a load belongs to the next part of the page below it.
		const next = positions.findIndex(
			(position) => !position.empty && position.folder.length > folder.length
		);
		return [
			{
				position: own >= 0 ? own : next >= 0 ? next : positions.length,
				hasNode: own >= 0,
				name: handlers.load,
				uses: { ...uses, ...(uses.params && { params }) }
			}
		];
	});
	const comesFirst = loads.length > 0 || files.some(({ runs }) => runs);
	return { files, loads, comesFirst, positions };
}

const dataFile = (site: Site, folder: string) => path.join(site.out, folder, '__data.json');

/** Whether there are JavaScript files for a page that can have a load, which only SvelteKit knows. */
const hasServerScript = (site: Site, id: string) =>
	foldersUp(id).some((folder) =>
		(site.files.get(folder) ?? []).some((name) =>
			(folder === folderOf(id)
				? /^\+(?:page|layout)\.server\.[jt]s$/
				: /^\+layout\.server\.[jt]s$/
			).test(name)
		)
	);

/**
 * Whether the client asks PHP about a page when a visitor comes by a link. `hasOwnLoad` is for pages
 * with a load of SvelteKit's own, such as one that calls PHP in development.
 */
function clientAsks(site: Site, id: string, { comesFirst }: PhpPage, hasOwnLoad: boolean) {
	if (!comesFirst) return false;
	const asks = hasOwnLoad || site.clientAsksForPhp;
	if (!asks) site.unannounced.add(id);
	return asks;
}

/** The start of every entry of a page with PHP files. */
function openPage(
	site: Site,
	folder: string,
	id: string,
	{ files, loads }: PhpPage,
	{ slash = false, client = false, streams = true, isShell = false, isData = false } = {}
) {
	for (const file of files) site.used.add(file);
	// An error shows in the app's own design, for which the client needs a page to start from.
	if (client) site.needsShell = true;
	const { phpRegex, names } = compilePhpRouteMatcher(id);
	const definition = {
		id,
		base: site.base,
		depth: depthOf(folder),
		slash,
		regex: phpRegex,
		params: names,
		loads: loads.map(({ position, hasNode, name, uses }) => [
			position,
			hasNode && !isShell,
			name,
			uses
		]),
		actions: files.find(({ kind }) => kind === 'page')?.handlers.actions ?? {},
		client,
		streams
	};
	return [
		phpRequire(folder, '_runtime/page.php'),
		`$skPage = sk_page(${phpValue(definition)}${isData ? ', true' : ''});`,
		...loadFiles(folder, files, 'sk_stop_page($skPage, $skError);')
	].join('\n');
}

/** Code that loads route files. They may redirect or fail right away, outside of their functions. */
const loadFiles = (folder: string, files: PhpFile[], stop: string) => [
	'try {',
	...files.map(({ copy }) => '\t' + phpRequire(folder, `_protected/${copy}`)),
	'} catch (Throwable $skError) {',
	'\t' + stop,
	'}'
];

/** Write an entry. A `+server.php` at the same address gets the request first. */
async function writeEntry(site: Site, folder: string, route: PageRoute, php: string) {
	const { endpoint } = route;
	await writeOutput(site, path.join(folder, endpoint ? '_page.php' : 'index.php'), php);
	if (endpoint) await writeEndpoint(site, folder, endpoint, true);
	site.entries.add(folder);
}

export async function writeEndpoint(site: Site, folder: string, file: PhpFile, hasPage = false) {
	site.used.add(file);
	const id = '/' + file.folder;
	const { phpRegex, names } = compilePhpRouteMatcher(id);
	const definition = {
		id,
		base: site.base,
		depth: depthOf(folder),
		regex: phpRegex,
		params: names,
		handlers: file.handlers.methods,
		page: hasPage
	};
	const lines = [
		'<?php',
		phpRequire(folder, '_runtime/endpoint.php'),
		`$skEndpoint = sk_endpoint(${phpValue(definition)});`,
		...(hasPage
			? ['if ($skEndpoint === null) {', "\trequire __DIR__ . '/_page.php';", '\treturn;', '}']
			: []),
		...loadFiles(folder, [file], 'sk_stop_endpoint($skError);'),
		'sk_endpoint_response($skEndpoint);',
		''
	];
	await writeOutput(site, path.join(folder, 'index.php'), lines.join('\n'));
	site.entries.add(folder);
}

/**
 * Write the `__data.php` that answers when the client asks for the data of a page. It takes the place
 * of the `__data.json` that SvelteKit rendered, which has the JSON of the page's nodes and lines with
 * deferred values. Where PHP only has actions, the rendered data stays.
 */
async function writeData(site: Site, folder: string, id: string, page: PhpPage) {
	if (!page.comesFirst) return;
	const file = dataFile(site, folder);
	const text = await readFile(file, 'utf8').catch(() => null);
	const count = page.positions.length + 1;
	const [first, ...lines] = text?.split('\n') ?? [];
	const rendered = first ? (JSON.parse(first) as { nodes?: unknown[] }).nodes : undefined;
	const data = { nodes: rendered ?? Array<unknown>(count).fill(null), lines };
	if (data.nodes.length !== count) {
		site.problem(
			`SvelteKit wrote ${data.nodes.length} parts of data for /${folder}, but its route has ${count}. The data of its PHP files cannot be matched to them.`
		);
	}
	const nodes = [...data.nodes];
	for (const { position, hasNode } of page.loads) if (hasNode) nodes[position] = null;
	const chunks = keepUsedChunks(nodes, data.lines);
	const answer = [nodes.map((node) => JSON.stringify(node)), ...(chunks ? [chunks] : [])];
	const open = openPage(site, folder, id, page, { isData: true });
	const php = `<?php\n${open}\nsk_data_response($skPage, ${answer.map(phpValue).join(', ')});\n`;
	await writeOutput(site, path.join(folder, '__data.php'), php);
	await rm(file, { force: true });
	site.hasData = true;
}

/** Put what PHP loads and actions return into the page that SvelteKit rendered at build time. */
function fillPage(site: Site, html: string, boot: Boot | null, folder: string, page: PhpPage) {
	const { loads, positions } = page;
	if (!boot) {
		const hasClient = [...findScripts(html)].some(({ content }) =>
			html.slice(content.start, content.end).includes('__sveltekit_')
		);
		if (hasClient) {
			site.problem(
				`The script that starts SvelteKit in /${folder} was not recognized, so the page cannot get the data of its PHP files.`
			);
		} else if (loads.length) {
			site.warn(
				`/${folder} has no client-side JavaScript (csr = false). Its PHP files run, for example to protect the page, but the page does not show their data.`
			);
		}
		return [];
	}
	// With `ssr = false` the client asks for everything.
	if (!boot.page) return [];

	const { data, form, error } = boot.page;
	const edits: Edit[] = [];
	const filled = loads.filter(({ hasNode }) => hasNode);
	// The HTML leaves out positions without data of their own.
	const indexOf = (position: number) =>
		position - positions.slice(0, position).filter(({ empty }) => empty).length;
	if (filled.length && data.length !== indexOf(positions.length) + 1) {
		site.problem(
			`SvelteKit rendered /${folder} with ${data.length} parts, but its route has ${indexOf(positions.length) + 1}. The data of its PHP files cannot be matched to them.`
		);
	} else if (filled.length) {
		const { start } = boot.script;
		edits.push({ start, end: start, code: '<?= $skDocument->script ?>' });
		for (const { position } of filled) {
			edits.push({ ...data[indexOf(position)], code: `<?= $skDocument->node(${position}) ?>` });
		}
		const replaced = filled.map(({ position }) => indexOf(position));
		edits.push(
			...findUnusedChunks(
				html,
				data.filter((_, i) => !replaced.includes(i))
			)
		);
		const end = html.toLowerCase().lastIndexOf('</body>');
		const at = end < 0 ? html.length : end;
		edits.push({ start: at, end: at, code: '<?php $skDocument->finish() ?>' });
	}
	if (form) edits.push({ ...form, code: '<?= $skDocument->form ?>' });
	if (error) edits.push({ start: error.end, end: error.end, code: '<?= $skDocument->status ?>' });
	return edits;
}

/** Turn a page that SvelteKit rendered at build time into PHP. */
export async function writeRenderedPage(
	site: Site,
	{ folder, file, slash }: { folder: string; file: string; slash: boolean },
	route: PageRoute
) {
	const source = path.join(site.out, file);
	const html = await readFile(source, 'utf8');
	await rm(source);

	const boot = findBoot(html);
	const page = planPage(site, route.id);
	const edits: Edit[] = [];
	if (site.relative && !slash && folder) edits.push(...anchorRelativeAddresses(html, boot, folder));

	if (page.files.length) {
		edits.push(...fillPage(site, html, boot, folder, page));
		const { setup, php } = printPage(html, boot, edits);
		const asks = clientAsks(site, route.id, page, await exists(dataFile(site, folder)));
		const open = openPage(site, folder, route.id, page, {
			slash,
			client: boot !== null && asks,
			// The policy of such a page does not allow the scripts that bring deferred values.
			streams: !hasScriptHash(html, boot)
		});
		const lines = [open, '$skDocument = sk_document($skPage);', ...(setup ? [setup] : [])];
		await writeEntry(site, folder, route, joinPhp(lines.join('\n'), php));
		await writeData(site, folder, route.id, page);
		return;
	}

	const { setup, php } = printPage(html, boot, edits);
	const hash = createHash('sha256')
		.update(setup + php)
		.digest('base64url')
		.slice(0, 16);
	const lines = [
		phpRequire(folder, '_runtime/static.php'),
		`sk_static_page('${hash}'${slash ? ', true' : ''});`,
		...(setup ? [setup] : [])
	];
	await writeEntry(site, folder, route, joinPhp(lines.join('\n'), php));
}

/** Write the entry of a page that SvelteKit could not render at build time. The client does it. */
export async function writeShellPage(
	site: Site,
	folder: string,
	route: PageRoute,
	{ slash = false } = {}
) {
	const page = planPage(site, route.id);
	const lines: string[] = [];
	if (site.mode === 'js-ssr') {
		lines.push(phpRequire(folder, '_runtime/proxy.php'), `sk_proxy(${phpValue(site.base)});`);
	} else {
		site.needsShell = true;
		if (page.files.length) {
			const client = clientAsks(site, route.id, page, hasServerScript(site, route.id));
			const options = { slash, client, isShell: true };
			lines.push(openPage(site, folder, route.id, page, options), 'sk_document($skPage);');
			await writeData(site, folder, route.id, page);
		} else {
			lines.push(
				phpRequire(folder, '_runtime/static.php'),
				`sk_static_page(null${slash ? ', true' : ''});`
			);
		}
		lines.push(phpRequire(folder, '_runtime/shell.php', false));
	}
	await writeEntry(site, folder, route, `<?php\n${lines.join('\n')}\n`);
}

/** Write the page that only starts the client. */
export function convertShell(site: Site, html: string): string {
	const boot = findBoot(html);
	const edits = isMoved(site) ? moveToRuntimeBase(html, boot, site.builtBase, site.appDir) : [];
	const { setup, php } = printPage(html, boot, edits);
	return setup ? joinPhp(setup, php) : php;
}

/** Write a redirect that SvelteKit found while it rendered the site. */
export async function writeRedirect(
	site: Site,
	folder: string,
	{ status, location }: { status: number; location: string }
) {
	const moves =
		isMoved(site) &&
		(location + '/').startsWith(site.builtBase + '/') &&
		!location.startsWith('//');
	const lines = moves
		? [
				phpRequire(folder, '_runtime/compat.php'),
				`sk_mount(${phpValue(site.base)}, ${depthOf(folder)});`,
				`header('Location: ' . SK_BASE_PATH . ${phpValue(location.slice(site.builtBase.length))}, true, ${status});`
			]
		: [`header(${phpValue('Location: ' + location)}, true, ${status});`];
	await writeOutput(site, path.join(folder, 'index.php'), `<?php\n${lines.join('\n')}\n`);
	for (const file of [`${folder}.html`, path.join(folder, 'index.html')]) {
		await rm(path.join(site.out, file), { force: true });
	}
	site.entries.add(folder);
}

/** The folder of an address of the built site, which begins with the base path. */
export function folderOfAddress(site: Site, address: string) {
	const isInside = address === site.builtBase || address.startsWith(site.builtBase + '/');
	return folderOf(isInside ? address.slice(site.builtBase.length) : address);
}
