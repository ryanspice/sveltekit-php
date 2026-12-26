export interface AdapterOptions {
	/** Production runtime strategy. Defaults to `php-static`. */
	mode?: AdapterMode;
	/** Generated route/runtime output directory. */
	out?: string;
	/** Client asset output directory (defaults to out), or an absolute asset URL. */
	assets?: string;
	/** Generate Brotli and gzip variants for emitted assets. */
	precompress?: boolean;
	/** Let the browser render pages that have no file. True writes `200.html`, a string names the file. */
	fallback?: boolean | string;
	/** Fail instead of warning when safety or compatibility checks fail. */
	strict?: boolean;
	/** Fixed public base path such as `/sites/example.test`. */
	basePath?: string;
	/** Use the configured base path, or the folder that the site is in on the host (`php-static`). */
	baseMode?: 'fixed' | 'auto';
	/** Optional markers used to reject a build from the wrong consumer repository. */
	buildIdentity?: BuildIdentityContract | false;
}

export type AdapterMode = 'php-static' | 'js-ssr';

export interface BuildIdentityContract {
	name?: string;
	required?: string[];
	forbidden?: string[];
	extensions?: string[];
}

/** @internal Reduced route shape used by adapter implementation helpers. */
export interface Route {
	id: string;
	pattern: RegExp;
	prerender: boolean | 'auto';
	page?: { methods: string[] };
	api?: { methods: string[] };
}

/** @internal Reduced builder shape used internally; the public factory returns SvelteKit's Adapter. */
export interface Builder {
	log: {
		minor(msg: string): void;
		warn(msg: string): void;
		error(msg: string): void;
	};
	rimraf(dir: string): void;
	mkdirp(dir: string): void;
	getBuildDirectory(name: string): string;
	getServerDirectory?(): string;
	writeClient(dest: string): string[];
	writePrerendered(dest: string): void;
	copy(src: string, dest: string): void;
	compress(dest: string): Promise<unknown> | void;
	generateFallback(fallbackSrc: string): Promise<void> | void;
	generateEnvModule?(): void;
	writeServer(dest: string): void;
	generateManifest(options?: { relativePath: string }): string;
	generateServerInstance?: (dest: string, options?: { serverDirectory: string }) => void;
	hasServerInstrumentationFile?: () => boolean;
	createInstrumentationInitializer?: (options: {
		outputDirectory: string;
		serverDirectory: string;
	}) => string;
	instrument?: (options: {
		entrypoint: string;
		instrumentation: string;
		start: string;
		initializer?: string;
		module: { exports: string[] };
	}) => void;
	config: {
		kit: {
			appDir?: string;
			files: { routes: string; assets?: string; lib?: string; errorTemplate?: string };
			paths: { base: string; assets?: string; origin?: string; relative?: boolean };
			csrf?: { checkOrigin?: boolean; trustedOrigins?: string[] };
		};
	};
	routes: Route[];
	prerendered: {
		pages: Map<string, { file: string }>;
		assets?: Map<string, { type: string }>;
		redirects?: Map<string, { status: number; location: string }>;
	};
}
