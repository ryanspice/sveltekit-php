import app from './vite.config.ts';

/** Settings for `pnpm run test:unit`. */
export default {
	...app,
	test: {
		// Most of these tests start servers, which takes a while when the computer is busy.
		testTimeout: 60_000,
		hookTimeout: 60_000
	}
};
