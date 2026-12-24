import path from 'node:path';
import { fileURLToPath } from 'node:url';
import glob from 'tiny-glob';
import { readFile, writeFile, rename, stat, readdir } from 'node:fs/promises';
import {
	posixify,
	stripLeadingSlash,
	fnPrefixForServerFile,
	phpRelToRootFromNav,
	phpArrayString
} from './utils/paths.js';
import { normalizePhpHandlerSource } from './utils/php-handlers.js';
import {
	findRouteForNavPath,
	matchingRoutes,
	buildLayoutChainCandidates,
	compilePhpRouteMatcher,
	generateRouteManifest,
	pageDataFolders,
	readTrailingSlashFromRoute
} from './utils/routing.js';
import {
	buildPageModule,
	buildPageModules,
	canShareLayout,
	type ModuleInput
} from './runtime/page-module.js';
import { rewriteInlineData } from './utils/html.js';
import { createPrerenderProof } from './utils/prerender-route.js';
import { cleanBuildDirectory, exists } from './utils/fs.js';
import {
	getBridgeRuntime,
	getDataPhp,
	getActionPhp,
	getMinimalBootstrapPhp,
	getApiPhp,
	getSharedApiPhp,
	getMissingActionPhp,
	getRouterPhp,
	getFooterPhp
} from './runtime/php-templates.js';
import { getNodeHandlerMjs, getPhpProxy, getStandaloneApiPhp } from './runtime/js-ssr-templates.js';
import { getHtaccess } from './runtime/htaccess-templates.js';
import type { AdapterMode, AdapterOptions } from './types.js';
import type { Adapter } from '@sveltejs/kit';
import { normalizeBuilder } from './utils/builder.js';
import { canOmitPageBridges, getBridgeFreePageGuard } from './utils/bridges.js';
import {
	normalizeAdapterOptions,
	normalizeBasePathOption,
	resolveContainedOutputPath
} from './utils/options.js';
import {
	REMOTE_FUNCTIONS_ALPHA_POLICY_MARKER,
	assertRemoteFunctionsUnsupported,
	assertSafeBuildTarget,
	resolveBuildIdentityContract,
	validateReservedRouteIds,
	verifyBuildIdentityContract
} from './utils/guards.js';
import type { ResolvedBuildIdentityContract } from './utils/guards.js';

const ADAPTER_VERSION = '1.1.0-alpha.7';

function buildStamp(
	mode: AdapterMode,
	basePath: string,
	buildIdentity: ResolvedBuildIdentityContract | null
) {
	return {
		mode,
		basePath: basePath || '',
		adapterVersion: ADAPTER_VERSION,
		publicSiteId: process.env.PUBLIC_SITE_ID ?? null,
		publicSiteUrl: process.env.PUBLIC_SITE_URL ?? null,
		buildIdentity: buildIdentity
			? {
					name: buildIdentity.name,
					requiredMarkers: buildIdentity.required,
					forbiddenMarkers: buildIdentity.forbidden,
					extensions: buildIdentity.extensions
				}
			: null,
		builtAt: new Date().toISOString()
	};
}

export type { AdapterMode, AdapterOptions, BuildIdentityContract } from './types.js';

