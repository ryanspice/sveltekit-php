# The demo on a real host

The tests of this repository run on servers of the same computer. This page is about putting the demo app on a real
PHP host and asking it the same things, in a folder that belongs to no other site: `/dev/sveltekitphp`.

It uploads files and replaces those in that folder, so it needs the owner's permission each time.

## Settings

Put them into the shell, a local `.env`, or the secrets of CI. Real values never go into a commit.

```powershell
$env:DEPLOY_HOST = "<ssh-host>"
$env:DEPLOY_USER = "<ssh-user>"
$env:DEPLOY_PORT = "22"
$env:DEPLOY_REMOTE = "domains/<domain>/public_html/dev/sveltekitphp"
$env:DEPLOY_LOCAL = "build"
$env:DEPLOY_IDENTITY_FILE = "<path to a private key>"
$env:ALPHA_SMOKE_BASE_URL = "https://<domain>/dev/sveltekitphp/"
```

The build takes the address of the site, which forms need, from `ALPHA_SMOKE_BASE_URL`.

## Build, look, upload

```powershell
bun run alpha:deploy:dev-host -- --build-only       # only builds, for /dev/sveltekitphp
bun run alpha:deploy:dev-host                       # also checks the settings, and uploads nothing
bun run alpha:deploy:dev-host -- --apply --smoke    # uploads, and asks the host
```

The build is an ordinary `php-static` build with `SK_BASE_PATH=/dev/sveltekitphp`. Everything it needs is in `build/`, with
its own `.htaccess`.

The last command runs `alpha:remote:smoke` after the upload, writes the reports again, and checks them with
`verify:alpha`. `report/alpha-remote-smoke.json` then has what the host answered.

## What keeps other sites safe

- The helper refuses every `DEPLOY_REMOTE` that does not end with `/dev/sveltekitphp`, and an `ALPHA_SMOKE_BASE_URL`
  with another path, a password or a query.
- It is for this folder only. Sites that people use are deployed in another way.
- The requests include forms, so the target has to be the demo.

## Results

| Date       | Version         | Result                                                                                                  |
| ---------- | --------------- | ------------------------------------------------------------------------------------------------------- |
| 2026-07-01 | `1.0.2-alpha.0` | Uploaded to `blog.canopydigital.ca` and passed. `blog.ryanspice.com` has no such folder                 |
| 2026-08-24 | `1.0.2-alpha.0` | The folder on `blog.canopydigital.ca` answered 404                                                      |

There is no result for version 2 yet. A result counts for its version only, and a stable version needs one of its own.
