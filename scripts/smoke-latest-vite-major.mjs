/** Like smoke-latest-same-major.mjs, and with the latest Vite and Svelte plugin as well. */
import { smokeLatest } from './smoke-latest-same-major.mjs';

await smokeLatest({
	lane: 'latest-vite-major',
	majors: { svelte: 5, '@sveltejs/kit': 3, '@sveltejs/vite-plugin-svelte': 7, vite: 8 }
});
