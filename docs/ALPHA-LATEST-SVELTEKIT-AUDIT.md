# Latest Svelte and SvelteKit compatibility audit

The original audit covered 2.0.0-alpha.0 on 2026-12-24. The four build package versions were rechecked for 2.0.0-alpha.1 on 2026-12-26 UTC. Evidence marker: `latest-sveltekit-compatibility-audit`.

This audit compares the adapter with the official SvelteKit guidance and with the packages that npm
had on this date. The audit for 1.0.2-alpha, from 2026-08-24, is in the Git history of this file.

## Sources checked

- SvelteKit: [writing adapters](https://svelte.dev/docs/kit/writing-adapters),
  [adapters](https://svelte.dev/docs/kit/adapters),
  [building your app](https://svelte.dev/docs/kit/building-your-app),
  [page options](https://svelte.dev/docs/kit/page-options),
  [project types](https://svelte.dev/docs/kit/project-types) and
  [remote functions](https://svelte.dev/docs/kit/remote-functions)
- Svelte: [migration guide](https://svelte.dev/docs/svelte/v5-migration-guide) and
  [browser support](https://svelte.dev/docs/svelte/browser-support)
- The source of SvelteKit 3.7.0, 3.1.0 and 2.70.3, for data requests, actions, endpoints and the
  build API
- `npm view` for the versions below
- [The policy on remote functions](REMOTE-FUNCTIONS-ALPHA-POLICY.md)

## Latest package snapshot

| Package | npm latest | Current repo range | Alpha support stance |
| --- | ---: | --- | --- |
| `svelte` | `5.63.0` | `^5.63.0` | Green. The demo, the browser tests and the packed fixtures use it. |
| `@sveltejs/kit` | `3.7.0` | `^3.7.0` | Green. The demo, the browser tests and the packed fixtures use it. |
| `@sveltejs/vite-plugin-svelte` | `7.4.0` | `^7.4.0` | Green. Part of the same builds. |
| `vite` | `8.4.6` | `^8.4.6` | Green. Part of the same builds. |

Packages that use the adapter may have SvelteKit 2 or 3. `pnpm run test:kit-compatibility` installs
the packed adapter into apps with SvelteKit 3.7.0, 3.1.0 and 2.70.4, builds them in both modes, at
the root and in a folder, and reads their pages over HTTP.

Latest package snapshot freshness is enforced by `pnpm run verify:latest-sveltekit-audit`
(`scripts/verify-latest-sveltekit-audit.mjs`). It compares this table with `npm view`, and fails
once npm has a newer version.

Latest same-major build compatibility is enforced by `pnpm run alpha:latest-same-major:smoke`
(`scripts/smoke-latest-same-major.mjs`, the "Latest same-major fixture smoke"). It packs the
adapter, installs it next to the latest Svelte 5 and SvelteKit 3, and checks the built page.
`pnpm run alpha:latest-vite-major:smoke` (`scripts/smoke-latest-vite-major.mjs`, evidence marker
`latest-vite-major-validation`) does the same with the latest Vite 8 and Svelte plugin 7.

## Official adapter snapshot

| Package | npm latest | Alpha parity stance |
| --- | ---: | --- |
| `@sveltejs/adapter-node` | `6.0.8` | Yellow. The model for origin, forwarded headers, client address and body limits, which the PHP runtime now has as well. |
| `@sveltejs/adapter-static` | `4.0.2` | Green. The model for prerendered output, the fallback page and `strict`. |
| `@sveltejs/adapter-cloudflare` | `10.1.0` | Yellow. The model for `event.platform`. Bindings have no counterpart in PHP. |
| `@sveltejs/adapter-netlify` | `7.1.2` | Yellow. Compared for forms and platform context only. |
| `@sveltejs/adapter-vercel` | `7.0.5` | Yellow. Per-route configuration, ISR and image optimization are not offered. |
| `@sveltejs/adapter-auto` | `10.0.0` | Yellow. PHP hosts cannot be detected, so the adapter is always chosen explicitly. |

## Compatibility matrix

| Area | Current status | Still open |
| --- | --- | --- |
| Adapter API | Green. `name`, `adapt`, `supports` and `emulate` are used as documented. SvelteKit 3.7 marks `emulate` as deprecated and removes it in its next major version. | Move `event.platform.php` to its successor once there is one. |
| Data requests | Green. `x-sveltekit-invalidated`, redirects, expected errors and streamed values answer as SvelteKit's own server does. | – |
| Form actions | Green. Named actions, `fail`, `redirect` and `error` work with and without JavaScript. | Without JavaScript, a page that only the browser renders cannot show the result of its form. |
| Endpoints | Green. HEAD, OPTIONS, 405 with `Allow`, and content negotiation with a page at the same address follow SvelteKit. | – |
| Origin check | Green. Forms from other sites are refused, `text/ping` included, as in SvelteKit 3.7. | – |
| `csr = false` and prerendering | Green. Such pages have no script at all. | – |
| Page data types | Green for JSON values, dates and deferred values. | Other classes stop with a clear error, as they do in SvelteKit without a `transport` hook. |
| `$app/server.read` | Green in `js-ssr`. `php-static` refuses it at build time with an explanation. | – |
| Instrumentation | Green in `js-ssr`, through `supports`. | – |
| Remote functions and newer Kit features | Yellow. `remote-functions-alpha-policy` refuses `kit.experimental.remoteFunctions` and `.remote.*` files. | Their HTTP endpoints have no PHP counterpart. |
| Vite 8 and vite-plugin-svelte 7 | Green. The repository itself builds with them. | – |

## Live blog consumer evidence

These are observations from July 1, 2026, with version 1 of the adapter. They have not been repeated
for version 2. A hosted test of this build is still pending.

| Evidence | Result |
| --- | --- |
| Homepage of `blog.ryanspice.com` | `200`, with its own metadata, and without `sveltekit:start`, `<script type="module"` or `__sveltekit` |
| `robots.txt` and `sitemap.xml` | `200`, with sitemap and hreflang entries |
| `seo_audit_python` | Report `blog.ryanspice.com-root-20260701T060746Z-v0_4_9`: 28 pages, score `91`, grade `A-` |

## Before a stable release

- Repeat the hosted test with 2.0.0-alpha.1, on Apache and on the host that will serve it.
- Keep remote functions refused until PHP can answer them.
- Keep the checks above green on the versions of the day.
