# SvelteKit PHP 2.0.0-alpha release checklist

How a version gets from a finished change to npm. The results for 1.0.2-alpha are in
[a list of their own](https://github.com/ryanspice/sveltekit-php/blob/main/docs/ALPHA-RELEASE-CHECKLIST-1.0.2.md).

Versions before a stable one go to npm's `alpha` tag. `sveltekitPhpReleasePolicy` in `package.json` calls this
`alpha-over-rc-release-policy`, and does not allow the tags `latest`, `rc` and `stable`. Only the owner changes that.

## 1. Give it a number

- [ ] The version is the same in `package.json` (also in `sveltekitPhpReleasePolicy.track`, without the last number),
      `ADAPTER_VERSION` in `adapter/src/index.ts`, `.env.example`, the README and the heading of this page. A unit
      test compares them.
- [ ] `CHANGELOG.md` says what changes for the people who use the adapter, and the
      [migration notes](MIGRATION-2.0.md) say what they have to do.
- [ ] `pnpm run build:adapter`, and its two results are in the commit.

## 2. Check it

| Command                               | What it shows                                                                                 |
| ------------------------------------- | --------------------------------------------------------------------------------------------- |
| `pnpm run lint` and `pnpm run check`    | Style, and types of the demo, the tests and the scripts                                       |
| `pnpm run verify:all`                  | Five builds of the demo with unit tests, HTTP requests and a browser                          |
| `pnpm run verify:servers`              | The same requests on Apache and nginx. Linux only                                             |
| `pnpm run test:kit-compatibility`      | The packed adapter in new apps, on all [supported versions](SVELTEKIT-3-COMPATIBILITY.md)      |
| `pnpm run verify:root-router-parity`   | The `router.php` of this repository does what the one in a build does                         |
| `pnpm run verify:release-prep`         | Metadata, the list of packed files, workflows, and that no private values are in the templates |
| `pnpm run alpha:gate`                  | Reports of the demo, npm's newest versions, and most of the above again                       |

[CI](https://github.com/ryanspice/sveltekit-php/blob/main/.github/workflows/playwright.yml) runs all but the last one, on PHP 8.3 and 8.5. Merge when it is green.

## 3. Look at the package

- [ ] `npm pack` in a clean checkout. It stops if the bundle does not belong to the source.
- [ ] The list of files has the bundle, the declarations, the runtime files for PHP and Node, and the guides, and
      nothing private.
- [ ] `pnpm run alpha:consumer:smoke` installs it in an empty project and imports it.
- [ ] Note the commit and the SHA-256 of the file.

## GitHub prerelease

- [ ] Confirm the CI run for the exact commit passed. Push an annotated version tag at that commit.
- [ ] Attach the tested package and its SHA-256 checksum to a GitHub prerelease. Download the assets and
      verify their hashes, the tag target and the prerelease flag.

The hosted checks and npm publication below each require separate approval.

## 4. Try it on a real host

The tests use a server on the same computer. Before a version counts as proven, a real host has to run it:

- [ ] Deploy the demo to [the folder for tests](https://github.com/ryanspice/sveltekit-php/blob/main/docs/ALPHA-HOSTED-DEV-PROOF.md). A deployment needs the owner's permission.
- [ ] Set `ALPHA_SMOKE_BASE_URL` to its address, without a password or query, and run `pnpm run alpha:gate:hosted`.
- [ ] A site that uses the adapter works with the packed file.

## 5. Publish it

Only the owner publishes, from the commit that was tested:

- [ ] `pnpm run release:npm-state:strict` finds the login, and no version with this number.
- [ ] `npm publish --tag alpha`.
- [ ] `pnpm run alpha:published:smoke` builds an app with the version from npm.
- [ ] The README no longer says that the version is not on npm.

## What stands between alpha and stable

- A current result from a real host, see above.
- [Remote functions](REMOTE-FUNCTIONS-ALPHA-POLICY.md), or the decision to leave them out for good
  (`remote-functions-alpha-policy`).
- The evidence that `pnpm run alpha:gate` collects. `report/alpha-release-checklist.md` lists it with the names that the
  scripts look for, together with what blocks a stable version (`hardProofBlockers`).
