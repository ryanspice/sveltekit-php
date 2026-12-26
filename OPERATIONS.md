# Repository operations

[AGENTS.md](AGENTS.md) is the shared instruction entry. This runbook covers work in the adapter
checkout; [SCRIPTS.md](SCRIPTS.md) records command effects and [TESTING.md](TESTING.md) selects checks.

## Identify the checkout

Run from the intended repository root before editing or building:

```powershell
git rev-parse --show-toplevel
git remote get-url origin
git branch --show-current
git rev-parse HEAD
git status --short
```

The expected repository is `ryanspice/sveltekit-php`. Verify the actual remote before pushing.
`origin/main` is a local cached ref. When the task needs current remote state, query
`git ls-remote origin refs/heads/main`; this does not establish a deployed version.

## Setup and development

Use pnpm 11.21.0, Node.js 22.17 or later and PHP on PATH. CI uses Node 24.
The frozen install also links Bun 1.2.23 from the store for scripts and bundling. Use
`pnpm run build:adapter` so a different global Bun version cannot change the tracked bundle.
Check the selected runtime with `pnpm exec bun --version`.

Sites need PHP 8.1. Working here needs a PHP branch that still gets security fixes:
[scripts/check-php-runtime.php](scripts/check-php-runtime.php) looks at that before `test:php`.
npm is needed for package and registry checks. Do not change toolchains or credentials merely to
satisfy an unrelated documentation check.

```powershell
pnpm install --frozen-lockfile
pnpm run dev
```

The workspace enables pnpm’s global virtual store. Check its location with `pnpm store path`.
The project keeps dependency links, command shims and local build caches in `node_modules`. Use
`pnpm install` for dependency updates and commit `pnpm-lock.yaml`. For repeat installs with a warm
store, add `--offline` to the frozen install. The store path comes from pnpm on each machine.

Installation runs `prepare` (`svelte-kit sync`) to generate SvelteKit state. A sync failure fails
the hook. The Kit 3 application
configuration lives in [app.config.mjs](app.config.mjs), shared by the Vite/config entry points.

`dev` builds the adapter and the demo app, then starts Vite on port 5173 and PHP on `127.0.0.1:8080`,
which serves `build/`. When a source file changes, of the adapter or the app, it builds both again.
If that fails, the last good build stays in service, so look at the output of the command before you
trust a page on port 8080. `PHP_HOST` and `PHP_PORT` change the address. Stop the command to stop its servers.

On Vite's port, the demo gets data from PHP as well: `server.proxy` in `vite.config.ts` sends `/api` to
PHP, and [php-dev.ts](src/lib/server/php-dev.ts) asks it for the data of pages.

## Build and generated output

```powershell
pnpm run build:adapter
pnpm run build
pnpm run verify:artifacts --strict
pnpm run serve:php
```

The authored adapter lives in `adapter/src/`; `adapter/index.js` and `adapter/declarations/` are
tracked distribution artifacts. `build:adapter` runs both the JavaScript bundle build and the declaration
build, which recreates the declaration directory. Review regenerated artifacts with the source change. Normal app output is
`build/`, in `js-ssr` mode also `build-server/`; E2E variants use `build-e2e-*` and `.svelte-kit-*`. These are
disposable generated directories, separate from private site data. Builds delete and recreate their output.

Keep task captures, preimages, reports and handoffs under the owning repository's `.ai/` tree.
For commands that create OS temporary consumers, set process-local `TEMP`, `TMP` and `TMPDIR`
to a task directory under `.ai/evidence/` before running them. Existing build/test tools also use
their documented generated directories; inspect their outputs and preserve any needed evidence.

`php-static` is the default. Set `ADAPTER_MODE` to `js-ssr` only for a target that can run the
JavaScript sidecar. See [Hosting](docs/HOSTING-CONTRACT.md) for routing and host behavior.

## Root compatibility router

A build brings its own `router.php`. The one in the root of this repository only hands over to it, so that
PHP's server can start before the first build is there, and stays the same one afterwards:

