import { spawnSync } from 'node:child_process';
import { fixture } from '../helpers/runtime-security';
import { describe, expect, it } from 'vitest';
import {
	confirmsRenderedRoute,
	createPrerenderProof
} from '../../adapter/src/utils/prerender-route.ts';
import type { Builder } from '../../adapter/src/types.ts';

const brief = { id: '/briefs/[slug]', pattern: /^\/briefs\/([^/]+?)\/?$/, prerender: true };
const lang = { id: '/[lang=lang]/[slug]', pattern: /^\/([^/]+?)\/([^/]+?)\/?$/, prerender: true };
const matches = [brief, lang];
const entries = () =>
	new Map(
		matches.map((route, i) => [
			route.id,
			{
				...route,
				page: { layouts: [0, undefined, 3], leaf: 5 + i },
				params: i ? [{ matcher: 'lang' }] : []
			}
		])
	);

describe('prerendered route proof', () => {
	it('invalidates a same-path manifest between Bun builds', () => {
		const { root } = fixture();
		// Exercise the real module loader, outside Vitest's transform cache.
		const script = `
			import { writeFileSync } from 'node:fs';
			import { join } from 'node:path';
			import { createPrerenderProof } from './adapter/src/utils/prerender-route.ts';
			const root = process.env.KIT_TEST_OUTPUT;
			const routes = [{ id: '/briefs', pattern: /briefs/ }, { id: '/[lang=lang]', pattern: /(.+)/ }];
			for (const leaf of [2, 3]) {
				const entries = routes.map(({ id, pattern }, i) => ({
					id, pattern, params: i ? [{ matcher: 'lang' }] : [], page: { layouts: [0], leaf: leaf + i }
				}));
				const text = JSON.stringify(entries, (key, v) => key === 'pattern' ? v.source : v);
				writeFileSync(join(root, 'manifest-full.js'), 'export const manifest = { routes: ' + text + '.map(r => ({ ...r, pattern: new RegExp(r.pattern) })) }');
				const prove = createPrerenderProof({ getServerDirectory: () => root });
				if (!await prove(routes, routes[0], [0, leaf])) throw Error('stale manifest');
			}
		`;
		const result = spawnSync('bun', ['-e', script], {
			encoding: 'utf8',
			env: { ...process.env, KIT_TEST_OUTPUT: root }
		});
		expect(result.status, result.error?.message ?? result.stderr).toBe(0);
	});
	it('checks both the selected leaf and the ordered layout chain', () => {
		expect(confirmsRenderedRoute(entries(), matches, brief, [0, 3, 5])).toBe(true);
		expect(confirmsRenderedRoute(entries(), matches, lang, [0, 3, 6])).toBe(true);
		for (const ids of [[0, 3, 6], [0, 5], [3, 0, 5], [0, 3, 7], []]) {
			expect(confirmsRenderedRoute(entries(), matches, brief, ids)).toBe(false);
		}
	});
	it('fails closed on missing, stale, ambiguous or non-matcher metadata', () => {
		const missing = entries(),
			stale = entries(),
			conflict = entries(),
			plain = entries();
		missing.delete(lang.id);
		stale.get(brief.id)!.pattern = /^\/old/;
		conflict.get(lang.id)!.page.leaf = 5;
		plain.get(lang.id)!.params = [];
		for (const routes of [missing, stale, conflict, plain]) {
			expect(confirmsRenderedRoute(routes, matches, brief, [0, 3, 5])).toBe(false);
		}
	});
	it('reads optional metadata at most once per build and only for matcher overlaps', async () => {
		let reads = 0;
		const proof = createPrerenderProof({
			getServerDirectory() {
				reads++;
				throw Error('missing');
			}
		} as unknown as Builder);
		expect(await proof([brief], brief)).toBe(true);
		expect(await proof(matches, brief)).toBe(false);
		expect(await proof([brief, { ...lang, id: '/[slug]/[other]' }], brief, [0, 3, 5])).toBe(false);
		expect(reads).toBe(0);
		for (const route of matches) expect(await proof(matches, route, [0, 3, 5])).toBe(false);
		expect(reads).toBe(1);
	});
});
