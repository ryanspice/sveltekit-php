# Versions of SvelteKit

The adapter works with SvelteKit 2 and 3. Every change runs with these versions. The package is packed and
installed into new projects for that, in both modes, at the root of a host and in a folder:

| SvelteKit | Svelte | Vite  | Svelte plugin | TypeScript |
| --------- | ------ | ----- | ------------- | ---------- |
| 3.7.0     | 5.63.0 | 8.4.6 | 7.4.0         | 6.0.3      |
| 3.1.0     | 5.57.2 | 8.3.5 | 7.3.1         | 6.0.3      |
| 2.70.4    | 5.57.2 | 7.3.7 | 6.2.1         | 5.9.3      |

`pnpm run test:kit-compatibility` does that, and `scripts/smoke-kit-compatibility.mjs` has the list. The demo app of
this repository uses the versions in the first line.

On 2026-12-25, an app made from the examples in the [README](../README.md) and in
[PHP in your routes](PHP-ROUTES.md) also ran with SvelteKit 2.8.0 (Svelte 5.2, Vite 5.4) and 2.0.0 (Svelte 4.2,
Vite 5.0). These are not part of the tests for every change.

## What is different

|                                   | SvelteKit 3                                       | SvelteKit 2                                                             |
| --------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------- |
| The config is in                  | `vite.config.js`, as options of `sveltekit()`     | `svelte.config.js`, under `kit`                                         |
| The client knows about PHP loads  | by itself                                         | with the plugin `phpLoads()` in `vite.config.js`                        |
| The address of the site           | `paths.origin`, or `SK_ORIGIN` on the host        | `SK_ORIGIN` on the host. `prerender.origin` is not used                 |
| Forms from other sites            | `csrf.trustedOrigins`                             | also `csrf.checkOrigin: false`, which turns the check off               |
| Node, for the build and `js-ssr`  | 22.17 or newer                                    | what your version asks for; the server of `js-ssr` needs 18.17 or newer |

To move an app from 2 to 3, follow SvelteKit's
[migration guide](https://svelte.dev/docs/kit/migrating-to-sveltekit-3). For the adapter, only the place of its
options changes, and `phpLoads()` can go.

## One project, two builds

A project can have a marketing site for a PHP host and an app that needs Node. Give each its own routes folder,
`outDir` and `out`, choose between them with a variable in the config, and use this adapter in `php-static` mode for
the first. The second keeps its adapter for Node. Endpoints in JavaScript that read files on the server belong
to it: `php-static` does not run them.

For a site under a path such as `/sites/cos`, set `paths.base`. An `appDir` of its own, such as `cos-app`, keeps its files
apart from those of another app on the same domain.

## Earlier records

The receipts of [October 23](https://github.com/ryanspice/sveltekit-php/blob/main/docs/security/implementation-20261023.md) and [October 25](https://github.com/ryanspice/sveltekit-php/blob/main/docs/security/kit3-migration-20261025.md)
have the results for version 1 of the adapter. The one of October 6, for `1.1.0-alpha.0`, is in the history of this file.
