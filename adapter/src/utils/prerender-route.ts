import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Builder, Route } from '../types.js';

interface KitPage {
	id: string;
	pattern: RegExp;
	page: { layouts: (number | undefined)[]; leaf: number } | null;
	params: { matcher?: string }[];
}

/**
 * Kit has already run the application's parameter matchers and sorted routes
 * during prerendering. Confirm that the one rendered node chain belongs to
 * the route whose dependencies we checked. Never infer this from regex priority
 * alone, execute matchers a second time or use this to omit a PHP bridge.
 */
export function confirmsRenderedRoute(
	routes: Map<string, KitPage>,
	matches: Route[],
	selected: Route,
	nodeIds: number[]
): boolean {
	let matcher = false;
	let owners = 0;
	for (const candidate of matches) {
		const entry = routes.get(candidate.id);
		if (
			!entry?.page ||
			entry.pattern.source !== candidate.pattern.source ||
			entry.pattern.flags !== candidate.pattern.flags
		)
			return false;
		matcher ||= entry.params.some((p) => !!p.matcher);
		const { layouts, leaf } = entry.page;
		const chain = [...layouts.filter((id) => id !== undefined), leaf];
		if (chain.length === nodeIds.length && chain.every((id, i) => id === nodeIds[i])) {
			if (candidate.id !== selected.id) return false;
			owners++;
		}
	}
	return matcher && owners === 1;
}

async function readKitRoutes(builder: Builder) {
	try {
		// Kit 2 nests the routing table under "_". Kit 3 exposes it directly.
		// Use only the full server manifest from this build, never a reduced
		// deployment manifest with reindexed nodes or omitted prerenders.
		if (!builder.getServerDirectory) return null;
		const file = path.join(builder.getServerDirectory(), 'manifest-full.js');
		// Bun on Windows drops the query when resolving file: URLs. Use a
		// native absolute path there so a rebuild cannot reuse the old table.
		const native = process.platform === 'win32' && process.versions.bun;
		if (native && /[?#]/.test(file)) return null;
		const location = native ? path.resolve(file) : pathToFileURL(file).href;
		const hash = createHash('sha256')
			.update(await readFile(file))
			.digest('hex');
		const { manifest } = await import(/* @vite-ignore */ location + '?build=' + hash);
		const entries: KitPage[] = (manifest._ ?? manifest).routes;
		const routes = new Map<string, KitPage>();
		for (const entry of entries) {
			if (
				routes.has(entry.id) ||
				!(entry.pattern instanceof RegExp) ||
				!Array.isArray(entry.params)
			)
				return null;
			if (
				entry.page &&
				(!Array.isArray(entry.page.layouts) ||
					entry.page.layouts.some((id) => id !== undefined && !Number.isSafeInteger(id)) ||
					!Number.isSafeInteger(entry.page.leaf))
			)
				return null;
			if (
				entry.params.some((p) => !p || (p.matcher !== undefined && typeof p.matcher !== 'string'))
			)
				return null;
			routes.set(entry.id, entry);
		}
		return routes;
	} catch {
		// Optional build metadata. Unknown Kit layouts retain runtime hydration.
		return null;
	}
}

/** Cache only within one adapt() call, and only load for real matcher overlaps. */
export function createPrerenderProof(builder: Builder) {
	let pending: ReturnType<typeof readKitRoutes> | undefined;
	return async (matches: Route[], selected: Route, ids?: number[]) => {
		if (matches.length === 1) return matches[0].id === selected.id;
		if (!ids?.length || !matches.some((route) => route.id.includes('='))) return false;
		const routes = await (pending ??= readKitRoutes(builder));
		return !!routes && confirmsRenderedRoute(routes, matches, selected, ids);
	};
}
