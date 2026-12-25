/** Serve a finished build to look at it: `bun run serve:e2e build-e2e-js-ssr-root [port]`. */
import { serveBuild } from './utils/serve-build.mjs';

const [outDir = 'build-e2e-php-static', port = '8080'] = process.argv.slice(2);
const site = await serveBuild(outDir, { port: Number(port) });
console.log(`${outDir} (${site.mode}): ${site.url}/`);
for (const signal of ['SIGINT', 'SIGTERM']) {
	process.on(signal, async () => {
		await site.stop();
		process.exit();
	});
}
