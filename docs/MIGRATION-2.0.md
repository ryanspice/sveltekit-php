# From version 1 to 2

Version 2 has a new build and a new PHP runtime. Your `+page.server.php`, `+layout.server.php` and
`+server.php` files stay as they are in most projects. What changes is around them: a plugin for SvelteKit 2,
one setting on the host, and the files that you upload.

## What to do

1. **Install version 2**, see the [README](../README.md#set-it-up). It works with SvelteKit 2 and 3 and needs PHP
   8.1 or newer, like version 1.
2. **Remove these options** from the adapter if you have them: `ssr`, `omitUnusedBridges` and
   `precomputeHydration`. They do nothing now, and the build says so.
3. **On SvelteKit 2, add the plugin** `phpLoads()` to `vite.config.js`, [like this](../README.md#set-it-up). A
   `+page.server.js` that you only had to make SvelteKit ask for data from PHP is not needed any more.
4. **Set `SK_ORIGIN`** on the host if you have form actions or use `js-ssr`. In SvelteKit 3, `paths.origin` in the
   config does the same. See [the address of your site](HOSTING-CONTRACT.md#the-address-of-your-site).
5. **Look into `static/.htaccess`** if you have one. Version 1 replaced it. Version 2 puts it in front of its own
   rules, so it counts now. Take out rules that send every address to one file. If a script of yours added rules
   after each build, move them into this file.
6. **Build, and read what it says.** Mistakes that version 1 passed over are named now.
7. **On nginx, replace the rules** with [the new ones](HOSTING-CONTRACT.md#nginx).
8. **Upload into an empty folder.** Files of version 1, such as `__action.php`, must not stay behind.

## From 2.0.0-alpha.0

If you set only `out`, the adapter now writes the client files there too. To keep them in a separate folder,
set `assets` explicitly. A custom SvelteKit `appDir` reserves that name at the root of the site.

Rebuild before you use this repository's deployment tool. It reads the list of generated handlers in
`_protected/.sveltekit-php.json` to keep the required PHP files and exclude unrelated private files.
The tool's `--dry-run` stops before any transfer, including with `--yes`.

When PHP has already parsed a multipart POST, have the host pass its length through. Without it the
adapter can return 411. Oversized uploads return 413 before the action or endpoint runs.

To build the adapter from this repository, use Node 24 with `pnpm install --frozen-lockfile` and
`pnpm run build:adapter`. An app that consumes the package can keep its own package manager.

## What is different

### For your PHP files

- **Guards count everywhere.** A redirect or an error in a layout, or in code at the top of a file, also stops
  the page's data, its forms, and visitors who come by a link in the app.
- **Cookies** are `HttpOnly`, `SameSite=Lax` and, on HTTPS, `Secure`, as in SvelteKit. For a cookie that
  JavaScript in the browser reads, pass `['httpOnly' => false]`.
- **`sk_fetch()`** only opens `http` and `https` addresses, and it does not follow redirects. Arrays are sent as
  JSON with the right type. `/path` needs `SK_ORIGIN`.
- **`sk_redirect()`** takes a status from 300 to 308, and **`sk_error()`** one from 400 to 599. Another number is an
  error 500.
- **`$event['route']->id`** is the id that SvelteKit uses, such as `/blog/[slug]`.
- **Endpoints refuse forms from other sites.** Requests without an `Origin` header, as webhooks send them, are
  accepted. Other sites that may send forms belong in `csrf.trustedOrigins`.
- **Two files of a page cannot have a helper function with the same name.** The build stops then. At run time,
  PHP would.
- PHP files in `static/` run in their own folder, so relative paths in them work.

### For addresses

- `/about` answers by itself. Apache no longer redirects it to `/about/`, which shows the page too.
- `/about/index` is not found.
- **An address that is no page** gets the status 404 and `src/error.html`. In version 1 it could be the home page
  with the status 200. With the option `fallback`, the client starts there, as before.
- `/about/__action` is gone. Forms are sent to the address of the page, as in SvelteKit. For other programs that
  send something, write an endpoint.
- `__data.json` answers redirects and errors in SvelteKit's own format.
- Pages have an `ETag`.
- Addresses such as `/about/_app/…` no longer lead to `/_app/…`. A second app in a folder can have an `_app` of its
  own now.
- The headers `X-SvelteKit-PHP-Page-Mode` and `X-SvelteKit-PHP-SSR` are gone.

### In the build

- `_runtime/` has ten files at most, not one for every page. They belong to the adapter: do not include them in your
  own PHP. What was in `_runtime/bootstrap.php` and `_runtime/compat.php` may change with every version.
- The folder `adapter/` is gone. The list of routes is in `_runtime/route-manifest.php`.
- `_protected/` has the same names as before, so `dirname(__DIR__, 2)` in a route file still leads to the folder
  that the site is in.
- Pages have no `<base>` element any more, so links such as `#contact` work without help. The exception is a page
  that was opened with a slash too many.
- **A site at another address than it was built for**, with `basePath` or `baseMode: 'auto'`, needs SvelteKit's
  relative paths. If `paths.relative` is `false` and the two addresses differ, the build stops.
- The adapter does not write `adapter_debug.log` any more. `SK_DEBUG_PAYLOAD_FILE` and `PROXY_DEBUG` do nothing. For
  more in PHP's error log, set `SK_DEBUG=1`.

### In `js-ssr` mode

- PHP endpoints get the same `$event` as in `php-static` mode.
- `PROXY_TIMEOUT_MS` counts from one part of an answer to the next. An answer that keeps coming may take longer.
- `MAX_BODY_BYTES` is `SK_BODY_SIZE_LIMIT` unless you set it.
- PHP does not change `Location` headers from Node. Set the same `SK_ORIGIN` for both, and they are right.
- A request that is too large gets its 413 also when it was sent in full.

## Back to version 1

The two versions do not share anything on the host. To go back, put the folder of the old build in the place of the
new one. Browsers may still have files of version 2, which does no harm: SvelteKit loads the page again when its
version has changed.
