# Changelog

## 2.0.0-alpha.1 — 2026-12-26 (GitHub prerelease)

- Large sites spend less time finding routes, reading directories and writing build files. PHP skips unrelated
  route groups and avoids extra work when encoding ordinary page data.
- A rejected upload no longer times out the next request on the Node connection. Streaming responses release
  backpressure listeners as they go.
- PHP rejects oversized files before calling a handler. A multipart POST that PHP has already consumed
  needs a known length. The proxy reports upstream timeouts and incomplete responses before sending data.
- Errors from PHP page loads, actions and endpoints override a public cache policy with `private, no-store`.
  Negotiated page errors also vary by `Accept`.
- With a custom `out`, the client files now go there too unless you specify `assets`. The adapter checks
  route collisions against a custom `appDir` and Apache only revalidates the intended data filenames.
- The deployment tool uses one file list for every transfer and cleanup. It keeps required PHP files
  and their deny rule. A dry run always stops before uploading or updating the cache.
- Contributors can use a frozen pnpm install with the shared package store. The install supplies the pinned
  Bun compiler. The PHP host needs no new tools.

## 2.0.0-alpha.0 — 2026-12-25 (unpublished)

The build and the PHP runtime are new. Route files stay as they are in most projects. The
[migration notes](docs/MIGRATION-2.0.md) say what to change around them.

New:

- Pages get their data from PHP also when a visitor comes by a link in the app, without a JavaScript file next to
  the PHP one. SvelteKit 3 does this by itself. SvelteKit 2 needs the plugin `phpLoads()`.
- A PHP load runs again only when something changed that it depends on, as in SvelteKit. `depends()` works.
- Guards in `+layout.server.php`, or in code at the top of a file, count for pages, data, forms and links.
- The event of loads, actions and endpoints is the same, and has `setHeaders` and `getClientAddress` as well.
- An app's own `static/.htaccess` goes in front of the generated rules.
- `paths.origin` and `csrf.trustedOrigins` in the config of SvelteKit also apply to PHP.
- `+error.svelte` shows errors from PHP, and `src/error.html` where there is no client.
- `baseMode: 'auto'` works for whole sites: one build runs in any folder.
- There are rules for nginx. Every build of the demo runs on Apache and nginx in the tests.
- `vite build --watch` builds again after a change to PHP.

Better:

- A site has fewer files and answers with less PHP. The demo went from 333 to 246 files, and the adapter from 256 to
  90 KB. A page with data from PHP takes about half the time in PHP: 0.14 ms instead of 0.28, with PHP 8.3 on Linux.
  Other requests take the same time as before, with less memory.
- Pages have an `ETag`, and addresses need no redirect to a slash.
- The PHP and Node servers pass on parts of an answer when they come, and stop when the visitor leaves.
- The build names route files that nothing runs, values that cannot reach a page, and names that would collide.
- A project may be in a folder such as `/var/www` or `Documents`. The adapter refused to build there.

Fixed since 1.1.0-alpha.0:

- Trailing-slash redirects stay on the site.
- Only a PHP file's own handlers are renamed. Calls such as `$document->load()`, methods, strings and comments keep
  their text, in `js-ssr` as well.
- `+server.php` works in folders with parameters or groups. A parameter matcher on such an endpoint stops the build.
- Data and form actions work on pages with parameters.
- `router.php` follows SvelteKit's order of routes. A prerendered page is not replaced by one with parameters.
- The data of a layout is in the position that SvelteKit gives it.

Gone: the options `ssr`, `omitUnusedBridges` and `precomputeHydration`, the address `/__action`, and the headers
`X-SvelteKit-PHP-Page-Mode` and `X-SvelteKit-PHP-SSR`.

## 1.1.0-alpha.0 — 2026-10-06 (unpublished)

- Add backward-compatible SvelteKit 3 adapter support alongside SvelteKit 2. Normalize the flat Kit 3 builder configuration without mutating the upstream builder.
- Generate Kit 3's server instance for the JavaScript SSR sidecar; retain Kit 2's manifest and Server bootstrap.
- Initialize sidecar server asset reads and run server instrumentation before application code, including Kit 3's environment initializer.
- Stop generating PHP stubs that shadow JavaScript endpoints in `js-ssr`; preserve request bodies and cookies through the PHP proxy to the sidecar.
- Serve the sidecar mode's prerendered homepage under a fixed deployment base; forward mutative homepage requests to Node.
- Reject Kit 3 `.remote.svelte.js`/`.remote.svelte.ts` modules under the existing unsupported remote-functions policy.
- Add packed consumer TypeScript, real build, generated PHP syntax and HTTP fixtures for both modes at root and `/sites/cos`.

This minor alpha adds compatibility without changing adapter options or requiring existing Kit 2 consumers to migrate. Publication, hosted acceptance and CoS production acceptance remain separate gates.
