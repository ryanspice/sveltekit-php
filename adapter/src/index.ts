import { readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Adapter } from '@sveltejs/kit';
import { writeEntries } from './build/entries.js';
import { getHtaccess } from './build/htaccess.js';
import { buildManifest } from './build/manifest.js';
import { convertShell } from './build/pages.js';
import { writeProtectedFiles, writeRuntime } from './build/runtime.js';
import { readServerFiles } from './build/server-files.js';
import { SIDECAR_MARKER, writeSidecar } from './build/sidecar.js';
import { isMoved, writeOutput, type Site } from './build/site.js';
import { clientKnowsPhp, phpLoads } from './build/vite.js';
import type { AdapterOptions, Builder } from './types.js';
import { normalizeBuilder } from './utils/builder.js';
import { directoryReader, exists } from './utils/fs.js';
import {
	REMOTE_FUNCTIONS_ALPHA_POLICY_MARKER,
	assertRemoteFunctionsUnsupported,
	assertSafeBuildTarget,
	isInsideOrSame,
	resolveBuildIdentityContract,
	validateReservedRouteIds,
	verifyBuildIdentityContract
} from './utils/guards.js';
import { toPhp } from './utils/html.js';
import {
	normalizeAdapterOptions,
	normalizeBasePathOption,
	resolveContainedOutputPath
} from './utils/options.js';
import { readRouteFiles } from './utils/routing.js';

export { phpLoads } from './build/vite.js';
export type { PhpLoadsPlugin } from './build/vite.js';
export type { AdapterMode, AdapterOptions, BuildIdentityContract } from './types.js';

const ADAPTER_VERSION = '2.0.0-alpha.0';

/** What Kit 3 lets an adapter add to the build of the app. Kit 2 does not look at it. */
type ViteHook = (context: { config: { files: { routes: string } } }) => { plugins: unknown[] };

export default function sveltekitPhpAdapter(options: AdapterOptions = {}): Adapter {
	const normalized = normalizeAdapterOptions(options);
	const { mode, baseMode, basePath, precompress = false, strict = true, removed } = normalized;
	const { out = './build', assets = './build' } = normalized;
	const fallback = normalized.fallback === true ? '200.html' : normalized.fallback;
	const identity = resolveBuildIdentityContract(normalized.buildIdentity);

	const onlyInNode = (feature: string, advice: string) => () => {
		if (mode === 'js-ssr') return true;
		throw new Error(
			`sveltekit-php: ${feature} is not supported in php-static production runtime. ${advice}`
		);
	};
	const adapter: Omit<Adapter, 'vite'> & { vite?: ViteHook } = {
		name: 'sveltekit-php',
		supports: {
			read: onlyInNode(
				'$app/server read',
				'Use js-ssr for dynamic server reads, or prerender/copy the asset into public static output.'
			),
			instrumentation: onlyInNode(
				'instrumentation.server.js',
				'Use js-ssr for JavaScript server instrumentation.'
			)
		},
		emulate: async () => ({
			platform: async ({ prerender }: { config?: unknown; prerender?: unknown } = {}) => ({
				php: {
					adapter: 'sveltekit-php',
					adapterVersion: ADAPTER_VERSION,
					mode,
					prerendering: Boolean(prerender),
					output: { out, assets, fallback, precompress, strict, baseMode },
					paths: { base: basePath ?? '' },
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
					buildIdentity: { configured: Boolean(identity) }
				}
			})
		}),

		async adapt(kitBuilder) {
			const builder = normalizeBuilder(kitBuilder);
			const { log } = builder;
			const kit = builder.config.kit;
			const warn = (message: string) => log.warn(message);
			const problem = (message: string) => {
				if (strict) throw new Error(`sveltekit-php: ${message}`);
				warn(message);
			};
			if (removed.length) {
				warn(
					`These adapter options had their last use in version 1 and do nothing now: ${removed.join(', ')}.`
				);
			}

			// Look for mistakes first, while the last build is still there.
			const read = directoryReader();
			await assertRemoteFunctionsUnsupported(builder, read);
			const routesRoot = path.resolve(kit.files.routes);
			const files = await readRouteFiles(routesRoot, read);
			const server = await readServerFiles(routesRoot, files, mode);
			for (const { php, js } of server.replaced) {
				const [used, unused] = mode === 'js-ssr' ? [js, php] : [php, js];
				log.minor(`Mode ${mode}: Precedence -> Using ${used}, ignoring ${unused}`);
			}
			server.warnings.forEach(warn);
			if (server.conflicts.length) {
				problem(`Conflicting server modules detected:\n- ${server.conflicts.join('\n- ')}`);
			}
			const phpEndpoints = [...server.php.values()].filter(({ kind }) => kind === 'endpoint');
			const phpEndpointIds = phpEndpoints.map(({ folder }) => '/' + folder);
			validateReservedRouteIds(
				[...builder.routes, ...phpEndpointIds.map((id) => ({ id }))],
				strict,
				builder
			);

			const outDir = path.resolve(out);
			// The option can also name the server that the app loads its files from.
			const assetsDir = /^[a-z][a-z\d+.-]*:\/\//i.test(assets) ? outDir : path.resolve(assets);
			const sidecarDir = mode === 'js-ssr' ? `${outDir}-server` : null;
			const { routes, assets: staticFiles = 'static', lib = 'src/lib' } = kit.files;
			await prepareTargets(outDir, assetsDir, sidecarDir, [routes, staticFiles, lib]);

			const builtBase = normalizeBasePathOption(kit.paths.base) ?? '';
			const relative = kit.paths.relative !== false;
			let base: string | null = baseMode === 'auto' ? null : (basePath ?? builtBase);
			if (base !== builtBase && mode === 'js-ssr') {
				warn(
					'In js-ssr mode the app is always at the path in the `paths.base` option of SvelteKit.'
				);
				base = builtBase;
			} else if (base !== builtBase && !relative) {
				problem(
					`\`paths.relative: false\` in the SvelteKit config ties the client's files to ${builtBase || 'the root of the host'}, so the site cannot be anywhere else, as ${baseMode === 'auto' ? "`baseMode: 'auto'`" : '`basePath`'} in the adapter's options asks for. Remove \`paths.relative\`, or set \`paths.base\` to the address of the site.`
				);
				base = builtBase;
			}
			const site: Site = {
				mode,
				out: outDir,
				routesRoot,
				files,
				php: server.php,
				builtBase,
				base,
				relative,
				origins: {
					own: kit.paths.origin ?? '',
					trusted: kit.csrf?.checkOrigin === false ? ['*'] : (kit.csrf?.trustedOrigins ?? [])
				},
				appDir: kit.appDir ?? '_app',
				clientAsksForPhp: clientKnowsPhp(),
				entries: new Set(),
				used: new Set(),
				unannounced: new Set(),
				needsShell: false,
				hasData: false,
				warn,
				problem
			};

			log.minor(`Writing the site for ${mode}`);
			builder.mkdirp(outDir);
			builder.writeClient(assetsDir);
			// PHP and Apache look for the files in the output.
			if (mode === 'js-ssr' && assetsDir !== outDir) builder.writeClient(outDir);
			// Without a server of its own, the app reads its public environment from a file.
			if (mode === 'php-static') builder.generateEnvModule?.();
			builder.writePrerendered(outDir);

			await writeEntries(site, builder, server.js, fallback !== false);
			await writeShell(site, builder, fallback);
			if (precompress) {
				for (const dir of new Set([outDir, assetsDir])) await builder.compress(dir);
			}

			const ids = builder.routes.map(({ id }) => id);
			await writeRuntime(site, builder, {
				manifest: buildManifest(ids, phpEndpointIds, site.entries),
				fallback: fallback && isMoved(site) ? '_runtime/shell.php' : fallback || null
			});
			await writeProtectedFiles(site);
			// SvelteKit has copied the app's own rules along with its other static files.
			const own = await readFile(path.join(assetsDir, '.htaccess'), 'utf8').catch(() => '');
			if (own) log.minor('Adding the rules for Apache from .htaccess in the static files');
			const { appDir, hasData } = site;
			await writeOutput(site, '.htaccess', getHtaccess({ appDir, hasData, precompress, own }));
			if (sidecarDir) {
				await writeSidecar(builder, sidecarDir, { base: builtBase, origin: site.origins.own });
			}

			// The build stamp names the markers, so it has to come after the search for them.
			if (identity) await verifyBuildIdentityContract(outDir, identity, builder);
			const stamp = {
				mode,
				basePath: base ?? '',
				adapterVersion: ADAPTER_VERSION,
				publicSiteId: process.env.PUBLIC_SITE_ID ?? null,
				publicSiteUrl: process.env.PUBLIC_SITE_URL ?? null,
				buildIdentity: identity && {
					name: identity.name,
					requiredMarkers: identity.required,
					forbiddenMarkers: identity.forbidden,
					extensions: identity.extensions
				},
				builtAt: new Date().toISOString()
			};
			await writeOutput(site, '_runtime/build-stamp.json', JSON.stringify(stamp, null, 2));
		}
	};
	if (mode === 'php-static') {
		adapter.vite = ({ config }) => ({ plugins: [phpLoads({ routes: config.files.routes })] });
	}
	return adapter as Adapter;
}

