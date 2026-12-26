# SvelteKit PHP intent

## Why it exists

Let a SvelteKit project use standard PHP hosting and existing PHP backend skills while preserving a modern frontend build. Provide explicit deployment choices: prerendered documents with PHP handlers, or a PHP proxy with a persistent JavaScript SSR sidecar.

The project earns attention by making the difficult boundaries visible and verifiable: routing, public/private output, actions, cookies, base paths, package artifacts and actual host behavior.

## Current limits

This checkout is `2.0.0-alpha.1`. The npm registry listed `latest=1.0.1` and no alpha tag on December 26, 2026 UTC. The [GitHub prerelease](https://github.com/ryanspice/sveltekit-php/releases/tag/v2.0.0-alpha.1) supplies the package and its SHA-256 checksum. Its [changelog](CHANGELOG.md) says what changed since version 1, and the [migration notes](docs/MIGRATION-2.0.md) what a site has to do about it.

Automatic checks cover both modes, at the root and in a folder, on PHP's own server, Apache and nginx, and packed consumers with the versions of SvelteKit in [this list](docs/SVELTEKIT-3-COMPATIBILITY.md). They do not cover a shared host with PHP-FPM behind HTTPS and a proxy; the hosted proof is open for version 2. `php-static` does not render Svelte in PHP. Remote functions remain unsupported.

The [modernization plan](docs/MODERNIZATION.md) records the reviews and decisions of October and November 2026, with version 1 as their subject. Its security items A-01 to A-03 are part of version 2. The receipts of [October 23](docs/security/implementation-20261023.md) and [October 25](docs/security/kit3-migration-20261025.md) belong to the code of their time. Repository metadata does not replace the adapter's options, consumer API, or application data schema.

## Priorities

1. Prove version 2 on a real host, then move the sites that use version 1 over to it one at a time.
2. Keep server code private, and keep the checks of origins, proxies and body sizes strict.
3. Follow SvelteKit 2 and 3 and the security releases of PHP, Svelte and Vite.
4. Bind release claims to the actual package, bundle and host receipt.
5. Show a simple deploy story and real evidence on GitHub.

## Repository metadata

This JSON block is the `intent` instance for `repo.schema.json`. The schema also defines work orders and exit receipts; it validates their structure, not the truth of test results or authority.

```json
{
	"schemaVersion": "1.0.0",
	"kind": "intent",
	"repository": "ryanspice/sveltekit-php",
	"reviewedAt": "2026-12-25",
	"baselineCommit": "c74bf9b88a040749cec8d561c07d7491d8e68f20",
	"status": "alpha",
	"purpose": "Deploy SvelteKit frontend output to PHP hosting with explicit PHP-static and JavaScript-sidecar modes.",
	"entrypoints": ["README.md", "AGENTS.md", "docs/PHP-ROUTES.md", "docs/HOSTING-CONTRACT.md"],
	"sourceRoots": ["adapter/src", "src", "scripts", "tests", "docs"],
	"invariants": [
		"Distinct php-static and js-ssr modes",
		"Remote functions fail closed",
		"Source and generated package parity",
		"Root and base-path consumer acceptance"
	],
	"verificationCommands": [
		"bun run check",
		"bun run test:unit",
		"bun run build:adapter",
		"bun run verify:artifacts -- --strict",
		"bun run verify:all",
		"bun run test:kit-compatibility"
	],
	"releaseGates": [
		"Runtime security fixes",
		"Current dependency graph",
		"Kit 2/3 packed consumers",
		"Independent review",
		"Current hosted proof",
		"Owner npm publication authority"
	],
	"presentation": {
		"description": "Deploy SvelteKit to PHP hosting: prerendered pages, PHP data and actions, and an optional JavaScript SSR sidecar.",
		"topics": [
			"sveltekit",
			"sveltekit-adapter",
			"php",
			"shared-hosting",
			"prerender",
			"typescript"
		],
		"profilePitch": "SvelteKit PHP — modern SvelteKit builds for PHP hosting, with explicit deployment modes and packed-consumer verification."
	}
}
```

## Repository shape and presentation

Keep adapter implementation under `adapter/src`, fixtures/demo under `src` and `tests`, build/release tooling under `scripts`, durable explanations under `docs`, and consumer profiles under `release`. Avoid a broad directory move while securing runtime output.

The five-file convention is README, AGENTS, INTENT, the dated modernization plan and repository schema. It is intentionally shared with EFSDB so agents can enter either repo using the same packet/receipt structure. Private fleet configuration and execution logs remain outside public docs.

The public profile already pins SvelteKit PHP. Give its repository card the description above and a few precise topics. Add a real root/subdirectory deployment demonstration and an architecture image only after the behavior is verified. Keep compatibility, hosted, and release badges tied to their actual evidence. A live static consumer shows that consumer's behavior; it cannot certify every action or SSR path.

No GitHub metadata, pin, profile or npm release changes are part of this package.