```powershell
php -S 127.0.0.1:8080 -t build router.php
```

It has to end with `return require $router_real;`. The router of a build returns `false` for files that PHP's
server sends by itself, and that has to arrive. Run `pnpm run verify:root-router-parity` after changes to one of
the two. It starts a server with each and compares their answers.

## Variables of the scripts

A finished site reads the [settings in the hosting guide](docs/HOSTING-CONTRACT.md#all-settings). These are for the
demo and the scripts here. Copy [.env.example](.env.example) for the common ones.

| Variable                                            | What it is for                                                                   |
| --------------------------------------------------- | -------------------------------------------------------------------------------- |
| `SK_BASE_PATH`, `DEPLOY_BASE`                       | The path of the demo on its host. The first one wins; an empty value is the root |
| `SK_ORIGIN`                                         | The address of the demo, for its forms                                           |
| `ADAPTER_MODE`                                      | `php-static` or `js-ssr`                                                         |
| `ADAPTER_OUT`, `ADAPTER_ASSETS`                     | The option `out`, and `assets` or the address of a server for them               |
| `ADAPTER_BASE_MODE`, `ADAPTER_FALLBACK`             | The options `baseMode` and `fallback`                                            |
| `PRECOMPRESS`                                       | The option `precompress`                                                         |
| `SVELTEKIT_OUTDIR`                                  | SvelteKit's `outDir`, so that several builds do not get into each other's way    |
| `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PORT`         | Where to upload to over SSH                                                      |
| `DEPLOY_IDENTITY_FILE`                              | The private key for that                                                         |
| `DEPLOY_LOCAL`, `DEPLOY_REMOTE`                     | The folder to upload, and the one to replace                                     |
| `DEPLOY_PROFILE`                                    | A name for the target, in the output                                             |
| `DEPLOY_THRESHOLD_FILES`, `DEPLOY_THRESHOLD_BYTES`  | The share of changed files or bytes, 0 to 1, from which all of them are uploaded |
| `ALPHA_SMOKE_BASE_URL`                              | The deployed demo that `alpha:remote:smoke` asks. No password, no query          |
| `ALPHA_SMOKE_EXPECTED_VERSION`                      | The version that it has to have                                                  |
| `ALPHA_SMOKE_TIMEOUT_MS`, `ALPHA_SMOKE_REPORT_PATH` | How long to wait for an answer, and where the result goes                        |

## Private runtime state

Use [.env.example](.env.example) and [the runtime config example](config/site-runtime.example.json)
as templates. Real values belong in the shell, CI secrets, or ignored local configuration.
Keep databases, private drafts, credentials, and mutable site state outside Git and cloud sync.
Choose a site-specific directory under the platform's private application-data area.

`scripts/Resolve-SiteRuntime.ps1` reads the configured site root; `-Create` creates its directory
tree. Inspect and adapt the example first because it records a developer site, not a universal
machine path. A configured build output must be disposable and separate from persistent state.
Before using `SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS`, verify the resolved output paths stay under a
narrow trusted output root. Allowlisting a parent does not make everything below it safe to delete.

## Release and hosted work

Use the current [alpha release checklist](docs/ALPHA-RELEASE-CHECKLIST.md) for an authorized release. Local
gates produce evidence; they do not publish the package or accept a release. `alpha:report:full` contacts public
APIs and writes a skipped hosted-smoke record. Preserve any existing real-host proof before
regenerating a report with that placeholder step.

`precheck:deploy` checks required deployment variable presence, not host readiness or authority.
Hosted smoke sends requests, including form POSTs, to `ALPHA_SMOKE_BASE_URL`; use an approved
fixture target. The [dev-host wrapper](docs/ALPHA-HOSTED-DEV-PROOF.md) uploads with `--apply` and replaces the
remote files. Verify the target, source build, rollback copy, and established authorization before using it.
A successful build does not establish deployment configuration, host behavior or permission to upload.