/** Check and empty the directories that the build writes to. */
async function prepareTargets(
	outDir: string,
	assetsDir: string,
	sidecarDir: string | null,
	sources: string[]
) {
	assertSafeBuildTarget(outDir, 'out', sources);
	assertSafeBuildTarget(assetsDir, 'assets', sources);
	if (sidecarDir) {
		assertSafeBuildTarget(sidecarDir, 'private server', sources);
		if (isInsideOrSame(assetsDir, sidecarDir) || isInsideOrSame(sidecarDir, assetsDir)) {
			throw new Error('sveltekit-php: private server output must not overlap public assets');
		}
		const entries = await readdir(sidecarDir).catch((): string[] => []);
		if (entries.length > 0 && !entries.includes(SIDECAR_MARKER)) {
			throw new Error('sveltekit-php: refusing to clean an unowned private server directory');
		}
	}
	for (const dir of new Set([outDir, assetsDir, ...(sidecarDir ? [sidecarDir] : [])])) {
		// Windows refuses for a moment while another program looks at the files.
		await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
	}
}

/** Write the page that only starts the client: under the name in `fallback`, and for PHP to use. */
async function writeShell(site: Site, builder: Builder, fallback: string | false) {
	if (fallback === false && !site.needsShell) return;
	const temporary = path.join(site.out, '_runtime', 'shell.html');
	builder.mkdirp(path.dirname(temporary));
	await builder.generateFallback(temporary);
	const html = await readFile(temporary, 'utf8');
	await rm(temporary);
	if (fallback !== false) {
		if (await exists(resolveContainedOutputPath(site.out, fallback, 'fallback'))) {
			site.warn(
				`The fallback replaces another file of the site, /${fallback}. Give it a different name.`
			);
		}
		await writeOutput(site, fallback, /\.php$/i.test(fallback) ? toPhp(html) : html);
	}
	if (site.needsShell || (fallback !== false && isMoved(site))) {
		await writeOutput(site, '_runtime/shell.php', convertShell(site, html));
	}
}
