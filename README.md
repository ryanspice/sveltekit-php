# SvelteKit PHP Adapter

**Keep SvelteKit's frontend workflow when your deployment target is PHP hosting.**

[Choose a mode](#choose-the-host-you-actually-need) · [Project intent](INTENT.md) · [Agent guide](AGENTS.md) · [Security and update plan](docs/MODERNIZATION.md) · [Compatibility evidence](docs/SVELTEKIT-3-COMPATIBILITY.md)

PHP hosting is widely available, and many sites already have PHP endpoints, forms, and operational knowledge. This adapter connects that environment to SvelteKit's build and frontend tooling: prerendered documents and PHP handlers for ordinary PHP hosts, with a separate JavaScript sidecar when request-time Svelte SSR is needed.

The interesting engineering work lives at the boundary: matching routes, protecting server files, preserving cookies and base paths, and producing a package consumers can verify. The fixtures and hosting contract make those choices inspectable.

**Current status:** local `1.1.0-alpha.7` candidate, unpublished. October 23 registry inspection found only `latest → 1.0.1`, with no `alpha` tag. Private sidecar output, PHP action-origin checks, and sidecar proxy/body boundaries are implemented in source. The working tree contains a Kit 3 development-app migration candidate; final multipart, generated-artifact and browser acceptance remain pending. See the [migration receipt](docs/security/kit3-migration-20261025.md) and earlier [security implementation receipt](docs/security/implementation-20261023.md). Hosted proof and publication remain open.

Alpha.7 decodes each standard PHP page template once and releases temporary
serialization tables as soon as each conversion finishes. It retains the
navigation data format and the existing page entry points.

Alpha.6 introduced sharing of repeated layout data when parameter matchers give
several routes the same URL pattern. It checks the page SvelteKit actually rendered.
Use `precomputeHydration: false` or a build-time pathname predicate to skip the
GET shortcut on routes excluded by a site. See the [hosting contract](docs/HOSTING-CONTRACT.md)
for the private module deployment order.

## Choose the host you actually need

| Mode         | What runs in production                                                   | Good fit                                                           | Boundary                                                                      |
| ------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `php-static` | Prerendered documents/assets plus PHP data, action, and endpoint handlers | Static sites and PHP-backed interactions on standard PHP hosting   | Request-time Svelte document SSR is outside this mode.                        |
| `js-ssr`     | PHP frontend proxy plus a persistent JavaScript SSR sidecar               | Dynamic Svelte documents and streaming where the host can run Node | Requires a Node process, a private server bundle, and proxy/origin hardening. |

```mermaid
flowchart LR
  Source[SvelteKit project] --> Build[Adapter build]
  Build --> Static[Prerendered HTML and assets]
  Build --> PHP[PHP data / actions / endpoints]
  Build --> JS[Optional private JavaScript sidecar]
  Browser[Browser] --> Host[Apache or Nginx with PHP]
  Host --> Static
  Host --> PHP
  Host --> JS
```

Kit 2 and Kit 3 have separate configuration and pinned fixture lanes. Remote functions remain explicitly unsupported. A peer range, a passing build, and real-host acceptance answer different questions. EFSDB's use of imported static output is narrower than the adapter's own modes; see [EFSDB](https://github.com/ryanspice/efsdb).

## Start here

For the published package, inspect the current release before selecting it:

```powershell
npm view sveltekit-php dist-tags --json
npm view sveltekit-php@1.0.1 version
```

The guide below describes the current source candidate. Its newer compatibility features are not established for the older published package. For development, use this checkout's Bun workflow and a security-patched PHP runtime; run the package/consumer gates before distributing a candidate. Do not copy a nonexistent `@alpha` installation command.

For contributors and coding agents, begin with [INTENT.md](INTENT.md) and [AGENTS.md](AGENTS.md). Pick one owned task, include generated-package verification, and return a focused patch/authorized commit with a current receipt.

<details>
<summary>Source-candidate setup, configuration, recipes, and full verification guide</summary>

This project implements a **SvelteKit adapter for PHP**, allowing you to deploy SvelteKit applications to standard PHP hosting environments (Apache, Nginx, Shared Hosting) while maintaining a modern development experience.

Current package track: `1.1.0-alpha.7`. See [SvelteKit 2/3 compatibility and CoS integration](docs/SVELTEKIT-3-COMPATIBILITY.md).

## Working in this repository

Start with [AGENTS.md](AGENTS.md) for shared contributor instructions. Use
[OPERATIONS.md](OPERATIONS.md) for setup and build work, [SCRIPTS.md](SCRIPTS.md) for command
effects, [TESTING.md](TESTING.md) for checks, and [POLICIES.md](POLICIES.md) for project invariants.
Tool-specific instruction files route to the same guidance.

## Support Policy

- Current code compatibility floor: PHP 8.1+; this does not establish security support for an end-of-life branch.
- Production requires a supported, patched PHP branch. Prefer patched 8.4/8.5 after host acceptance; see the [PHP support calendar](https://www.php.net/supported-versions.php) and [October 21 security advisory](https://www.php.net/archive/2026.php#2026-10-21-5).
- Supported hosting styles: Apache, Nginx, shared hosting, and PHP-FPM-backed hosts
- `php-static` is the deployment default
- `js-ssr` is JavaScript-sidecar SSR behind PHP
- Prerendered SSR still hydrates unless the app exports `csr = false`; use the build identity contract below for static skins where client data must not downgrade the deployed theme or tenant
- SvelteKit remote functions (`kit.experimental.remoteFunctions` and `.remote.*` files) are unsupported in the current alpha and fail the build; see [`docs/REMOTE-FUNCTIONS-ALPHA-POLICY.md`](docs/REMOTE-FUNCTIONS-ALPHA-POLICY.md)
- Historical audit notes under `docs/AUDIT-*` and `docs/CHAT-*` are archival snapshots, not the current contract
- Live example: [blog.ryanspice.com](https://blog.ryanspice.com) uses this adapter for its PHP-hosted release path
- Adapter landscape and competitive positioning: [`docs/ADAPTER-LANDSCAPE.md`](docs/ADAPTER-LANDSCAPE.md)
- Adapter feature catalogue and backlog: [`docs/ADAPTER-FEATURE-CATALOG.md`](docs/ADAPTER-FEATURE-CATALOG.md)
- PHP hosting contract: [`docs/HOSTING-CONTRACT.md`](docs/HOSTING-CONTRACT.md)
- RC production-consumer proof: [`docs/RC-CONSUMER-PROOF.md`](docs/RC-CONSUMER-PROOF.md)
- Dev adapter boundary: [`docs/DEV-ADAPTER-BOUNDARY.md`](docs/DEV-ADAPTER-BOUNDARY.md)
- CMS recipes: [`docs/recipes/wordpress.md`](docs/recipes/wordpress.md) and [`docs/recipes/composer-bootstrap.md`](docs/recipes/composer-bootstrap.md)
- License: MIT

## 🌟 Key Features

- **Hybrid Development**: Run Vite (HMR) and PHP (Backend) simultaneously.
- **SSR Data Bridge**: Fetches `+page.server.php` data seamlessly in development.
- **Production Modes**:
  - `php-static`: Prerendered shell + PHP data/action bridge (Traditional PHP hosting).
  - `js-ssr`: PHP frontend proxy + JavaScript SSR sidecar (Full SSR + Streaming).

`js-ssr` is the SSR mode string. It uses a JavaScript SSR sidecar behind the PHP entrypoint.

Mode choice:

- Choose `php-static` for prerendered static/blog/marketing pages and PHP-hosted form actions, data, and endpoint helpers.
- Choose `php-static` with `prerender = true` and `csr = false` when the deployed HTML must stay static with no client hydration repaint.
- Choose `js-ssr` when a route needs request-time Svelte document SSR, exact streamed/deferred behavior, or dynamic document rendering beyond PHP static shims.
- Do not choose this adapter for SvelteKit remote functions yet; they are intentionally blocked until PHP generated-endpoint routing proof exists.

- **API Proxy**: `/api/*` routes are automatically handled by PHP.

---

## 🚀 Getting Started

### Prerequisites

- **Development checkout:** Node.js >=22.17 and Bun. The checkout uses Kit 3, Vite 8, Svelte 5 and TypeScript 6. Consumers follow their selected Kit version's runtime requirements; the adapter retains its Kit 2/3 peer range.
- **PHP 8.1+** (Available in your system PATH)

### Select a source-candidate package

Build and verify this checkout, then use a reviewed local package tarball in a disposable consumer. The October 23 registry has no `alpha` dist-tag; publication and hosted acceptance are still required. The published `1.0.1` package and this `1.1.0-alpha.7` source candidate have different evidence. The [compatibility guide](docs/SVELTEKIT-3-COMPATIBILITY.md) documents the packed-consumer fixture workflow.

For SvelteKit 2, configure `svelte.config.js` (Kit 3 uses `sveltekit({ adapter: adapter() })` in `vite.config.js`; see the compatibility guide):

```js
import adapter from 'sveltekit-php';

export default {
	kit: {
		adapter: adapter({
			mode: 'php-static',
			out: 'build',
			assets: 'build',
			strict: true
		})
	}
};
```

Prerender the pages that provide the document shell, then add PHP handlers where the host needs request-time behavior:

```ts
// src/routes/+page.ts
export const prerender = true;
```

```php
<?php // src/routes/contact/+page.server.php
function load($params) {
    return ['title' => 'Contact'];
}

function action_default($event) {
    return ['success' => true];
}
```

```php
<?php // src/routes/api/health/+server.php
function GET($event) {
    return ['status' => 200, 'body' => ['ok' => true]];
}
```

For `php-static`, build with your project package manager, verify the generated output locally, and deploy the reviewed public output to the PHP web root after the required security/host checks. Current `js-ssr` output separates its private server bundle into `<out>-server/`; keep that sibling outside every document root and complete host acceptance before deployment. Both `sveltekit-php` and the compatibility import `sveltekit-php/adapter` are supported and typed.

### Automatic page bridge omission

In `php-static`, hydrated pages and their data wrappers pin private
content-hashed PHP metadata. Deploy the entire `_runtime/` directory before
switching pages and retain earlier modules during rollback. Eligible static
GET and HEAD responses use precomputed hydration data. See the
[hosting contract](docs/HOSTING-CONTRACT.md) for fallback behavior.

Retained pages share three core PHP modules under `_runtime/`.
The route files keep their existing URLs, route parameters, load mappings and
template data. Only action requests need the action implementation. Static HTML
shells without hydration data can serve GET and HEAD without loading these
modules. A build with no page bridges omits all three modules.

Keep the generated directory structure intact, deny direct access to `_runtime/`
and deploy the modules and route files together. A clean versioned release
directory avoids mixing new wrappers with old modules. Set `SK_ORIGIN` to the
trusted origin for state-changing requests.

The default `omitUnusedBridges: 'auto'` skips unused handlers only on unambiguous
static routes. `true` requests the same checks. Set `false` for applications or
deployment scripts that depend on the legacy endpoints.

```js
adapter({ mode: 'php-static', omitUnusedBridges: 'auto' });
```

Omission currently requires `php-static`, fixed `baseMode`, the adapter's `ssr`
enabled, and a fully prerendered route whose inherited page options establish
`csr = false` and SSR enabled. The adapter accepts only option-only `+layout.js/ts`
and `+page.js/ts` modules with literal `csr`, `ssr`, `prerender`, or `trailingSlash`
exports. Imports, loads, re-exports, computed options, layout resets, server
modules in either language, and page/endpoint overlaps retain bridges. So do
Kit-emitted data files and HTML containing a Kit bootstrap marker. These checks
are deliberately conservative; `prerender = true` or `csr = false` alone is
insufficient. Unsupported configurations retain their existing output.

Eligible pages omit `__data.php`, `__action.php`, and adapter data templates.
They keep a small `index.php` that serves GET, sends an empty HEAD response, and
rejects other methods with 405 and `Allow: GET, HEAD`. Required runtime files,
including `_runtime/compat.php`, remain. Bridge rewrites are removed when no
bridges are generated; mixed builds rewrite only to existing bridge files.
`js-ssr` retains its existing proxy/sidecar behavior and output.

Eligibility is recalculated on every build. Adding a server module, load or CSR
re-emits the normal files. Deploy the complete fresh output with your reviewed
deployment process: uploading over an older deployment without removing stale
files can leave obsolete bridges accessible. This option does not perform remote
cleanup or establish acceptance for your Apache/Nginx host.

### Shared runtime layout in alpha.3

Ship the generated `_runtime` directory with the matching entry points. The adapter
writes one `api.php` for PHP endpoints. Hydrated pages share `bootstrap.php` and
`footer.php`. Their HTML and navigation responses now use the same payload in
`__data.php`. The footer is loaded only when there are deferred values.
The build no longer emits a second `__data.template.json` file for each page.

Prerendered pages that need data but have no PHP server modules keep a tiny
`__action.php` compatibility entry. Safe methods return 405 without executing
page code. POST requests still use the origin and size checks, and a missing
action still returns the expected 404 envelope. This preserves existing rewrites.

### Contributing to this adapter

The checkout keeps flat Kit 3 application options in `app.config.mjs`, passed explicitly to `sveltekit(...)` in `vite.config.ts`. Source imports use exact-extension `#lib/*` package imports. Environment controls for modes, output, fixed/automatic bases and fallback remain available. The development watcher excludes generated fixture outputs while retaining the current Kit-generated modules needed for HMR.

Install this repository with `bun install`, then start the hybrid development server:

```bash
bun run dev
```

This command launches two servers:

1.  **Vite Dev Server** (`http://localhost:5173`): Serves the frontend, handles HMR, and proxies API requests.
2.  **PHP Backend** (`http://127.0.0.1:8080`): Serves `+server.php` endpoints and `+page.server.php` data.

**How it works:**

- When you visit a page, Vite renders the Svelte components.
- If the page needs server data, a special **Data Bridge** (`src/lib/server/php-dev.ts`) fetches it from the running PHP server.
- You get the speed of Vite with the real logic of your PHP backend.

---

## 🛠 Developing Features

### 1. Creating Pages

Create standard SvelteKit pages in `src/routes`.

- `src/routes/about/+page.svelte`

### 2. Adding Backend Logic (PHP)

Instead of `+page.server.ts`, use `+page.server.php`.
The adapter compiles this into a PHP script that returns data to the frontend.

**Example `src/routes/about/+page.server.php`:**

```php
<?php
function load($params) {
    return [
        'title' => 'About Us',
        'server_time' => time()
    ];
}
?>
```

A `+layout.server.php` runs before every page below its folder, so it can also guard those pages with
`throw new SK_Error(403, [...])` or `sk_redirect(303, '/login')`. The browser receives its data only
when SvelteKit has a layout in the same folder: add a `+layout.svelte` next to it. Without one, the
build warns and the data reaches the pages below through `$event['parentdata']` only.

### 3. API Endpoints

Create `+server.php` files for pure API endpoints.

**Example `src/routes/api/hello/+server.php`:**

```php
<?php
function GET($event) {
    return ['body' => ['msg' => 'Hello from PHP']];
}
?>
```

Return `body` and, if needed, `status` and `headers`. An array body is sent as JSON.

In `php-static`, folders with parameters work for pages and endpoints:
`src/routes/api/items/[id]/+server.php` reads `$event['params']['id']`. Groups, optional and rest
parameters follow SvelteKit's order of precedence. A parameter matcher such as `[id=integer]` is
JavaScript and cannot run in PHP: use `[id]` and check the value in your handler. With `strict`,
the build stops at a PHP endpoint that has one.

---

## ✅ Testing & Verification

The project includes a suite of fixture routes to verify functionality.
Choose checks by change scope in [TESTING.md](TESTING.md). The release gates below are broader
evidence workflows; a documentation-only check does not establish their runtime or hosted results.

### Feature Showcase

- **Alpha readiness**: Visit `/alpha-readiness` for the native-styled readiness report, bridge-pattern reuse map, report JSON export, and community keyword links.
- **SSR Data**: Visit `/ssr-data` to see data loaded from PHP.
- **Forms**: Visit `/form-basic` to test form actions.

### Alpha evidence track

The `1.0.2-alpha.0` track is broader than a basic adapter smoke test. Before treating the package as alpha-ready, regenerate and verify the full evidence bundle:

```bash
bun run alpha:report:full
bun run verify:alpha
bun run verify:release-prep
```

The alpha surface is expected to prove:

- Windows 11 Mica/macOS-style browser-safe native shell cues adapted from the UltraGear bridge project.
- A native-host guide at `/alpha-readiness/native-host-guide.md` and `report/alpha-native-host-guide.md` for optional desktop wrappers.
- A no-hydration prerender proof at `/alpha-readiness/no-hydration` for blog/static skins that must keep stable SSR theme HTML without client hydration repaint.
- A deterministic native wrapper smoke contract at `/alpha-readiness/native-host-wrapper-smoke.json` and `report/alpha-native-host-wrapper-smoke.json`, with `realHostVerified: false` until an actual Windows/macOS wrapper supplies proof.
- Browser-safe system appearance helpers from UltraGear (`prefersDarkMode`, `bindColorSchemeWatcher`, and `window.matchMedia("(prefers-color-scheme: dark)")`) so native-style reports can track OS theme without native APIs in the PHP adapter runtime.
- Report graphics at `/alpha-readiness/report.svg` and `/alpha-readiness/community-source-map.svg`.
- Keyword-to-source graph evidence linking open-source/community searches, supported public API lanes, manual research lanes, CSV handoffs, and Markdown analytics handoffs.
- `community-analytics-freshness-contract` metadata so collected counts are treated as directional evidence with an explicit refresh boundary.
- Hosted PHP proof through `ALPHA_SMOKE_BASE_URL` before the same evidence can support stable `1.0.2`.
- **Streaming**: Visit `/stream` to see streaming responses (simulated in dev, real in prod).
- **Layouts**: Visit `/parent-child` to test nested layout data inheritance.

### Alpha Readiness Surface

The `/alpha-readiness` fixture is the operator-facing report surface for the 1.0.2-alpha track. It adapts the Windows 11 Mica/macOS chrome and structured-report patterns from the UltraGear bridge project without adding Tauri as a dependency to this PHP adapter demo.

The page provides:

- Native-shell styled release status cards.
- A no-hydration prerender fixture at `/alpha-readiness/no-hydration` with `csr-disabled-prerender-contract` and `theme-stable-ssr-html` markers.
- A downloadable JSON readiness report at `/alpha-readiness/report.json`.
- A standalone HTML report at `/alpha-readiness/report.html`.
- A Markdown report at `/alpha-readiness/report.md`.
- Alpha release notes at `/alpha-readiness/release-notes.md`.
- A portable SVG release graphic at `/alpha-readiness/report.svg`.
- A portable community source-map SVG at `/alpha-readiness/community-source-map.svg`.
- A machine-readable release manifest at `/alpha-readiness/release-manifest.json`.
- A gate matrix at `/alpha-readiness/gate-matrix.json`.
- An evidence index at `/alpha-readiness/evidence-index.json`.
- A package contract at `/alpha-readiness/package-contract.json`.
- A synchronized `hardProofBlockers` ledger in the report, manifest, gate matrix, evidence index, package contract, release notes, and reviewer index.
- A native-host contract at `/alpha-readiness/native-host-contract.json`.
- A native-host wrapper guide at `/alpha-readiness/native-host-guide.md`.
- A deterministic wrapper smoke contract at `/alpha-readiness/native-host-wrapper-smoke.json`.
- A hosted-smoke checklist at `/alpha-readiness/hosted-smoke-checklist.json`.
- An UltraGear bridge-reuse map at `/alpha-readiness/bridge-reuse.json`.
- An alpha reviewer index at `/alpha-readiness/review-index.md`.
- A dedicated community-signal JSON feed at `/alpha-readiness/community-signals.json`.
- A community analytics Markdown handoff at `/alpha-readiness/community-analytics.md`.
- A community research-pack JSON feed at `/alpha-readiness/community-research-pack.json` with source hosts, supported public API endpoints, and manual research links.
- Spreadsheet-friendly CSV endpoints at `/alpha-readiness/readiness.csv`, `/alpha-readiness/community-signals.csv`, and `/alpha-readiness/community-sources.csv`.
- CLI report export through `bun run alpha:report`.
- CSS-only readiness graphics.
- Keyword search links into GitHub, npm, Packagist, Svelte discussions, Stack Overflow, Reddit, Apache, and Nginx research surfaces.

Generate local report artifacts:

```bash
bun run alpha:report
```

This writes JSON, combined JSON, Markdown, HTML, SVG, source-map SVG, reviewer-index Markdown, native-host contract JSON, CSV, and release-manifest files under `report/`. The generated HTML and Markdown reports link the source-map graphic so the keyword/source analytics are visible in human review artifacts, not only JSON/CSV.

Collect public open-source community analytics before exporting the report:

```bash
bun run alpha:report:full
bun run verify:alpha
```

The analytics collector queries public JSON endpoints for supported GitHub, npm, Packagist, Stack Overflow, and Reddit links. Unauthenticated public APIs are rate-limited, so treat the results as directional alpha research evidence rather than product telemetry.

`bun run alpha:report:full` also records a deterministic skipped hosted-smoke artifact when no real deployment smoke has run, so local reports show the hosted evidence lane explicitly instead of omitting it.

Run the full local alpha release gate:

```bash
bun run alpha:gate
```

This gate regenerates the report, verifies the alpha report contract, checks release-prep env/package safety, builds the adapter, runs unit/PHP/check gates, verifies generated artifact sync, verifies PHP/static and JS-SSR route behavior, runs browser E2E for `php-static` and `js-ssr-root`, validates the `npm pack` publish manifest, installs the generated tarball into a temporary consumer, and smoke-tests the external import shape through `sveltekit-php/adapter`.

For the fast release-prep safety subset:

```bash
bun run verify:release-prep
```

This checks alpha package metadata, committed env-file safety, `.env.example` coverage, and leftover package tarball cleanup without printing env values.

After deploying to a real PHP host, run the optional remote smoke against the hosted base URL:

```bash
ALPHA_SMOKE_BASE_URL=https://example.com/ bun run alpha:remote:smoke
```

This checks the hosted home page, `/alpha-readiness`, `/alpha-readiness/no-hydration`, `/alpha-readiness/report.json`, `/alpha-readiness/report.html`, `/alpha-readiness/report.md`, `/alpha-readiness/release-notes.md`, `/alpha-readiness/report.svg`, `/alpha-readiness/community-source-map.svg`, `/alpha-readiness/release-manifest.json`, `/alpha-readiness/gate-matrix.json`, `/alpha-readiness/evidence-index.json`, `/alpha-readiness/package-contract.json`, `/alpha-readiness/native-host-contract.json`, `/alpha-readiness/native-host-guide.md`, `/alpha-readiness/native-host-wrapper-smoke.json`, `/alpha-readiness/hosted-smoke-checklist.json`, `/alpha-readiness/bridge-reuse.json`, `/alpha-readiness/review-index.md`, `/alpha-readiness/community-signals.json`, `/alpha-readiness/community-analytics.md`, `/alpha-readiness/community-research-pack.json`, `/alpha-readiness/readiness.csv`, `/alpha-readiness/community-signals.csv`, `/alpha-readiness/community-sources.csv`, `/form-basic`, the default `/form-basic` POST action echo, expected content types, no-hydration markers, native wrapper smoke markers, and traversal-style probes without printing URL credentials or env values. The no-hydration fixture must include `csr-disabled-prerender-contract` and must not include `<script`, `sveltekit:start`, or `data-sveltekit-hydrate`. Keep credentials out of the URL; use a public smoke endpoint or CI secret-managed deploy target.

The remote smoke writes `report/alpha-remote-smoke.json`. Subsequent `bun run alpha:report` exports embed that hosted evidence into the Markdown, HTML, and full JSON readiness reports.

To prove both the full local gate and the hosted smoke in one release command:

```bash
ALPHA_SMOKE_BASE_URL=https://example.com/ bun run alpha:gate:hosted
```

The hosted gate runs the full local gate, runs the remote smoke, regenerates the alpha reports with the hosted smoke artifact, and verifies the final reports.

GitHub Actions also includes an `Alpha Gate` workflow. Push and pull-request runs execute the deterministic local `bun run alpha:gate`; manual `workflow_dispatch` runs can pass `alpha_smoke_base_url` to record hosted smoke evidence and upload the generated `report/` artifacts.

See `docs/ALPHA-READINESS.md` for scope, release gates, and current limitations.

### Running Regression Tests

To run the comprehensive verification suite:

```bash
# Build E2E artifacts and run all verification checks
bun run verify:all
```

For the same split used by CI:

```bash
bun run build:e2e
bun run verify:artifacts -- --strict
bun scripts/verify-all.mjs --mode=php-static --skipBuild
bun scripts/verify-all.mjs --mode=all --skipBuild
```

Generate artifacts such as `adapter/index.js` with the build scripts. `bun run verify:artifacts -- --strict` fails when checked-in generated output drifts after `bun run build:adapter`; plain verification can be advisory outside CI.

After editing `adapter/src/**` or runtime PHP templates, run `bun run build:adapter` before `bun run verify:artifacts -- --strict`. Treat stale `adapter/index.js` output as a release blocker until it is regenerated from source.

### Build identity contract

For multi-site static builds, do not rely on host-detection JavaScript to repair the wrong prerendered shell. SvelteKit prerendering writes HTML first, then hydrates by default. If the generated shell says one tenant/theme and the embedded route data says another, the browser can visibly switch themes after load.

Use `buildIdentity` to make the adapter fail before output is deployable:

```js
// svelte.config.js
adapter({
	mode: 'php-static',
	buildIdentity:
		process.env.PUBLIC_SITE_ID === 'canopy'
			? {
					name: 'canopy-static-skin',
					required: ['site-shell--canopy', 'themeClass:"canopy"'],
					forbidden: ['site-shell--ryan', 'themeClass:"ryan"']
				}
			: undefined
});
```

The same contract can be supplied from CI without changing config:

```powershell
$env:SVELTEKIT_PHP_BUILD_IDENTITY = 'canopy-static-skin'
$env:SVELTEKIT_PHP_BUILD_REQUIRED_MARKERS = '["site-shell--canopy","themeClass:\"canopy\""]'
$env:SVELTEKIT_PHP_BUILD_FORBIDDEN_MARKERS = '["site-shell--ryan","themeClass:\"ryan\""]'
```

The adapter scans generated `.php`, `.html`, and `.json` files, fails on missing required markers or present forbidden markers, and records the passed contract in `_runtime/build-stamp.json` with the adapter version and public site id/url. If the site must be fully static with no client rewrite, disable CSR in the app route options for that build. The alpha hosted smoke now includes `/alpha-readiness/no-hydration`, a prerendered `csr=false` fixture that fails if client hydration script markers appear in the served HTML.

Non-prerendered `php-static` pages are not PHP-side Svelte document SSR. They are client fallback pages with PHP data/action helpers. Generated route shims now expose that boundary with `X-SvelteKit-PHP-Page-Mode: client-fallback` and `X-SvelteKit-PHP-SSR: unsupported-in-php-static`; use `js-ssr` for real dynamic document SSR.

`php-static` also does not claim exact SvelteKit/devalue streaming-deferred parity for request-time Svelte documents. It can serve prerendered HTML and PHP data/action endpoints, but exact streamed Svelte document/deferred chunk behavior belongs to `js-ssr`, where the PHP entrypoint proxies to the JavaScript SSR sidecar.

### Troubleshooting: theme changes after load

If a static or blog-style deployment flashes the right theme and then changes after load, the issue is usually hydration or mismatched build identity, not PHP serving the wrong file.

Use this decision path:

- If the page should be fully static, export `prerender = true` and `csr = false` for that route or layout.
- If the page needs interactivity but must keep a tenant/theme skin, use the `buildIdentity` required/forbidden marker contract so the adapter fails before deploy when the generated shell and data disagree.
- If the route is not prerendered in `php-static`, expect client fallback behavior and the `X-SvelteKit-PHP-SSR: unsupported-in-php-static` header.
- If request-time Svelte document SSR is required, use `js-ssr`.
- Do not use `ssr = false` as a static-site fix; SvelteKit will emit an empty shell instead of fully rendered static HTML.

For host-level routing, MIME, fallback, proxy, and body-size expectations, see [`docs/HOSTING-CONTRACT.md`](docs/HOSTING-CONTRACT.md).

---

## 📦 Building for Production

To create a deployable PHP application:

```bash
bun run build:adapter
bun run build
```

The output will be in the `build/` directory.
The `build:php` and `build:apache` package scripts currently reference missing post-build
helpers. The default dev-host deployment wrapper therefore also has a blocked build step;
see [known command gaps](OPERATIONS.md#known-command-gaps).

### Running Production Build Locally

You can serve the build folder using PHP's built-in server:

```bash
# Serve the build directory
php -S 127.0.0.1:8080 -t build router.php
```

Then visit `http://127.0.0.1:8080`.

### Environment Configuration

Use `.env.example` as the public template. Keep real deployment values in your shell, CI secrets, or another ignored local file; `.env` in this repo is only a local operational placeholder.

The runtime base path is read from `SK_BASE_PATH` first and `DEPLOY_BASE` second. Leave both empty for root deployments.

### Local site runtime roots

Generated output, caches, private drafts, databases, encrypted files, and other mutable backend state should stay outside source-controlled and cloud-synced project folders. For normal Windows development, prefer a private path such as `%LOCALAPPDATA%\sveltekit-php\sites\<site-id>`. For servers, prefer a host-private path such as `/var/lib/sveltekit-php/sites/<site-id>`.

Use `config/site-runtime.example.json` as the committed template and keep real machine-specific overrides in ignored `config/site-runtime.local.json`. Adapt its developer-site values to your machine before resolving a configured site root:

```powershell
pwsh -NoProfile -File .\scripts\Resolve-SiteRuntime.ps1 -SiteId 'example.com'
```

Add `-Create` only when you intend to create the configured directory tree. If a SvelteKit
build writes output outside the project or OS temp directory, set
`SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS` to a narrow trusted build-output parent. The Windows value
is a semicolon-separated list. Validate the resolved paths first: builds recursively clean
output, so persistent site data must use a separate directory. `.runtime/` is ignored.

Before running deploy or publish automation, verify required deploy values:

```bash
bun run precheck:deploy
```

The precheck requires non-empty `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_REMOTE`, and `DEPLOY_LOCAL` values.

### Runtime security notes

- Cookies: the adapter preserves `Set-Cookie` headers and caller-provided SvelteKit cookie options, but it does not invent production flags. Set `path`, `httpOnly`, `secure`, and `sameSite` explicitly for auth/session cookies.
- Form actions: PHP-provided `$_POST`/`$_FILES` data is used when available, with a `php://input` fallback for JSON, URL-encoded raw bodies, and raw text.
- Server fetch: `sk_fetch()` uses PHP stream wrappers when available, falls back to cURL, and returns an explicit fetch-error response if neither transport is available. Shared hosts should enable either `allow_url_fopen` or `curl`.

The source candidate enforces PHP action origins before handler includes, writes the sidecar bundle to the private sibling `<out>-server/`, and defaults Node to loopback. PHP action and non-read Node request bodies have a default 10 MiB cap; the PHP proxy has a separate limit. Standalone PHP endpoints still rely on host/consumer body limits. Set the same public `SK_ORIGIN` in PHP and Node for proxied actions; keep the sibling server directory outside all document roots. The [hosting contract](docs/HOSTING-CONTRACT.md) documents implemented defaults and exceptions. Consumers still own authentication, authorization and ingress limits; complete hosted acceptance before production rollout.

---

## 📂 Project Structure

- `adapter/`: The source code for the SvelteKit PHP adapter.
- `src/routes/`: The demo application and test fixtures.
- `scripts/`: Build and verification scripts.
  - `dev-php.mjs`: The hybrid dev server orchestrator.
- `src/lib/server/php-dev.ts`: The bridge connecting Vite to PHP in dev.

</details>
