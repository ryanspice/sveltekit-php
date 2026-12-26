/** The builds of the demo app that the checks need. `pnpm run build:e2e` makes them. */
export const builds = [
	{ out: 'build-e2e-php-static', mode: 'php-static', base: '', baseMode: 'fixed' },
	{
		out: 'build-e2e-php-static-fallback',
		mode: 'php-static',
		base: '/dev/sveltekit',
		baseMode: 'fixed'
	},
	{
		out: 'build-e2e-php-static-base-auto',
		mode: 'php-static',
		base: '/test-subdirectory',
		baseMode: 'auto',
		precompress: true
	},
	{
		out: 'build-e2e-js-ssr-root',
		mode: 'js-ssr',
		base: '',
		baseMode: 'fixed',
		precompress: true
	},
	{ out: 'build-e2e-js-ssr-subdir', mode: 'js-ssr', base: '/dev/sveltekit', baseMode: 'fixed' }
];