export default function sveltekitPhpAdapter(options: AdapterOptions = {}): Adapter {
	const normalizedOptions = normalizeAdapterOptions(options);
	const {
		ssr = true,
		out = './build',
		assets = './build',
		precompress = false,
		omitUnusedBridges = 'auto',
		precomputeHydration = true,
		fallback,
		strict = true,
		baseMode,
		basePath: configuredBasePathOption
	} = normalizedOptions;
	const mode: AdapterMode = normalizedOptions.mode;
	const debugEnabled = process.env.ADAPTER_DEBUG === 'true' || process.env.SK_DEBUG === 'true';
	const buildIdentity = resolveBuildIdentityContract(normalizedOptions.buildIdentity);

	return {
		name: 'sveltekit-php',
		supports: {
			read: () => {
				if (mode === 'js-ssr') return true;
				throw new Error(
					'sveltekit-php: $app/server read is not supported in php-static production runtime. Use js-ssr for dynamic server reads, or prerender/copy the asset into public static output.'
				);
			},
			instrumentation: () => {
				if (mode === 'js-ssr') return true;
				throw new Error(
					'sveltekit-php: instrumentation.server.js is not supported in php-static production runtime. Use js-ssr for JavaScript server instrumentation.'
				);
			}
		},
		async emulate() {
			return {
				async platform({ prerender }: { config?: unknown; prerender?: unknown } = {}) {
					return {
						php: {
							adapter: 'sveltekit-php',
							adapterVersion: ADAPTER_VERSION,
							mode,
							ssr,
							prerendering: Boolean(prerender),
							output: {
								out,
								assets,
								fallback:
									fallback === false ? false : typeof fallback === 'string' ? fallback : '200.html',
								precompress,
								strict,
								baseMode
							},
							paths: {
								base: configuredBasePathOption ?? ''
							},
							runtime: {
								documentSsr: mode === 'js-ssr',
								phpStaticClientFallback: mode === 'php-static',
								phpHandlers: true,
								actionHandlers: true,
								endpointHandlers: true,
								javascriptSidecar: mode === 'js-ssr',
								nativeHostRuntime: false
							},
							remoteFunctions: {
								supported: false,
								policy: 'unsupported-alpha',
								marker: REMOTE_FUNCTIONS_ALPHA_POLICY_MARKER,
								generatedHttpEndpointSupport: false
							},
							buildIdentity: {
								configured: Boolean(buildIdentity)
							}
						}
					};
				}
			};
		},
		async adapt(kitBuilder) {
			const builder = normalizeBuilder(kitBuilder);
			const debug = (...args: unknown[]) => {
				if (debugEnabled) process.stdout.write(`${args.map(String).join(' ')}\n`);
			};
			const debugMinor = (message: string) => {
				if (debugEnabled) builder.log.minor(message);
			};
			if (debugEnabled) {
				await writeFile('adapter_debug.log', JSON.stringify(options, null, 2));
			}
			const isUrlLike = (value: string) => /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(value);
			const assetsIsUrl = isUrlLike(assets);
			const outDir = path.resolve(out);
			const assetsDir = assetsIsUrl ? outDir : path.resolve(assets);
			const privateServerDir = `${outDir}-server`;
			const tmpDir = builder.getBuildDirectory('sveltekit-php');
			const configuredBasePath =
				normalizeBasePathOption(configuredBasePathOption ?? builder.config.kit.paths.base ?? '') ??
				'';
			const basePath = baseMode === 'fixed' ? configuredBasePath : '';
			const routesBasePath = path.resolve(builder.config.kit.files.routes);
			const trailingSlash = (await readTrailingSlashFromRoute('/', routesBasePath)) ?? 'ignore';
			debug(`DEBUG: trailingSlash from root route: ${trailingSlash}`);
			const buildTimeBase = configuredBasePath;
			const compatCandidates = [
				fileURLToPath(new URL('./runtime/php-compat.php', import.meta.url)),
				fileURLToPath(new URL('./src/runtime/php-compat.php', import.meta.url))
			];
			const compatSource = (await exists(compatCandidates[0]))
				? compatCandidates[0]
				: compatCandidates[1];
			const compatPhp = await readFile(compatSource, 'utf8');
			const isDevProxyServerFile = async (abs: string) => {
				const code = await readFile(abs, 'utf8');
				return code.includes('getPhpData') && code.includes('php-dev');
			};
			const isFile = async (abs: string) => {
				try {
					return (await stat(abs)).isFile();
				} catch {
					return false;
				}
			};

			builder.log.minor(`Adapting for mode: ${mode}`);
			if (omitUnusedBridges === true && (mode !== 'php-static' || baseMode !== 'fixed' || !ssr)) {
				builder.log.warn(
					'omitUnusedBridges retains bridges outside php-static with fixed baseMode and ssr enabled.'
				);
			}
			let emittedPageBridges = false;
			let emittedInlinePage = false;
			let emittedApi = false;
			async function emitRuntime() {
				const modules: Record<string, string> = emittedPageBridges
					? getBridgeRuntime(emittedInlinePage)
					: {};
				if (emittedApi) modules['api.php'] = getSharedApiPhp();
				for (const [filename, source] of Object.entries(modules)) {
					await writeFile(path.join(outDir, '_runtime', filename), source, 'utf8');
				}
			}
			builder.log.minor('Cleaning output/temp');
			await assertRemoteFunctionsUnsupported(builder);
			validateReservedRouteIds(builder.routes, strict, builder);

			assertSafeBuildTarget(outDir, 'out', builder.config.kit.files.routes);
			if (!assetsIsUrl) assertSafeBuildTarget(assetsDir, 'assets', builder.config.kit.files.routes);
			assertSafeBuildTarget(tmpDir, 'tmp', builder.config.kit.files.routes);
			if (mode === 'js-ssr') {
				assertSafeBuildTarget(privateServerDir, 'private server', builder.config.kit.files.routes);
				if (!assetsIsUrl) {
					const overlaps = (parent: string, child: string) => {
						const rel = path.relative(parent, child);
						return (
							rel === '' ||
							(!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))
						);
					};
					if (overlaps(assetsDir, privateServerDir) || overlaps(privateServerDir, assetsDir)) {
						throw new Error('sveltekit-php: private server output must not overlap public assets');
					}
				}
				if (await exists(privateServerDir)) {
					const entries = await readdir(privateServerDir);
					if (entries.length > 0 && !entries.includes('.sveltekit-php-server')) {
						throw new Error('sveltekit-php: refusing to clean an unowned private server directory');
					}
				}
			}

			const clean = (dir: string) =>
				cleanBuildDirectory(dir, { strict, warn: (message) => builder.log.warn(message) });

			await clean(outDir);
			if (!assetsIsUrl && assetsDir !== outDir) await clean(assetsDir);
			await clean(tmpDir);
			if (mode === 'js-ssr') await clean(privateServerDir);

			builder.mkdirp(outDir);
			if (!assetsIsUrl && assetsDir !== outDir) builder.mkdirp(assetsDir);
			builder.mkdirp(tmpDir);

			// 1) Client assets (Common)
			builder.log.minor('Writing client assets');
			builder.writeClient(assetsDir);

			// In js-ssr mode, if assetsDir != outDir, we still need client assets in outDir
			// because the PHP entrypoint (or Apache) serves them from there.
			if (mode === 'js-ssr' && assetsDir !== outDir) {
				builder.log.minor('Copying client assets to outDir for js-ssr');
				builder.writeClient(outDir);
			}

			// 2) Prerendered output (Common, but optional for js-ssr)
			builder.log.minor('Prerendering pages');
			const prerenderedRoot = path.join(tmpDir, 'prerendered');
			builder.mkdirp(prerenderedRoot);
			builder.writePrerendered(prerenderedRoot);

			if (fallback) {
				const fallbackFile = typeof fallback === 'string' ? fallback : '200.html';
				builder.log.minor(`Generating fallback page: ${fallbackFile}`);
				const fallbackSrc = resolveContainedOutputPath(
					prerenderedRoot,
					fallbackFile,
					'fallback source'
				);
				builder.mkdirp(path.dirname(fallbackSrc));
				await builder.generateFallback(fallbackSrc);

				// Manually copy fallback file to outDir as it might not be in builder.prerendered.pages
				const fallbackDest = resolveContainedOutputPath(
					outDir,
					fallbackFile,
					'fallback destination'
				);
				await builder.copy(fallbackSrc, fallbackDest);
			}

			// Helper function to normalize server file paths
			const normalizeServerRel = (rel: string) => {
				if (rel.endsWith('/+page.server@.php'))
					return rel.replace('/+page.server@.php', '/+page@.server.php');
				if (rel.endsWith('/+layout.server@.php'))
					return rel.replace('/+layout.server@.php', '/+layout@.server.php');
				return rel;
			};

			// Discover all server files (for both modes)
			const routesBaseFs = path.resolve(builder.config.kit.files.routes);
			const routesBasePosix = posixify(routesBaseFs);

			// Discover PHP server files
			const phpServerFilesAll = await glob('**/+*.server.php', {
				cwd: routesBaseFs,
				absolute: true
			});
			const phpEndpointFilesAll = await glob('**/+server.php', {
				cwd: routesBaseFs,
				absolute: true
			});
			const allPhpRel = new Set(
				[...phpServerFilesAll, ...phpEndpointFilesAll].map(posixify).map((abs) => {
					const rel = abs.startsWith(routesBasePosix) ? abs.slice(routesBasePosix.length) : abs;
					return rel.startsWith('/') ? rel : '/' + rel;
				})
			);

			// Create normalized relative paths for all PHP server files (used by both modes)
			const allServerRelPosix = new Set(
				[...phpServerFilesAll, ...phpEndpointFilesAll].map(posixify).map((abs) => {
					const rel = abs.startsWith(routesBasePosix) ? abs.slice(routesBasePosix.length) : abs;
					return normalizeServerRel(rel.startsWith('/') ? rel : '/' + rel);
				})
			);

			// Map: "/foo/+page.server.php" -> "/_protected/foo_page.php"
			const protectedMap = new Map<string, string>();
			const fnPrefixMap = new Map<string, string>();

			for (const rel of allServerRelPosix) {
				const prefix = fnPrefixForServerFile(rel);
				fnPrefixMap.set(rel, prefix);

				const protectedRel =
					'/_protected/' +
					rel
						.replace(/^\//, '')
						.replace(/\//g, '__')
						.replace(/\+layout\.server\.php$/i, '_layout.php')
						.replace(/\+page\.server\.php$/i, '_page.php')
						.replace(/\+server\.php$/i, '_server.php')
						.replace(/\.server\.php$/i, '.php');

				protectedMap.set(rel, protectedRel);
			}

			// Track which server files are used (for both modes)
			const usedServerFiles = new Set<string>();

			// Discover JS/TS server files
			debugMinor(`DEBUG: Searching for JS/TS files in: ${routesBaseFs}`);
			const tsServerFiles = await glob('**/+*.server.{js,ts}', {
				cwd: routesBaseFs,
				absolute: true
			});
			const tsEndpointFiles = await glob('**/+server.{js,ts}', {
				cwd: routesBaseFs,
				absolute: true
			});
			const allServerTsJsFs = [...tsServerFiles, ...tsEndpointFiles];

			// Debug: Log what JS/TS server files were discovered
			debugMinor(`DEBUG: Found ${tsServerFiles.length} +*.server.{js,ts} files`);
			debugMinor(`DEBUG: Found ${tsEndpointFiles.length} +server.{js,ts} files`);
			debugMinor(`DEBUG: Total allServerTsJsFs files: ${allServerTsJsFs.length}`);
			allServerTsJsFs.forEach((file) => {
				debugMinor(`DEBUG: Discovered JS/TS file: ${file}`);
			});

			// Create normalized relative paths for all JS/TS server files (used by both modes)
			const allServerTsJsRel = new Set(
				allServerTsJsFs.map(posixify).map((abs) => {
					const rel = abs.startsWith(routesBasePosix) ? abs.slice(routesBasePosix.length) : abs;
					return normalizeServerRel(rel.startsWith('/') ? rel : '/' + rel);
				})
			);

			// Add JS/TS server files to the maps
			for (const rel of allServerTsJsRel) {
				const prefix = fnPrefixForServerFile(rel);
				fnPrefixMap.set(rel, prefix);

				const protectedRel =
					'/_protected/' +
					rel
						.replace(/^\//, '')
						.replace(/\//g, '__')
						.replace(/\+layout\.server\.(js|ts)$/i, '_layout.php')
						.replace(/\+page\.server\.(js|ts)$/i, '_page.php')
						.replace(/\+server\.(js|ts)$/i, '_server.php');

				protectedMap.set(rel, protectedRel);
			}

			// Conflict Resolution:
			// Identify valid PHP and TS/JS server modules, resolving conflicts based on mode.
			// 1. Identify valid TS/JS files (excluding dev proxies)
			const validTsFiles = new Set<string>();
			for (const abs of allServerTsJsFs) {
				if (await isDevProxyServerFile(abs)) continue;
				const rel = posixify(abs);
				const sliced = rel.startsWith(routesBasePosix) ? rel.slice(routesBasePosix.length) : rel;
				const normalized = normalizeServerRel(sliced.startsWith('/') ? sliced : '/' + sliced);
				validTsFiles.add(normalized);
			}

			// 2. Map routes to files
			const serverKey = (rel: string) => {
				const normalized = normalizeServerRel(rel);
				const lastSlash = normalized.lastIndexOf('/');
				const dir = lastSlash === -1 ? '' : normalized.slice(0, lastSlash);
				const file = lastSlash === -1 ? normalized : normalized.slice(lastSlash + 1);
				let kind = 'server';
				if (file.startsWith('+page')) kind = 'page';
				if (file.startsWith('+layout')) kind = 'layout';
				return `${dir}:${kind}`;
			};

			const conflicts: string[] = [];
			const phpMap = new Map<string, string[]>();
			for (const rel of allPhpRel) {
				const key = serverKey(rel);
				const list = phpMap.get(key);
				if (!list) {
					phpMap.set(key, [rel]);
				} else {
					list.push(rel);
				}
			}

			const tsMap = new Map<string, string[]>();
			for (const rel of validTsFiles) {
				const key = serverKey(rel);
				const list = tsMap.get(key);
				if (!list) {
					tsMap.set(key, [rel]);
				} else {
					list.push(rel);
				}
			}

			const effectivePhpFiles = new Set<string>();
			const effectiveTsFiles = new Set<string>();
			const allKeys = new Set([...phpMap.keys(), ...tsMap.keys()]);

			for (const key of allKeys) {
				const phps = phpMap.get(key) || [];
				const tss = tsMap.get(key) || [];

				if (phps.length > 1) {
					conflicts.push(`Multiple PHP modules for ${key}: ${phps.join(', ')}`);
				}
				if (tss.length > 1) {
					conflicts.push(`Multiple TS/JS modules for ${key}: ${tss.join(', ')}`);
				}

				if (phps.length > 0 && tss.length > 0) {
					if (mode === 'php-static') {
						effectivePhpFiles.add(phps[0]);
						builder.log.minor(
							`Mode ${mode}: Precedence -> Using PHP (${phps[0]}) for ${key}, ignoring TS/JS (${tss[0]})`
						);
					} else if (mode === 'js-ssr') {
						effectiveTsFiles.add(tss[0]);
						builder.log.minor(
							`Mode ${mode}: Precedence -> Using TS/JS (${tss[0]}) for ${key}, ignoring PHP (${phps[0]})`
						);
					} else {
						conflicts.push(`${phps[0]} <-> ${tss[0]}`);
					}
				} else if (phps.length > 0) {
					effectivePhpFiles.add(phps[0]);
				} else if (tss.length > 0) {
					effectiveTsFiles.add(tss[0]);
				}
			}

			if (conflicts.length) {
				const prefix = path.relative('.', builder.config.kit.files.routes);
				const errorLines = [
					'Conflicting PHP and TS/JS server modules detected:',
					...conflicts.map((c) => '- ' + path.posix.join(prefix, c))
				];
				if (strict) {
					builder.log.error(errorLines.join('\n'));
					throw new Error('Conflicting server modules detected');
				} else {
					builder.log.warn(errorLines.join('\n'));
					builder.log.warn('Continuing because strict mode is disabled.');
				}
			}

			const normalizedPhpSourceCache = new Map<string, string>();
			for (const rel of effectivePhpFiles) {
				const normalized = normalizeServerRel(rel);
				const prefix = fnPrefixMap.get(normalized);
				if (!prefix) {
					throw new Error(`Missing PHP handler prefix for ${normalized}`);
				}

				const absFs = path.join(routesBaseFs, stripLeadingSlash(rel));
				const src = await readFile(absFs, 'utf8');
				const normalizedSource = normalizePhpHandlerSource(src, normalized, prefix);
				normalizedPhpSourceCache.set(normalized, normalizedSource);
			}

			// JS/TS server files will be processed after maps are created

			// JS/TS server files will be added to maps after they are discovered

			// Helper: build deps for a route
			const layoutsWithoutPosition = new Set<string>();
			async function getRouteDeps(routeIdPosix: string) {
				const chain = buildLayoutChainCandidates(routeIdPosix); // ["(app)/dashboard", "(app)", ""]
				const activeSegments: string[] = [];
				let stop = false;

				// Walk Leaf -> Root to determine active hierarchy
				for (const seg of chain) {
					activeSegments.push(seg);

					const base = seg ? '/' + seg : '';
					const rid = stripLeadingSlash(seg);

					// Check for reset files (server files)
					// Note: Ideally we check .svelte too, but we only indexed .server.php
					// We'll rely on server files for now.

					const isPage = seg === chain[0];
					if (isPage) {
						// Check +page@.server.php
						const pageResetA = '/' + (rid ? rid + '/' : '') + '+page@.server.php';
						const pageResetB = '/' + (rid ? rid + '/' : '') + '+page.server@.php';
						if (allServerRelPosix.has(pageResetA) || allServerRelPosix.has(pageResetB)) {
							stop = true;
						}
					} else {
						// Check +layout@.server.php
						const layoutResetA = base + '/+layout@.server.php';
						const layoutResetB = base + '/+layout.server@.php';
						if (allServerRelPosix.has(layoutResetA) || allServerRelPosix.has(layoutResetB)) {
							stop = true;
						}
					}

					if (stop) break;
				}

				const hierarchy = activeSegments.reverse(); // Root -> Leaf
				const files: string[] = [];
				const loadMapItems: { index: number | 'PAGE'; fn: string }[] = [];
				const folders = await pageDataFolders(routeIdPosix, routesBaseFs);

				hierarchy.forEach((seg, i) => {
					const base = seg ? '/' + seg : '';
					const rid = stripLeadingSlash(seg);
					const isLast = i === hierarchy.length - 1;

					// Check Layout
					const layoutCandidates = [
						base + '/+layout.server.php',
						base + '/+layout@.server.php',
						base + '/+layout.server@.php'
					];
					const layoutFound = layoutCandidates.find((c) => allServerRelPosix.has(c));
					if (layoutFound) {
						files.push(layoutFound);
						const prefix = fnPrefixMap.get(layoutFound);
						if (prefix) {
							const position = folders.findIndex((f) => f.folder === seg && !f.empty);
							loadMapItems.push({ index: position, fn: prefix + '_load' });
							if (
								mode === 'php-static' &&
								position < 0 &&
								!layoutsWithoutPosition.has(layoutFound)
							) {
								layoutsWithoutPosition.add(layoutFound);
								builder.log.warn(
									`${layoutFound} runs, but the browser does not receive its data: SvelteKit has no layout in that folder. Add a +layout.svelte or +layout.server.js next to it, or read the data through parentdata.`
								);
							}
						}
					}

					// Check Page (only if last segment)
					if (isLast) {
						const pageCandidates = [
							'/' + (rid ? rid + '/' : '') + '+page.server.php',
							'/' + (rid ? rid + '/' : '') + '+page@.server.php',
							'/' + (rid ? rid + '/' : '') + '+page.server@.php'
						];
						const pageFound = pageCandidates.find((c) => allServerRelPosix.has(c));
						if (pageFound) {
							files.push(pageFound);
							const prefix = fnPrefixMap.get(pageFound);
							if (prefix) {
								loadMapItems.push({ index: 'PAGE', fn: prefix + '_load' });
							}
						}
					}
				});

				return {
					files,
					loadMapItems,
					nodeCount: folders.length + 1,
					gaps: folders.flatMap((f, i) => (f.empty ? [i] : []))
				};
			}
			// The key is the position in the page's data. A load without one still needs a key of its own:
			// it may guard the pages below, and PHP would silently drop the first of two equal keys.
			const loadMapPhp = (items: { index: number | 'PAGE'; fn: string }[], nodeCount: number) => {
				const page = nodeCount - 1;
				const keys = items.map(({ index }, i) =>
					index === 'PAGE' ? page : index >= 0 && index < page ? index : `none${i}`
				);
				return `[${items.map(({ fn }, i) => `'${keys[i]}' => '${fn}'`).join(', ')}]`;
			};

			// Kit includes HTML +server responses in prerendered.pages as well as documents.
			// Preserve endpoint bytes and avoid generating PHP stubs that shadow them under a base.
			const prerenderedEndpointRoutes = new Set<string>();
			const isEndpointOnlyRoute = async (route: ReturnType<typeof findRouteForNavPath>) => {
				if (!route) return false;
				const metadata = route as typeof route & {
					page?: { methods?: string[] };
					api?: { methods?: string[] };
				};
				if (Array.isArray(metadata.page?.methods) && Array.isArray(metadata.api?.methods)) {
					return metadata.page.methods.length === 0 && metadata.api.methods.length > 0;
				}
				// Older/reduced builders may omit method metadata. Use the configured route tree,
				// retaining every route with a page module regardless of its component extension.
				const routeDir = path.join(routesBaseFs, stripLeadingSlash(route.id));
				const entries = await readdir(routeDir).catch(() => [] as string[]);
				return (
					entries.some((file) => /^\+server\.(?:[jt]s|php)$/.test(file)) &&
					!entries.some((file) => /^\+page(?:@[^.]*)?\./.test(file))
				);
			};
			const localPrerenderPath = (navPath: string) =>
				buildTimeBase && (navPath === buildTimeBase || navPath.startsWith(buildTimeBase + '/'))
					? navPath.slice(buildTimeBase.length) || '/'
					: navPath;
			const prerenderedAssets = (
				builder.prerendered as typeof builder.prerendered & {
					assets?: Map<string, { type: string }>;
				}
			).assets;
			for (const [navPath] of prerenderedAssets ?? []) {
				const localPath = localPrerenderPath(navPath);
				const route = findRouteForNavPath(builder, localPath);
				if (
					route &&
					(await isEndpointOnlyRoute(route)) &&
					(await isFile(path.join(prerenderedRoot, stripLeadingSlash(localPath))))
				) {
					prerenderedEndpointRoutes.add(route.id);
				}
			}

			const confirmPrerender = createPrerenderProof(builder);
			const pending: Array<{ targetDir: string; navPath: string; input: ModuleInput }> = [];
			const runtimeDir = path.join(prerenderedRoot, '_runtime');
			const emittedLayouts = new Set<string>();
			async function emitModule(
				targetDir: string,
				navPath: string,
				page: ReturnType<typeof buildPageModule>
			) {
				builder.mkdirp(runtimeDir);
				if (page.layout && !emittedLayouts.has(page.layout.filename)) {
					await writeFile(path.join(runtimeDir, page.layout.filename), page.layout.source, 'utf8');
					emittedLayouts.add(page.layout.filename);
				}
				await writeFile(path.join(runtimeDir, page.filename), page.source, 'utf8');
				await writeFile(path.join(targetDir, '__data.php'), page.dataEntry, 'utf8');
				if (page.precomputed) builder.log.minor('Precomputed static hydration: ' + navPath);
			}

			// 4) For each prerendered page, generate runtime files + convert HTML->PHP
			for (const [navPathRaw, filePath] of builder.prerendered.pages) {
				const navPath = navPathRaw; // e.g. "/about/"
				builder.log.minor('Preparing PHP route: ' + navPath);
				debug(`DEBUG: Processing prerendered route: ${navPath}`);

				// Adjust navPath for route matching if base path is present.
				const routePath = localPrerenderPath(navPath);

				const route = findRouteForNavPath(builder, routePath);
				const routeId = route?.id ?? routePath; // fallback: best-effort
				if (await isEndpointOnlyRoute(route)) {
					prerenderedEndpointRoutes.add(routeId);
					builder.log.minor('Preserving prerendered endpoint: ' + navPath);
					continue;
				}

				// DEBUG: Inspect route object for SSR flag
				if (navPath.includes('matrix')) {
					debug(`DEBUG: Route for ${navPath}:`, JSON.stringify(route, null, 2));
					const routeConfig =
						route && typeof route === 'object' && 'config' in route
							? (route as { config?: unknown }).config
							: undefined;
					debug(`DEBUG: Route config for ${navPath}:`, JSON.stringify(routeConfig, null, 2));
				}

				const { phpRegex: routeRegex, phpMap: routeParamMapPhp } = compilePhpRouteMatcher(routeId);

				const routeDeps = await getRouteDeps(routeId);
				const { files: deps, loadMapItems } = routeDeps;
				for (const d of deps) usedServerFiles.add(d);

				// Find the directory where the page was written
				const htmlFs = path.join(prerenderedRoot, filePath.file);
				const htmlDir = path.dirname(htmlFs);
				const htmlBasename = path.basename(htmlFs);

				if (!/\.(html|php)$/i.test(htmlBasename)) {
					debug(`DEBUG: Skipping non-page prerendered output: ${filePath.file}`);
					continue;
				}

				// Directory-form normalization:
				// If the file is NOT index.html (e.g. about.html), treat it as about/index.php
				// So targetDir becomes htmlDir/about
				const isIndex = htmlBasename === 'index.html' || htmlBasename === 'index.php';

				// Determine fallback filename to skip normalization
				let fallbackFile = '200.html';
				if (typeof fallback === 'string' && fallback) fallbackFile = fallback;
				const isFallback = htmlBasename === fallbackFile;

				if (isFallback) {
					// For fallback file, we just copy it to outDir
					const fallbackDest = path.join(outDir, htmlBasename);
					// We might want to inject base href though?
					// Usually fallback is used for SPA, so it should have correct base refs.
					// But if we are in auto mode, we might want to patch it.
					// For now, let's just copy it as is, or process it minimally.
					// If we continue, it will be processed as a route, which might be overkill or wrong.
					// But if we skip it, we MUST copy it.
					await builder.copy(htmlFs, fallbackDest);
					continue;
				}

				let targetDir = htmlDir;
				let targetHtmlFs = htmlFs;
				let requirePrefix = '';

				if (!isIndex && !isFallback) {
					const name = htmlBasename.replace(/\.(html|php)$/i, '');
					targetDir = path.join(htmlDir, name);
					targetHtmlFs = path.join(targetDir, 'index.html'); // We will rename to .php later
					// requirePrefix is now empty because we are inside the directory
					requirePrefix = '';
				}

				// Ensure target directory exists
				builder.mkdirp(targetDir);

				// Check if HTML file exists before processing
				if (!(await exists(htmlFs))) {
					builder.log.warn('HTML file not found: ' + htmlFs + '. Skipping route.');
					continue;
				}

				if (mode === 'js-ssr') {
					if (htmlFs !== targetHtmlFs) {
						await builder.copy(htmlFs, targetHtmlFs);
					}
					continue;
				}

				// Locate __data.json template near the HTML.
				// Search strategy:
				// 1. Exact navigation path, accounting for base paths stripped from Kit output
				// 2. Child directory if HTML is named (e.g. about.html -> about/__data.json)
				// 3. Sibling of the HTML file for index/custom directory layouts

				const candidates = [
					path.join(prerenderedRoot, stripLeadingSlash(localPrerenderPath(navPath)), '__data.json'),
					path.join(prerenderedRoot, stripLeadingSlash(navPath), '__data.json')
				];

				// If htmlFs is like "about.html", try "about/__data.json"
				if (!htmlFs.endsWith('index.html') && htmlFs.endsWith('.html')) {
					const baseName = path.basename(htmlFs, '.html');
					candidates.push(path.join(htmlDir, baseName, '__data.json'));
				}
				candidates.push(path.join(htmlDir, '__data.json'));

				let html = await readFile(htmlFs, 'utf8');
				const injectBaseHref = (html: string, basePath: string) => {
					if (baseMode === 'auto') {
						// Remove existing base tag if present to allow PHP injection
						html = html.replace(/<base\s[^>]*>/i, '');
					}

					if (/<base\s/i.test(html)) return html;

					if (baseMode === 'auto') {
						// For auto mode, inject PHP-based base tag
						const phpHref = '<?php echo htmlspecialchars(sk_base_href(), ENT_QUOTES); ?>';
						return html.replace(/<head(\s[^>]*)?>/i, (m) => `${m}\n  <base href="${phpHref}">`);
					} else {
						// For fixed mode, use static base path
						if (!basePath) return html;
						const href = basePath.replace(/\/$/, '') + '/';
						return html.replace(/<head(\s[^>]*)?>/i, (m) => `${m}\n  <base href="${href}">`);
					}
				};

				const rewriteAssetUrls = (html: string) => {
					if (baseMode === 'auto') {
						// For auto mode, rewrite /_app asset URLs to use base-aware PHP
						const phpBaseHref = '<?php echo htmlspecialchars(sk_base_href(), ENT_QUOTES); ?>';

						if (buildTimeBase && buildTimeBase !== '/') {
							const basePattern = buildTimeBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

							const regex = new RegExp(`\\s(src|href)=(["'])${basePattern}/_app/`, 'g');
							html = html.replace(regex, (match, attr, quote) => {
								return ` ${attr}=${quote}${phpBaseHref}_app/`;
							});
						}

						// Also handle standard relative/root paths (fallback or if base wasn't applied)
						html = html.replace(/\s(src|href)="(\/|\.\/)?_app\//g, (match, attr) => {
							return ` ${attr}="${phpBaseHref}_app/`;
						});
						html = html.replace(/\s(src|href)='(\/|\.\/)?_app\//g, (match, attr) => {
							return ` ${attr}='${phpBaseHref}_app/`;
						});
					}
					return html;
				};

				const patchBootConfig = (html: string) => {
					if (baseMode !== 'auto') return html;

					// Patch inline SvelteKit boot config
					return html.replace(/<script[^>]*>([\s\S]*?)<\/script>/g, (match, content) => {
						if (!content.includes('__sveltekit_')) return match;

						let newContent = content;

						// Patch base: "..." -> base: <?php echo json_encode(sk_base_path()); ?>
						newContent = newContent.replace(
							/(["']?)base\1:\s*(["']).*?\2/g,
							(m: string, q1: string) => {
								return `${q1}base${q1}: <?php echo json_encode(sk_base_path()); ?>`;
							}
						);

						// Patch assets: "..." -> assets: <?php echo json_encode(sk_base_path()); ?>
						newContent = newContent.replace(
							/(["']?)assets\1:\s*(["']).*?\2/g,
							(m: string, q1: string) => {
								return `${q1}assets${q1}: <?php echo json_encode(sk_base_path()); ?>`;
							}
						);

						return match.replace(content, newContent);
					});
				};

				html = injectBaseHref(html, basePath);
				html = rewriteAssetUrls(html);
				html = patchBootConfig(html);
				const inlineData = rewriteInlineData(html);
				const inlineMode = inlineData?.mode ?? 'unknown';

				if (
					omitUnusedBridges &&
					mode === 'php-static' &&
					matchingRoutes(builder, routePath).length === 1 &&
					ssr &&
					baseMode === 'fixed' &&
					!html.includes('__sveltekit_') &&
					!(await Promise.all(candidates.map(exists))).some(Boolean) &&
					(await canOmitPageBridges(route, routesBaseFs))
				) {
					// Keep a tiny PHP document for method enforcement, including direct hits.
					// Pages with Kit-emitted data output retain the existing bridge path.
					targetDir = path.join(prerenderedRoot, stripLeadingSlash(navPath));
					builder.mkdirp(targetDir);
					const targetPhp = path.join(targetDir, 'index.php');
					await writeFile(targetPhp, getBridgeFreePageGuard() + html, 'utf8');
					if (htmlFs !== targetPhp) await builder.rimraf(htmlFs);
					builder.log.minor('Omitted unused page bridges: ' + navPath);
					continue;
				}

				let templateJsonFs: string | null = null;
				let templateJson = '{"type":"data","nodes":[]}';
				let nodeCount = 0;

				for (const c of candidates) {
					if (await exists(c)) {
						templateJsonFs = c;
						break;
					}
				}

				if (templateJsonFs) {
					// Case A: SvelteKit generated a __data.json (dynamic/SSR route)
					try {
						templateJson = await readFile(templateJsonFs, 'utf8');
					} catch (e) {
						builder.log.warn(
							`Failed to read ${templateJsonFs} despite existence check: ${e}. Using synthesized template.`
						);
						templateJsonFs = null; // Trigger fallback synthesis
					}
				}

				if (templateJsonFs) {
					try {
						const parsed = JSON.parse(templateJson);
						if (Array.isArray(parsed.nodes)) {
							nodeCount = parsed.nodes.length;
						}
					} catch (e) {
						// Check for streaming JSON (newline delimited)
						if (templateJson.includes('\n')) {
							const firstLine = templateJson.split('\n')[0];
							try {
								const parsed = JSON.parse(firstLine);
								if (Array.isArray(parsed.nodes)) {
									nodeCount = parsed.nodes.length;
									templateJson = firstLine; // Use only the first line as template
									builder.log.minor(
										`Detected streaming JSON for ${templateJsonFs}, using first line as template.`
									);
								}
							} catch (e2) {
								builder.log.warn(`Failed to parse first line of ${templateJsonFs}: ${e2}`);
							}
						} else {
							builder.log.warn(`Failed to parse ${templateJsonFs}: ${e}`);
						}
					}
				} else {
					// Case B: Static route (no __data.json). Synthesize one for the PHP runtime.
					// We need to know how many nodes to put in the array so the runtime doesn't crash.
					// We can parse the "node_ids" from the HTML to infer the count.
					const nodeIdsMatch = html.match(/node_ids\s*:\s*\[([\d,\s]+)\]/);
					if (nodeIdsMatch) {
						const ids = nodeIdsMatch[1].split(',').filter((s) => s.trim() !== '');
						nodeCount = ids.length;
					} else {
						nodeCount = loadMapItems.length ? routeDeps.nodeCount : 2; // Fallback: Layout + Page
					}
					// The HTML leaves out empty positions; __data.json needs them back.
					if (loadMapItems.length && nodeCount + routeDeps.gaps.length === routeDeps.nodeCount) {
						nodeCount = routeDeps.nodeCount;
					}

					// Synthesize a template with null nodes (or minimal objects)
					// User requested: "cleaner and closer to Kit if you synthesize: nodes: [null, null, ...]"
					const nodes = new Array(nodeCount).fill(null);
					const synthTemplate = { type: 'data', nodes };
					templateJson = JSON.stringify(synthTemplate);
				}

				// Fallback: detect node count from HTML if not found in JSON (should not happen if we found JSON)
				if (nodeCount === 0) {
					const nodeIdsMatch = html.match(/node_ids:\s*\[([\d,\s]+)\]/);
					if (nodeIdsMatch) {
						const ids = nodeIdsMatch[1].split(',').filter((s) => s.trim() !== '');
						nodeCount = ids.length;
						// console.log('Detected ' + nodeCount + ' nodes from HTML node_ids for ' + navPath);
					}
				}

				// Final fallback: assume 2 nodes (layout + page) if we still don't know
				if (nodeCount === 0) {
					nodeCount = 2;
				}
				const gaps = nodeCount === routeDeps.nodeCount ? routeDeps.gaps : [];

				// Adjust navPath for filesystem depth calculation if base path is present.
				// We want to preserve the base path structure in the output so that php -S works correctly
				// and relative paths in require_once are correct.
				const fsPath = navPath;

				// Re-calculate targetDir based on full fsPath to ensure files are nested correctly
				// This fixes the issue where SvelteKit strips base path from output files.
				targetDir = path.join(prerenderedRoot, stripLeadingSlash(fsPath));
				builder.mkdirp(targetDir);

				const relToRoot = phpRelToRootFromNav(fsPath);
				const includes = deps
					.map((d) => {
						const protectedRel = protectedMap.get(d);
						return protectedRel
							? "require_once __DIR__ . '/" + relToRoot + protectedRel.replace(/^\//, '') + "';"
							: '';
					})
					.filter(Boolean);

				// Use the load map we generated earlier
				const loadFnsPhp = loadMapPhp(loadMapItems, nodeCount);

				const pageDep = deps.find((d) => d.includes('+page.server'));
				const pagePrefix = pageDep ? fnPrefixMap.get(pageDep) : null;

				// Detect SvelteKit app hash early (needed for streaming Promise glue)
				const appHashMatch = html.match(/__sveltekit_(\w+)/);
				const appHash = appHashMatch ? `__sveltekit_${appHashMatch[1]}` : '__sveltekit_unknown';

				// Generate PHP content
				const dataPhp = getDataPhp(includes, basePath, relToRoot, gaps)
					.replace('PLACEHOLDER_ROUTE_ID', () => phpArrayString(navPath))
					.replace('PLACEHOLDER_TEMPLATE_B64', Buffer.from(templateJson, 'utf8').toString('base64'))
					.replace('PLACEHOLDER_ROUTE_REGEX', routeRegex)
					.replace('PLACEHOLDER_ROUTE_PARAM_MAP', routeParamMapPhp)
					.replace('PLACEHOLDER_LOAD_FNS', loadFnsPhp)
					.replace('PLACEHOLDER_INLINE_MODE', JSON.stringify(inlineMode))
					.replaceAll('PLACEHOLDER_APP_ID', appHash);

				const missingAction =
					mode === 'php-static' &&
					!!omitUnusedBridges &&
					route?.prerender === true &&
					!deps.length &&
					!pagePrefix;
				const staticGet = !!(
					ssr &&
					inlineData &&
					missingAction &&
					baseMode === 'fixed' &&
					inlineMode === 'nodes' &&
					!loadMapItems.length &&
					!gaps.length &&
					!html.includes('<?') &&
					!html.includes('.resolve(') &&
					route &&
					(await confirmPrerender(matchingRoutes(builder, routePath), route, inlineData.nodeIds))
				);
				const precompute =
					staticGet &&
					(typeof precomputeHydration === 'function'
						? precomputeHydration(routePath)
						: precomputeHydration);
				if (typeof precompute !== 'boolean')
					throw new Error('sveltekit-php: precomputeHydration must return a boolean.');
				const actionPhp = missingAction
					? getMissingActionPhp(relToRoot)
					: getActionPhp(includes, navPath, pagePrefix ?? null, relToRoot);

				// Write __data.php and __action.php
				// We always write to targetDir
				const dataDir = targetDir;
				// requirePrefix is always empty now because data is alongside index.php
				requirePrefix = '';

				if (!ssr || !inlineData) await writeFile(path.join(dataDir, '__data.php'), dataPhp, 'utf8');
				await writeFile(path.join(dataDir, '__action.php'), actionPhp, 'utf8');
				emittedPageBridges = true;

				// Patch HTML to PHP
				if (ssr) {
					debug(`DEBUG: SSR is enabled for ${navPath}. Converting HTML to PHP.`);
					// Detect if the page has inline data (meaning it was SSR'd with data)
					if (inlineData) {
						html = inlineData.html;

						html = html.replace(
							/<script>__sveltekit_[A-Za-z0-9_]+\.resolve\([\s\S]*?<\/script>\s*/g,
							''
						);
						emittedInlinePage = true;
						const input = { dataPhp, relToRoot, templateJson, staticGet, precompute };
						let bootstrap = '';
						if (canShareLayout(input)) {
							// Stage the body on disk. Retain only bounded metadata until we know
							// whether a group of pages can profitably share a layout.
							pending.push({ targetDir, navPath, input });
						} else {
							const page = buildPageModule(input);
							await emitModule(targetDir, navPath, page);
							bootstrap = page.bootstrap;
						}
						const footer = getFooterPhp(relToRoot);

						html = bootstrap + html.replace(/<\/body>/i, `${footer}\n</body>`);
					} else {
						// SSR off (or no data): inject minimal bootstrap (actions only), no data embedding
						const bootstrap = getMinimalBootstrapPhp(requirePrefix, relToRoot);
						html = bootstrap + html;
					}

					// The selected payload is in the data entry or its private metadata module.
					// Only consume the generated staging file, never a source file.
					if (templateJsonFs) await builder.rimraf(templateJsonFs);

					// Write to target location as index.php
					const targetPhp = path.join(targetDir, 'index.php');
					debug(`DEBUG: Writing converted PHP to ${targetPhp}`);
					await writeFile(targetPhp, html, 'utf8');

					// Remove the original HTML file
					if (await exists(htmlFs)) {
						debug(`DEBUG: Removing original HTML ${htmlFs}`);
						// For index.html -> index.php, we delete index.html
						// For about.html -> about/index.php, we delete about.html
						// Use fs.unlink (via rimraf or just unlink if available, but rimraf is safe)
						// builder.rimraf handles files too usually.
						// But let's use node fs for safety if rimraf is directory-focused?
						// builder.rimraf is likely standard rimraf.
						await builder.rimraf(htmlFs);
					}
				} else {
					// Fallback for SPA mode (ssr=false):
					// Move/Rename to index.php in target dir
					const targetPhp = path.join(targetDir, 'index.php');
					if (htmlFs !== targetPhp) {
						await rename(htmlFs, targetPhp);
					}
				}
			}

			const pages = buildPageModules(pending.map((p) => p.input));
			for (const [i, { targetDir, navPath }] of pending.entries()) {
				const page = pages[i];
				await emitModule(targetDir, navPath, page);
				const file = path.join(targetDir, 'index.php');
				await writeFile(file, page.bootstrap + (await readFile(file, 'utf8')), 'utf8');
			}

			// 3) Mode-specific logic
			debugMinor(`DEBUG: About to check mode. Current mode: ${mode}`);
			debug(`DEBUG: About to check mode. Current mode: ${mode}`);
			if (mode === 'js-ssr') {
				// --- Mode B: JavaScript SSR sidecar ---
				builder.log.minor('Generating JavaScript SSR sidecar output');

				// Copy prerendered files to output root so they are served as static files
				// This ensures Apache/PHP serves them directly (performance) and handles negotiation logic.
				// Previously we copied to 'prerendered' subdir but that made them inaccessible to the router.
				builder.copy(prerenderedRoot, outDir);

				// If we have a prerendered root index.php, rename it to _home.php
				// so the Proxy (which must be index.php) can include it instead of overwriting it.
				const possibleRootPhp = path.join(outDir, 'index.php');
				if (await exists(possibleRootPhp)) {
					builder.log.minor('Renaming prerendered root index.php to _home.php for js-ssr mode');
					await rename(possibleRootPhp, path.join(outDir, '_home.php'));
				}

				builder.mkdirp(path.join(outDir, '_runtime'));
				await writeFile(path.join(outDir, '_runtime', 'compat.php'), compatPhp, 'utf8');

				// Generate Server Bundle
				// Only outDir is a public document root. The sidecar is a separate deployment tree.
				const serverDir = privateServerDir;
				builder.mkdirp(serverDir);
				await writeFile(
					path.join(serverDir, '.sveltekit-php-server'),
					'sveltekit-php private server output\n'
				);
				builder.writeServer(serverDir);

				// Kit 3 generates a server instance; Kit 2 retains the manifest/class API.
				const serverInstance = typeof builder.generateServerInstance === 'function';
				if (serverInstance) {
					builder.generateServerInstance!(path.join(serverDir, 'instance.js'), {
						serverDirectory: serverDir
					});
				} else {
					const manifest = builder.generateManifest({ relativePath: '.' });
					await writeFile(
						path.join(serverDir, 'manifest.js'),
						`export const manifest = ${manifest};\n`
					);
				}

				// Generate Handler
				const handler = getNodeHandlerMjs(basePath, serverInstance);
				await writeFile(path.join(serverDir, 'handler.mjs'), handler);
				if (builder.hasServerInstrumentationFile?.()) {
					const initializer = builder.createInstrumentationInitializer?.({
						outputDirectory: serverDir,
						serverDirectory: serverDir
					});
					if (!builder.instrument)
						throw new Error('sveltekit-php: builder cannot instrument the JavaScript sidecar');
					builder.instrument({
						entrypoint: path.join(serverDir, 'handler.mjs'),
						instrumentation: path.join(serverDir, 'instrumentation.server.js'),
						start: path.join(serverDir, 'handler-start.mjs'),
						...(initializer ? { initializer } : {}),
						module: { exports: [] }
					});
				}

				// Generate PHP Proxy
				// We default to port 3000, but it can be configured via env in the sidecar.
				// The PHP script needs to know where the sidecar is.
				// We use env var PHP_SIDECAR_URL if set, otherwise default to localhost:3000
				const sidecarUrl = process.env.PHP_SIDECAR_URL || 'http://127.0.0.1:3000';
				const proxy = getPhpProxy(sidecarUrl, basePath);
				await writeFile(path.join(outDir, 'index.php'), proxy);

				// Generate .htaccess
				const htaccess = getHtaccess(
					'js-ssr',
					basePath || '',
					precompress,
					undefined,
					trailingSlash
				);
				await writeFile(path.join(outDir, '.htaccess'), htaccess.trim());
				if (precompress) {
					builder.log.minor('Compressing assets');
					await builder.compress(outDir);
					if (assetsDir !== outDir) {
						await builder.compress(assetsDir);
					}
				}

				// Copy PHP API endpoints (+server.php)
				// In Mode B, PHP is the entrypoint. We want +server.php to be served by PHP directly.
				// We map src/routes/path/to/+server.php -> out/path/to/index.php
				// Use the top-level allPhpRel variable instead of discovering again

				const phpApiFiles = await glob('**/+server.php', { cwd: routesBaseFs });

				for (const file of phpApiFiles) {
					// file is relative to routesBaseFs, e.g. 'api/cookie/+server.php'
					const srcFile = path.join(routesBaseFs, file);

					const rel = posixify(srcFile);
					const sliced = rel.startsWith(routesBasePosix) ? rel.slice(routesBasePosix.length) : rel;
					const normalized = sliced.startsWith('/') ? sliced : '/' + sliced;

					if (!effectivePhpFiles.has(normalized)) {
						builder.log.minor(`Skipping shadowed/ignored PHP file: ${file}`);
						continue;
					}

					const routeDir = path.dirname(file); // 'api/cookie'
					const destDir = path.join(outDir, routeDir);

					builder.mkdirp(destDir);

					// Copy as _server.php (hidden)
					await builder.copy(srcFile, path.join(destDir, '_server.php'));

					// Check for sibling Page (to enable Content Negotiation in js-ssr mode)
					const siblingPageCandidates = [
						path.join(routesBaseFs, routeDir, '+page.svelte'),
						path.join(routesBaseFs, routeDir, '+page.js'),
						path.join(routesBaseFs, routeDir, '+page.ts'),
						path.join(routesBaseFs, routeDir, '+page.server.js'),
						path.join(routesBaseFs, routeDir, '+page.server.ts')
					];

					let hasSiblingPage = false;
					for (const c of siblingPageCandidates) {
						if (await exists(c)) {
							hasSiblingPage = true;
							break;
						}
					}

					const relToRoot = path.relative(destDir, outDir).replace(/\\/g, '/');

					// Check if a conflicting prerendered HTML file exists at the parent level
					// e.g. build/negotiate.html when we are in build/negotiate/
					const possibleHtml = destDir + '.html';
					if (await exists(possibleHtml)) {
						builder.log.minor(
							`Moving conflicting prerendered file ${possibleHtml} to ${path.join(destDir, 'index.html')}`
						);
						await rename(possibleHtml, path.join(destDir, 'index.html'));
						hasSiblingPage = true; // Ensure negotiation logic is enabled
					}

					// Generate wrapper index.php
					const wrapper = getStandaloneApiPhp(
						'_server.php',
						hasSiblingPage ? relToRoot : undefined
					);
					await writeFile(path.join(destDir, 'index.php'), wrapper);
				}

				// Copy package.json / shim if needed?
				// "handler.mjs (zero deps)" -> so we don't need package.json if we use built-in modules.
				// But the server bundle might have deps?
				// SvelteKit's writeServer produces a standalone bundle usually if we use the right options,
				// but typically it relies on dependencies being installed.
				// However, the prompt says "zero deps" for the handler.
				// Run `node <out>-server/handler.mjs` outside the public document root.
				// OR the bundle is standalone.
				// Standard adapter-node produces an index.js that requires '0' (the app).
				// We'll assume the user will run this in the project root or similar.

				// Generate router.php for PHP built-in server (Proxy Mode)
				builder.log.minor('Generating router.php');
				const router = getRouterPhp(basePath, 'js-ssr', fallback);

				await writeFile(path.join(outDir, 'router.php'), router, 'utf8');

				// Write Build Stamp
				builder.log.minor('Writing build stamp');
				const stamp = buildStamp(mode, basePath, buildIdentity);
				// Ensure _runtime exists (it should, but just in case)
				builder.mkdirp(path.join(outDir, '_runtime'));
				await writeFile(
					path.join(outDir, '_runtime', 'build-stamp.json'),
					JSON.stringify(stamp, null, 2),
					'utf8'
				);

				if (mode === 'js-ssr') {
					// --- Mode B: JavaScript SSR sidecar ---

					// js-ssr stage-2 writes target the real output tree (audit fix P1-4).
					const jsSsrOutputRoot = outDir;

					// Basic prerender safety
					if (strict !== false) {
						const dynamic = builder.routes.filter((r) => r.prerender !== true);
						const trulyDynamic = dynamic.filter((r) => {
							const id = r.id.startsWith('/') ? r.id : '/' + r.id;
							const candidateServer = id + '/+server.php';
							const candidatePageServer = id + '/+page.server.php';
							if (
								allServerRelPosix.has(candidateServer) ||
								allServerRelPosix.has(candidatePageServer)
							) {
								return false;
							}
							return true;
						});

						if (trulyDynamic.length) {
							const prefix = path.relative('.', builder.config.kit.files.routes);
							const errorLines = [
								'Non-prerenderable routes detected:',
								'This adapter will build, but these routes require a fallback strategy to render at runtime.'
							];
							trulyDynamic.forEach((r) => {
								errorLines.push('- ' + path.posix.join(prefix, r.id));
							});
							if (!fallback) {
								errorLines.push(
									'Set kit.prerender.fallback or adapter fallback if you want SPA-style fallback.'
								);
							}
							builder.log.warn(errorLines.join('\n'));
						}
					}

					// Log what was actually prerendered for debugging
					builder.log.minor(
						'Prerendered pages: ' +
							Array.from(builder.prerendered.pages.entries())
								.map(([k, v]) => k + ' -> ' + v.file)
								.join(', ')
					);

					// 3) Discover PHP server files (Already done at step 0)

					// Use the top-level protectedMap and fnPrefixMap that were already created

					// Use the top-level usedServerFiles that was already created

					// 4.5) Handle API endpoints (+server.php, +server.js, +server.ts)
					builder.log.minor('Generating API endpoints');

					// Process PHP server endpoints
					for (const relPosix of allServerRelPosix) {
						if (relPosix.endsWith('+server.php')) {
							const routeDir = path.dirname(relPosix);
							const prefix = fnPrefixMap.get(relPosix);
							const protectedRel = protectedMap.get(relPosix);

							if (!prefix || !protectedRel) continue;

							usedServerFiles.add(relPosix);

							const outDir = path.join(jsSsrOutputRoot, stripLeadingSlash(routeDir));
							if (await isFile(outDir)) {
								builder.log.minor(`Skipping prerendered PHP endpoint file: ${routeDir}`);
								continue;
							}
							builder.log.minor(`Creating output directory: ${outDir}`);
							builder.mkdirp(outDir);

							const relToRoot = phpRelToRootFromNav(routeDir + '/');
							const include =
								"require_once __DIR__ . '/" + relToRoot + protectedRel.replace(/^\//, '') + "';";
							builder.log.minor(`Generated include: ${include}`);

							const { phpRegex: routeRegex, phpMap: routeParamMapPhp } =
								compilePhpRouteMatcher(routeDir);
							emittedApi = true;
							const apiPhp = getApiPhp(
								[include],
								prefix,
								basePath || '',
								routeRegex,
								routeParamMapPhp,
								relToRoot + '_runtime/compat.php'
							);
							const indexPhp = path.join(outDir, 'index.php');

							// Check for collision with index.php OR sibling .php/.html (e.g. about.php, negotiate.html)
							let pageFile = null;
							if (await exists(indexPhp)) {
								pageFile = indexPhp;
							} else if (
								stripLeadingSlash(routeDir) !== '' &&
								stripLeadingSlash(routeDir) !== '.'
							) {
								// Check if there is a sibling file with the same name as the directory + .php or .html
								// e.g. prerendered/negotiate.php, prerendered/negotiate.html
								// We need to check relative to the build root, not the outDir
								const buildRoot = prerenderedRoot;
								const routeName = path.basename(routeDir);
								const routeParent = path.dirname(routeDir);
								const siblingPhp = path.join(
									buildRoot,
									stripLeadingSlash(routeParent),
									routeName + '.php'
								);
								const siblingHtml = path.join(
									buildRoot,
									stripLeadingSlash(routeParent),
									routeName + '.html'
								);
								if (await exists(siblingPhp)) {
									pageFile = siblingPhp;
								} else if (await exists(siblingHtml)) {
									pageFile = siblingHtml;
								}
							}

							builder.log.minor(`Checking for collision at ${indexPhp} or sibling`);
							builder.log.minor(`Route dir: ${routeDir}, outDir: ${outDir}`);
							if (stripLeadingSlash(routeDir) !== '' && stripLeadingSlash(routeDir) !== '.') {
								const buildRoot = prerenderedRoot;
								const routeName = path.basename(routeDir);
								const routeParent = path.dirname(routeDir);
								const siblingPhp = path.join(
									buildRoot,
									stripLeadingSlash(routeParent),
									routeName + '.php'
								);
								const siblingHtml = path.join(
									buildRoot,
									stripLeadingSlash(routeParent),
									routeName + '.html'
								);
								builder.log.minor(`Sibling PHP check: ${siblingPhp}`);
								builder.log.minor(`Sibling HTML check: ${siblingHtml}`);
							}
							builder.log.minor(`Page file found: ${pageFile}`);
							if (pageFile) {
								builder.log.minor(`Collision found at ${pageFile}`);
								// Collision with prerendered page! Implement content negotiation.

								// 1. Rename existing page to _page.php
								// If we are moving a sibling file (e.g. negotiate.php -> negotiate/_page.php),
								// we need to adjust the relative paths in the PHP file because depth changed.
								if (pageFile === indexPhp) {
									await rename(pageFile, path.join(outDir, '_page.php'));
								} else {
									// Moving sibling file into directory (depth +1)
									let content = await readFile(pageFile, 'utf8');

									// Handle HTML files differently from PHP files
									if (pageFile.endsWith('.html')) {
										// For HTML files, wrap in PHP that outputs the content
										content = `<?php
// Generated HTML content from ${path.basename(pageFile)}
header('Content-Type: text/html; charset=utf-8');
echo <<<'HTML'
${content}
HTML;
?>`;
									} else {
										// Adjust require_once paths to account for deeper location
										content = content.replace(
											/require_once __DIR__ \. '\//g,
											"require_once __DIR__ . '/../"
										);
									}

									await writeFile(path.join(outDir, '_page.php'), content, 'utf8');
									// Remove the original file
									await builder.rimraf(pageFile);
								}

								// 2. Write API dispatch logic to _server_dispatch.php
								await writeFile(path.join(outDir, '_server_dispatch.php'), apiPhp, 'utf8');

								// 3. Create new index.php that negotiates
								const negotiationPhp = `<?php
// SvelteKit-style Content Negotiation
// Generated by sveltekit-php

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$accept = $_SERVER['HTTP_ACCEPT'] ?? '';

if (($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true') {
    require __DIR__ . '/_page.php';
    return;
}

// 1. Method Precedence
// SvelteKit rules: PUT/PATCH/DELETE/OPTIONS -> always +server
// POST also goes to +server if it exists (conflicts with actions are not allowed by Kit)
if (in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])) {
    require __DIR__ . '/_server_dispatch.php';
    return;
}

// 2. Accept Header Negotiation (for GET/POST/HEAD)
// Always set Vary: Accept so CDNs/proxies cache HTML vs JSON separately
header('Vary: Accept');

function sk_prefers_html($accept) {
    if (trim($accept) === '' || trim($accept) === '*/*') return false;

    $types = explode(',', $accept);
    $htmlQ = 0.0;
    $jsonQ = 0.0;

    foreach ($types as $type) {
        $parts = explode(';', $type);
        $mime = trim($parts[0]);
        $q = 1.0;

        for ($i = 1; $i < count($parts); $i++) {
            $part = trim($parts[$i]);
            if (strncmp($part, 'q=', 2) === 0) {
                $q = (float)substr($part, 2);
            }
        }

        if ($mime === 'text/html' || $mime === 'application/xhtml+xml') {
            $htmlQ = max($htmlQ, $q);
        } elseif ($mime === 'application/json') {
            $jsonQ = max($jsonQ, $q);
        }
    }

    return $htmlQ > $jsonQ;
}

if (sk_prefers_html($accept)) {
    require __DIR__ . '/_page.php';
} else {
    require __DIR__ . '/_server_dispatch.php';
}
?>`;

								await writeFile(indexPhp, negotiationPhp, 'utf8');
							} else {
								// No collision, just write index.php
								builder.log.minor(`Writing index.php to ${indexPhp}`);

								await writeFile(indexPhp, apiPhp, 'utf8');
							}
						}
					}

					// JavaScript endpoints are served by the sidecar. PHP stubs would shadow them.

					// 5) Convert PHP server files into namespaced protected copies
					builder.log.minor('Converting PHP server files');
					const protectedRoot = path.join(outDir, '_protected');
					builder.mkdirp(protectedRoot);
					await writeFile(path.join(protectedRoot, '.htaccess'), 'Require all denied\n', 'utf8');

					const conversions = [];
					for (const relPosix of usedServerFiles) {
						const absFs = path.join(routesBaseFs, stripLeadingSlash(relPosix));
						const protectedRel = protectedMap.get(relPosix);
						const prefix = fnPrefixMap.get(relPosix);

						if (!protectedRel || !prefix) continue;

						const outFs = path.join(outDir, protectedRel.replace(/^\//, ''));
						const protectedOutDir = path.dirname(outFs);
						builder.mkdirp(protectedOutDir);

						conversions.push(
							(async () => {
								let src = normalizedPhpSourceCache.get(relPosix);
								if (src === undefined) {
									// TypeScript overrides this file, so a mistake in it must not stop the build.
									src = await readFile(absFs, 'utf8');
									try {
										src = normalizePhpHandlerSource(src, relPosix, prefix);
									} catch (error) {
										builder.log.minor(`Copied unused ${relPosix} as it is: ${error}`);
									}
								}
								await writeFile(outFs, src, 'utf8');
							})()
						);
					}

					await Promise.all(conversions);

					// 6.5) Generate route manifest
					builder.log.minor('Generating route manifest');
					debug('DEBUG: About to call generateRouteManifest for php-static mode');
					const routeManifest = await generateRouteManifest(builder);
					debug('DEBUG: generateRouteManifest returned:', JSON.stringify(routeManifest, null, 2));
					const manifestPhp = `<?php\nreturn ${phpArrayString(routeManifest)};\n`;
					const manifestDir = path.join(outDir, 'adapter');
					builder.mkdirp(manifestDir);
					await writeFile(path.join(manifestDir, 'route-manifest.php'), manifestPhp, 'utf8');
				}

				await emitRuntime();
				if (buildIdentity) {
					builder.log.minor('Verifying build identity contract (after js-ssr emission)');
					await verifyBuildIdentityContract(outDir, buildIdentity, builder);
				}
			} else if (mode === 'php-static') {
				// --- Mode A: php-static ---
				builder.log.minor('Generating php-static output');
				debugMinor(`DEBUG: Entering php-static mode section. Mode: ${mode}`);
				debug(`DEBUG: Entering php-static mode section. Mode: ${mode}`);

				// 4.25) Generate runtime shims for non-prerendered pages with +page.server.php
				// This prevents 404s for prerender=false pages in php-static mode and allows PHP-only redirects.
				builder.log.minor('Generating runtime shims for non-prerendered pages');
				debug(`DEBUG: allServerRelPosix size: ${allServerRelPosix.size}`);
				debug(`DEBUG: allServerRelPosix content:`, Array.from(allServerRelPosix));

				// router.php would run a .php fallback itself, so only a finished page is used here.
				const fallbackFile = fallback === true ? '200.html' : fallback || '';
				const fallbackPage = fallbackFile.endsWith('.php') ? '' : fallbackFile;

				for (const r of builder.routes) {
					if (r.prerender === true) continue;

					const routeId = r.id.startsWith('/') ? r.id : '/' + r.id;
					if (routeId === '/' || routeId === '') continue;

					const pageServerRel = routeId + '/+page.server.php';
					debug(`DEBUG: Checking route ${routeId}, looking for ${pageServerRel}`);

					if (!allServerRelPosix.has(pageServerRel)) {
						debug(`DEBUG: ${pageServerRel} NOT found in allServerRelPosix`);
						continue;
					}

					debug(`DEBUG: Found ${pageServerRel}, generating shims`);

					// Adjust output directory to include base path if present
					let fsPath = routeId;
					if (buildTimeBase && buildTimeBase !== '/') {
						const normalizedBase = buildTimeBase.startsWith('/')
							? buildTimeBase
							: '/' + buildTimeBase;
						fsPath = normalizedBase + (routeId.startsWith('/') ? routeId : '/' + routeId);
					}

					const outDirForRoute = path.join(prerenderedRoot, stripLeadingSlash(fsPath));
					const outIndexPhp = path.join(outDirForRoute, 'index.php');
					const outSiblingPhp = outDirForRoute + '.php';
					const outSiblingHtml = outDirForRoute + '.html';

					if (await exists(outIndexPhp)) continue;
					if (await exists(outSiblingPhp)) continue;
					if (await exists(outSiblingHtml)) continue;

					const { files: deps, loadMapItems, nodeCount } = await getRouteDeps(routeId);
					for (const d of deps) usedServerFiles.add(d);

					const fsPathForRel = fsPath.endsWith('/') ? fsPath : fsPath + '/';
					const relToRoot = phpRelToRootFromNav(fsPathForRel);
					const compatRel = relToRoot + '_runtime/compat.php';
					const includes = deps
						.map((d) => {
							const protectedRel = protectedMap.get(d);
							return protectedRel
								? "require_once __DIR__ . '/" + relToRoot + protectedRel.replace(/^\//, '') + "';"
								: '';
						})
						.filter(Boolean);

					const loadFnList = loadMapItems.map((i) => i.fn);
					const loadFnsPhp = '[' + loadFnList.map((fn) => `'${fn}'`).join(', ') + ']';

					const { phpRegex: routeRegex, phpMap: routeParamMapPhp } =
						compilePhpRouteMatcher(routeId);

					const shimPhp = `<?php
declare(strict_types = 1);

require_once __DIR__ . '/${relToRoot}_runtime/request.php';
sk_validate_action_origin();
require_once __DIR__ . '/${compatRel}';

if (!defined('SK_BASE_PATH')) {
					define('SK_BASE_PATH', getenv('SK_BASE_PATH') ?: ${JSON.stringify(basePath || '')});
}

const SK_ROUTE_REGEX = '${routeRegex}';
const SK_ROUTE_PARAM_MAP = ${routeParamMapPhp};

${includes.join('\n')}

// Handle Actions (POST) for this route
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
	if (file_exists(__DIR__ . '/__action.php')) {
		require __DIR__ . '/__action.php';
		// If action returned (did not exit), we continue to render the page (shim).
		// We must prevent the fallback root index.php from trying to handle the POST again.
		$_SERVER['REQUEST_METHOD'] = 'GET';
	}
}

$loadFns = ${loadFnsPhp};
$routeid = ${JSON.stringify(routeId)};

final class SK_URLSearchParams {
	private array $pairs = [];

	public function __construct(string $queryString) {
		$qs = ltrim($queryString, '?');
		if ($qs === '') return;
		foreach (explode('&', $qs) as $part) {
			if ($part === '') continue;
			$kv = explode('=', $part, 2);
			$key = urldecode($kv[0]);
			$val = urldecode($kv[1] ?? '');
			if (!array_key_exists($key, $this->pairs)) $this->pairs[$key] = [];
			$this->pairs[$key][] = $val;
		}
	}

	public function get(string $key): ?string {
		$vals = $this->pairs[$key] ?? null;
		if (!$vals) return null;
		return $vals[0] ?? null;
	}

	public function has(string $key): bool {
		return array_key_exists($key, $this->pairs);
	}

	public function __get(string $key): ?string {
		return $this->get($key);
	}

	public function __isset(string $key): bool {
		return $this->has($key);
	}

	public function all(string $key): array {
		return $this->pairs[$key] ?? [];
	}

	public function toString(): string {
		$out = [];
		foreach ($this->pairs as $k => $vals) {
			foreach ($vals as $v) {
				$out[] = rawurlencode($k) . '=' . rawurlencode($v);
			}
		}
		return implode('&', $out);
	}
}


$params = sk_extract_params($_SERVER['REQUEST_URI'] ?? '', SK_BASE_PATH, SK_ROUTE_REGEX, SK_ROUTE_PARAM_MAP);

$base = [];
foreach ($loadFns as $fn) {
	if (!function_exists($fn)) continue;

	$event = [
		'params' => $params,
		'url' => (object)[
			'searchParams' => new SK_URLSearchParams($_SERVER['QUERY_STRING'] ?? ''),
			'pathname' => parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH)
		],
		'request' => (object)[
			'headers' => (object)[
				'cookie' => $_SERVER['HTTP_COOKIE'] ?? ''
			]
		],
		'cookies' => new SK_Cookies($_COOKIE),
		'routeid' => $routeid,
		'parentdata' => $base,
		'method' => $_SERVER['REQUEST_METHOD'] ?? 'GET',
		'query' => $_GET,
		'server' => $_SERVER
	];

	try {
		$res = $fn($event);
	} catch (SK_Redirect $e) {
		header('Location: ' . $e->location, true, $e->status);
		exit;
	} catch (SK_Error $e) {
		http_response_code($e->status);
		header('Content-Type: application/json; charset=utf-8');
		echo json_encode(['error' => $e->body]);
		exit;
	}
	if (is_array($res)) {
		$base = array_merge($base, $res);
	}
}

$fallback_php = __DIR__ . '/${relToRoot.replace(/^\.\//, '')}${basePath ? stripLeadingSlash(basePath) + '/' : ''}index.php';
$fallback_html = __DIR__ . '/${relToRoot.replace(/^\.\//, '')}${basePath ? stripLeadingSlash(basePath) + '/' : ''}index.html';
$fallback_200 = __DIR__ . '/${relToRoot.replace(/^\.\//, '')}${basePath ? stripLeadingSlash(basePath) + '/' : ''}200.html';

header('X-SvelteKit-PHP-Page-Mode: client-fallback');
header('X-SvelteKit-PHP-SSR: unsupported-in-php-static');
${
	fallbackPage
		? `
// The configured fallback can render any route. The home page below can only render itself.
$fallback_page = __DIR__ . '/${relToRoot.replace(/^\.\//, '')}${fallbackPage}';
if (is_file($fallback_page)) {
	header('content-type: text/html; charset=utf-8');
	readfile($fallback_page);
	exit;
}
`
		: ''
}
if (is_file($fallback_php)) {
	$_SERVER['SCRIPT_FILENAME'] = realpath($fallback_php);
	require $fallback_php;
	exit;
}

if (is_file($fallback_html)) {
	header('content-type: text/html; charset=utf-8');
	readfile($fallback_html);
	exit;
}

if (is_file($fallback_200)) {
	header('content-type: text/html; charset=utf-8');
	readfile($fallback_200);
	exit;
}

					http_response_code(404);
					echo '404 Not Found (PHP Router)';
`;

					builder.mkdirp(outDirForRoute);

					await writeFile(outIndexPhp, shimPhp, 'utf8');

					// Generate __data.php and __action.php for this dynamic route
					// We use a synthesized template with minimal nodes since we don't have prerendered data
					const nodes = new Array(nodeCount).fill(null);
					const templateJson = JSON.stringify({ type: 'data', nodes });
					const inlineMode = 'unknown';
					const appHash = '__sveltekit_unknown';

					const dataPhp = getDataPhp(includes, basePath, relToRoot)
						.replace('PLACEHOLDER_ROUTE_ID', () => phpArrayString(routeId))
						.replace(
							'PLACEHOLDER_TEMPLATE_B64',
							Buffer.from(templateJson, 'utf8').toString('base64')
						)
						.replace('PLACEHOLDER_ROUTE_REGEX', routeRegex)
						.replace('PLACEHOLDER_ROUTE_PARAM_MAP', routeParamMapPhp)
						.replace('PLACEHOLDER_LOAD_FNS', loadMapPhp(loadMapItems, nodeCount))
						.replace('PLACEHOLDER_INLINE_MODE', JSON.stringify(inlineMode))
						.replaceAll('PLACEHOLDER_APP_ID', appHash);

					const pageDep = deps.find((d) => d.includes('+page.server'));
					const pagePrefix = pageDep ? fnPrefixMap.get(pageDep) : null;
					const actionPhp = getActionPhp(includes, routeId, pagePrefix ?? null, relToRoot);

					await writeFile(path.join(outDirForRoute, '__data.php'), dataPhp, 'utf8');
					await writeFile(path.join(outDirForRoute, '__action.php'), actionPhp, 'utf8');
					emittedPageBridges = true;
				}

				// 4.5) Handle API endpoints (+server.php, +server.js, +server.ts)
				builder.log.minor('Generating API endpoints');

				const phpEndpoints = [...allServerRelPosix]
					.filter((rel) => rel.endsWith('/+server.php'))
					.map((rel) => path.posix.dirname(rel));
				const withMatcher = phpEndpoints.filter(
					(id) => id.includes('=') && !builder.routes.some((route) => route.id === id)
				);
				if (withMatcher.length) {
					const message = `Parameter matchers are JavaScript and cannot run in PHP, so these endpoints would never answer: ${withMatcher.join(', ')}. Use a plain [parameter] and check its value in PHP.`;
					if (strict) throw new Error(message);
					builder.log.warn(message);
				}

				// Process PHP server endpoints
				for (const relPosix of allServerRelPosix) {
					if (relPosix.endsWith('+server.php')) {
						const routeDir = path.dirname(relPosix);
						const prefix = fnPrefixMap.get(relPosix);
						const protectedRel = protectedMap.get(relPosix);

						if (!prefix || !protectedRel) continue;

						usedServerFiles.add(relPosix);

						let fsPath = routeDir;
						if (buildTimeBase && buildTimeBase !== '/') {
							const normalizedBase = buildTimeBase.startsWith('/')
								? buildTimeBase
								: '/' + buildTimeBase;
							const routePart = routeDir.startsWith('/') ? routeDir : '/' + routeDir;
							fsPath = normalizedBase + routePart;
						}

						const outDir = path.join(prerenderedRoot, stripLeadingSlash(fsPath));
						if (await isFile(outDir)) {
							builder.log.minor(`Skipping prerendered PHP endpoint file: ${routeDir}`);
							continue;
						}
						builder.log.minor(`Creating output directory: ${outDir}`);
						builder.mkdirp(outDir);

						const relToRoot = phpRelToRootFromNav(fsPath + '/');
						const include =
							"require_once __DIR__ . '/" + relToRoot + protectedRel.replace(/^\//, '') + "';";
						builder.log.minor(`Generated include: ${include}`);

						const { phpRegex: routeRegex, phpMap: routeParamMapPhp } =
							compilePhpRouteMatcher(routeDir);
						emittedApi = true;
						const apiPhp = getApiPhp(
							[include],
							prefix,
							basePath || '',
							routeRegex,
							routeParamMapPhp,
							relToRoot + '_runtime/compat.php'
						);
						const indexPhp = path.join(outDir, 'index.php');

						// Check for collision with index.php, index.html OR sibling .php/.html
						let pageFile = null;
						const indexHtml = path.join(outDir, 'index.html');

						if (await exists(indexPhp)) {
							pageFile = indexPhp;
						} else if (await exists(indexHtml)) {
							pageFile = indexHtml;
						} else if (stripLeadingSlash(routeDir) !== '' && stripLeadingSlash(routeDir) !== '.') {
							// Check if there is a sibling file with the same name as the directory + .php or .html
							// e.g. prerendered/negotiate.php or prerendered/negotiate.html
							// outDir is prerendered/negotiate
							const siblingPhp = outDir + '.php';
							const siblingHtml = outDir + '.html';

							if (await exists(siblingPhp)) {
								pageFile = siblingPhp;
							} else if (await exists(siblingHtml)) {
								pageFile = siblingHtml;
							}
						}

						builder.log.minor(`Checking for collision at ${indexPhp}, ${indexHtml} or sibling`);
						if (pageFile) {
							builder.log.minor(`Collision found at ${pageFile}`);
							// Collision with prerendered page! Implement content negotiation.

							// 1. Rename existing page to _page.php
							// If we are moving a sibling file (e.g. negotiate.php -> negotiate/_page.php),
							// we need to adjust the relative paths in the PHP file because depth changed.
							if (pageFile === indexPhp) {
								await rename(pageFile, path.join(outDir, '_page.php'));
							} else {
								// Moving sibling file into directory (depth +1)
								let content = await readFile(pageFile, 'utf8');
								// Adjust require_once paths to account for deeper location
								content = content.replace(
									/require_once __DIR__ \. '\//g,
									"require_once __DIR__ . '/../"
								);

								await writeFile(path.join(outDir, '_page.php'), content, 'utf8');
								// Remove the original file
								await builder.rimraf(pageFile);
							}

							// 2. Write API dispatch logic to _server_dispatch.php
							await writeFile(path.join(outDir, '_server_dispatch.php'), apiPhp, 'utf8');

							// 3. Create new index.php that negotiates
							const negotiationPhp = `<?php
// SvelteKit-style Content Negotiation
// Generated by sveltekit-php

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$accept = $_SERVER['HTTP_ACCEPT'] ?? '';

if (($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true') {
    require __DIR__ . '/_page.php';
    return;
}

// 1. Method Precedence
// SvelteKit rules: PUT/PATCH/DELETE/OPTIONS -> always +server
// POST also goes to +server if it exists (conflicts with actions are not allowed by Kit)
if (in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])) {
    require __DIR__ . '/_server_dispatch.php';
    return;
}

// 2. Accept Header Negotiation (for GET/POST/HEAD)
// Always set Vary: Accept so CDNs/proxies cache HTML vs JSON separately
header('Vary: Accept');

function sk_prefers_html($accept) {
    if (trim($accept) === '' || trim($accept) === '*/*') return false;

    $types = explode(',', $accept);
    $htmlQ = 0.0;
    $jsonQ = 0.0;

    foreach ($types as $type) {
        $parts = explode(';', $type);
        $mime = trim($parts[0]);
        $q = 1.0;

        for ($i = 1; $i < count($parts); $i++) {
            $part = trim($parts[$i]);
            if (strncmp($part, 'q=', 2) === 0) {
                $q = (float)substr($part, 2);
            }
        }

        if ($mime === 'text/html' || $mime === 'application/xhtml+xml') {
            $htmlQ = max($htmlQ, $q);
        } elseif ($mime === 'application/json') {
            $jsonQ = max($jsonQ, $q);
        }
    }

    return $htmlQ > $jsonQ;
}

if (sk_prefers_html($accept)) {
    require __DIR__ . '/_page.php';
} else {
    require __DIR__ . '/_server_dispatch.php';
}
?>`;

							await writeFile(indexPhp, negotiationPhp, 'utf8');
						} else {
							// No collision, just write index.php
							builder.log.minor(`Writing index.php to ${indexPhp}`);

							await writeFile(indexPhp, apiPhp, 'utf8');
						}
					}
				}

				// Process JS/TS server endpoints
				builder.log.minor('Processing JS/TS server endpoints');
				debugMinor(
					`DEBUG: Starting JS/TS endpoint processing loop with ${allServerTsJsFs.length} files`
				);
				debug(
					`DEBUG: Starting JS/TS endpoint processing loop with ${allServerTsJsFs.length} files`
				);
				for (const absPath of allServerTsJsFs) {
					debugMinor(`DEBUG: Checking file: ${absPath}`);
					debug(`DEBUG: Checking file: ${absPath}`);

					const relPosixPath = posixify(absPath);
					const sliced = relPosixPath.startsWith(routesBasePosix)
						? relPosixPath.slice(routesBasePosix.length)
						: relPosixPath;
					const relative = sliced.startsWith('/') ? sliced : '/' + sliced;
					const normalized = normalizeServerRel(relative);

					if (!effectiveTsFiles.has(normalized)) {
						builder.log.minor(`Skipping ignored TS/JS file: ${absPath}`);
						continue;
					}

					if (absPath.endsWith('+server.js') || absPath.endsWith('+server.ts')) {
						builder.log.minor(`Processing JS/TS endpoint: ${absPath}`);
						debug(`Processing JS/TS endpoint: ${absPath}`);

						debugMinor(`DEBUG: Converted to normalized path: ${normalized}`);
						debug(`DEBUG: Converted to normalized path: ${normalized}`);

						const routeDir = path.dirname(normalized);
						if (prerenderedEndpointRoutes.has(routeDir)) {
							builder.log.minor(`Preserving static JS/TS endpoint output: ${routeDir}`);
							continue;
						}
						const prefix = fnPrefixMap.get(normalized);
						const protectedRel = protectedMap.get(normalized);

						debug(`DEBUG: Looking up ${normalized} in maps`);
						debug(`DEBUG: prefix: ${prefix}, protectedRel: ${protectedRel}`);
						debug(`DEBUG: fnPrefixMap has ${fnPrefixMap.size} entries`);
						debug(`DEBUG: protectedMap has ${protectedMap.size} entries`);

						if (!prefix || !protectedRel) {
							builder.log.minor(`Skipping ${normalized} - missing prefix or protectedRel`);
							debug(
								`DEBUG: Skipping ${normalized} - prefix: ${prefix}, protectedRel: ${protectedRel}`
							);
							continue;
						}

						usedServerFiles.add(normalized);

						let fsPath = routeDir;
						if (buildTimeBase && buildTimeBase !== '/') {
							const normalizedBase = buildTimeBase.startsWith('/')
								? buildTimeBase
								: '/' + buildTimeBase;
							const routePart = routeDir.startsWith('/') ? routeDir : '/' + routeDir;
							fsPath = normalizedBase + routePart;
						}

						const outDir = path.join(prerenderedRoot, stripLeadingSlash(fsPath));
						if (await isFile(outDir)) {
							builder.log.minor(`Skipping prerendered JS/TS endpoint file: ${routeDir}`);
							continue;
						}
						builder.mkdirp(outDir);

						const relToRoot = phpRelToRootFromNav(fsPath + '/');
						const include =
							"require_once __DIR__ . '/" + relToRoot + protectedRel.replace(/^\//, '') + "';";

						const { phpRegex: routeRegex, phpMap: routeParamMapPhp } =
							compilePhpRouteMatcher(routeDir);
						emittedApi = true;
						const apiPhp = getApiPhp(
							[include],
							prefix,
							basePath || '',
							routeRegex,
							routeParamMapPhp,
							relToRoot + '_runtime/compat.php'
						);
						const indexPhp = path.join(outDir, 'index.php');

						// Check for collision with index.php OR sibling .php (e.g. about.php)
						let pageFile = null;
						if (await exists(indexPhp)) {
							pageFile = indexPhp;
						} else if (stripLeadingSlash(routeDir) !== '' && stripLeadingSlash(routeDir) !== '.') {
							// Check if there is a sibling file with the same name as the directory + .php
							// e.g. prerendered/negotiate.php
							// outDir is prerendered/negotiate
							const siblingPhp = outDir + '.php';
							if (await exists(siblingPhp)) {
								pageFile = siblingPhp;
							}
						}

						builder.log.minor(
							`Checking for collision at ${indexPhp} or sibling for JS/TS endpoint`
						);
						if (pageFile) {
							builder.log.minor(`Collision found at ${pageFile} for JS/TS endpoint`);
							// Collision with prerendered page! Implement content negotiation.

							// 1. Rename existing page to _page.php
							// If we are moving a sibling file (e.g. negotiate.php -> negotiate/_page.php),
							// we need to adjust the relative paths in the PHP file because depth changed.
							if (pageFile === indexPhp) {
								await rename(pageFile, path.join(outDir, '_page.php'));
							} else {
								// Moving sibling file into directory (depth +1)
								let content = await readFile(pageFile, 'utf8');
								// Adjust require_once paths to account for deeper location
								content = content.replace(
									/require_once __DIR__ \. '\//g,
									"require_once __DIR__ . '/../"
								);

								await writeFile(path.join(outDir, '_page.php'), content, 'utf8');
								// Remove the original file
								await builder.rimraf(pageFile);
							}

							// 2. Write API dispatch logic to _server_dispatch.php
							await writeFile(path.join(outDir, '_server_dispatch.php'), apiPhp, 'utf8');

							// 3. Create new index.php that negotiates
							const negotiationPhp = `<?php
// SvelteKit-style Content Negotiation
// Generated by sveltekit-php

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$accept = $_SERVER['HTTP_ACCEPT'] ?? '';

if (($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true') {
    require __DIR__ . '/_page.php';
    return;
}

// 1. Method Precedence
// SvelteKit rules: PUT/PATCH/DELETE/OPTIONS -> always +server
// POST also goes to +server if it exists (conflicts with actions are not allowed by Kit)
if (in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])) {
    require __DIR__ . '/_server_dispatch.php';
    return;
}

// 2. Accept Header Negotiation (for GET/POST/HEAD)
// Always set Vary: Accept so CDNs/proxies cache HTML vs JSON separately
header('Vary: Accept');

function sk_prefers_html($accept) {
    if (trim($accept) === '' || trim($accept) === '*/*') return false;

    $types = explode(',', $accept);
    $htmlQ = 0.0;
    $jsonQ = 0.0;

    foreach ($types as $type) {
        $parts = explode(';', $type);
        $mime = trim($parts[0]);
        $q = 1.0;

        for ($i = 1; $i < count($parts); $i++) {
            $part = trim($parts[$i]);
            if (strncmp($part, 'q=', 2) === 0) {
                $q = (float)substr($part, 2);
            }
        }

        if ($mime === 'text/html' || $mime === 'application/xhtml+xml') {
            $htmlQ = max($htmlQ, $q);
        } elseif ($mime === 'application/json') {
            $jsonQ = max($jsonQ, $q);
        }
    }

    return $htmlQ > $jsonQ;
}

if (sk_prefers_html($accept)) {
    require __DIR__ . '/_page.php';
} else {
    require __DIR__ . '/_server_dispatch.php';
}
?>`;

							await writeFile(indexPhp, negotiationPhp, 'utf8');
						} else {
							// No collision, just write index.php
							debugMinor(`DEBUG: No collision found, writing index.php to ${indexPhp}`);
							debug(`DEBUG: No collision found, writing index.php to ${indexPhp}`);

							await writeFile(indexPhp, apiPhp, 'utf8');
							debugMinor(`DEBUG: Successfully wrote index.php to ${indexPhp}`);
							debug(`DEBUG: Successfully wrote index.php to ${indexPhp}`);
						}
					}
				}

				// 5) Convert PHP server files into namespaced protected copies
				builder.log.minor('Converting PHP server files');
				const protectedRoot = path.join(prerenderedRoot, '_protected');
				builder.mkdirp(protectedRoot);
				await writeFile(path.join(protectedRoot, '.htaccess'), 'Require all denied\n', 'utf8');

				const conversions = [];
				for (const relPosix of usedServerFiles) {
					if (!relPosix.endsWith('.php')) continue;

					const absFs = path.join(routesBaseFs, stripLeadingSlash(relPosix));
					const protectedRel = protectedMap.get(relPosix);
					const prefix = fnPrefixMap.get(relPosix);

					if (!protectedRel || !prefix) continue;

					const outFs = path.join(prerenderedRoot, protectedRel.replace(/^\//, ''));
					const outDir = path.dirname(outFs);
					builder.mkdirp(outDir);

					conversions.push(
						(async () => {
							const src =
								normalizedPhpSourceCache.get(relPosix) ??
								normalizePhpHandlerSource(await readFile(absFs, 'utf8'), relPosix, prefix);
							await writeFile(outFs, src, 'utf8');
						})()
					);
				}

				await Promise.all(conversions);

				// 6.5) Generate route manifest
				builder.log.minor('Generating route manifest');
				debug('DEBUG: About to call generateRouteManifest for php-static mode');
				const routeManifest = await generateRouteManifest(builder, {
					phpEndpoints: phpEndpoints.filter((id) => !withMatcher.includes(id)),
					written: (file) => exists(path.join(prerenderedRoot, stripLeadingSlash(file)))
				});
				debug('DEBUG: generateRouteManifest returned:', JSON.stringify(routeManifest, null, 2));
				const manifestPhp = `<?php\nreturn ${phpArrayString(routeManifest)};\n`;
				const manifestDir = path.join(prerenderedRoot, 'adapter');
				builder.mkdirp(manifestDir);
				await writeFile(path.join(manifestDir, 'route-manifest.php'), manifestPhp, 'utf8');

				// 7) Finalize build output
				builder.log.minor('Copying build to output');
				builder.copy(prerenderedRoot, outDir);
				builder.mkdirp(path.join(outDir, '_runtime'));
				await writeFile(path.join(outDir, '_runtime', 'compat.php'), compatPhp, 'utf8');

				await emitRuntime();

				// 7) Generate .htaccess for Apache rewrites
				builder.log.minor('Generating .htaccess');
				const htaccess = getHtaccess(
					'php-static',
					basePath || '',
					precompress,
					'router.php',
					trailingSlash,
					omitUnusedBridges ? (emittedPageBridges ? 'existing' : false) : true
				);
				await writeFile(path.join(outDir, '.htaccess'), htaccess.trim(), 'utf8');

				// 8) Generate router.php for PHP built-in server
				builder.log.minor('Generating router.php');
				// Use fallback if provided, regardless of strict mode (user choice)
				const routerFallback = fallback;
				const router = getRouterPhp(basePath, 'php-static', routerFallback);

				await writeFile(path.join(outDir, 'router.php'), router, 'utf8');

				// 9) Compress assets
				if (precompress) {
					builder.log.minor('Compressing assets');
					await builder.compress(outDir);
					if (!assetsIsUrl && assetsDir !== outDir) {
						await builder.compress(assetsDir);
					}
				}

				if (buildIdentity) {
					builder.log.minor('Verifying build identity contract');
					await verifyBuildIdentityContract(outDir, buildIdentity, builder);
				}

				// 10) Write Build Stamp
				builder.log.minor('Writing build stamp');
				const stamp = buildStamp(mode, basePath, buildIdentity);
				await writeFile(
					path.join(outDir, '_runtime', 'build-stamp.json'),
					JSON.stringify(stamp, null, 2),
					'utf8'
				);
			}

			builder.log.minor('Done');
		}
	};
}
