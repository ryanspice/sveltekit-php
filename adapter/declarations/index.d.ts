import type { Adapter } from '@sveltejs/kit';
import type { AdapterOptions } from './types.js';
export { phpLoads } from './build/vite.js';
export type { PhpLoadsPlugin } from './build/vite.js';
export type { AdapterMode, AdapterOptions, BuildIdentityContract } from './types.js';
export default function sveltekitPhpAdapter(options?: AdapterOptions): Adapter;
