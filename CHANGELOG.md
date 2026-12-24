# Changelog

## Unreleased

- Keep trailing-slash redirects on the site.
- Rename only a PHP file's own handlers. Calls such as `$document->load()`, methods, strings and comments keep their text, in `js-ssr` as well.
- Run `+server.php` endpoints in folders with parameters or groups in `php-static`. A parameter matcher on such an endpoint stops a strict build.
- Serve page data and form actions for pages with parameters, with their parameters.
- Follow SvelteKit's route order in `router.php`. A prerendered or client-only page is no longer replaced by a page with parameters.
- Open pages that are not prerendered with the configured fallback instead of the home page, and answer `SK_Redirect` and `SK_Error` from their loads.
- Give layout data the position SvelteKit uses. A `+layout.server.php` in a folder without a SvelteKit layout always runs.
- Correct the README's endpoint example.

## 1.1.0-alpha.0 — 2026-10-06 (unpublished)

- Add backward-compatible SvelteKit 3 adapter support alongside SvelteKit 2. Normalize the flat Kit 3 builder configuration without mutating the upstream builder.
- Generate Kit 3's server instance for the JavaScript SSR sidecar; retain Kit 2's manifest and Server bootstrap.
- Initialize sidecar server asset reads and run server instrumentation before application code, including Kit 3's environment initializer.
- Stop generating PHP stubs that shadow JavaScript endpoints in `js-ssr`; preserve request bodies and cookies through the PHP proxy to the sidecar.
- Serve the sidecar mode's prerendered homepage under a fixed deployment base; forward mutative homepage requests to Node.
- Reject Kit 3 `.remote.svelte.js`/`.remote.svelte.ts` modules under the existing unsupported remote-functions policy.
- Add packed consumer TypeScript, real build, generated PHP syntax and HTTP fixtures for both modes at root and `/sites/cos`.

This minor alpha adds compatibility without changing adapter options or requiring existing Kit 2 consumers to migrate. Publication, hosted acceptance and CoS production acceptance remain separate gates.
