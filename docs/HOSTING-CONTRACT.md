# Hosting

What a host needs, what to upload, and every setting that a finished site reads.

- [What the host needs](#what-the-host-needs)
- [Upload a site](#upload-a-site)
- [Apache](#apache)
- [nginx](#nginx)
- [Other servers](#other-servers)
- [The address of your site](#the-address-of-your-site)
- [Behind a proxy](#behind-a-proxy)
- [Size of requests](#size-of-requests)
- [All settings](#all-settings)
- [Headers and caches](#headers-and-caches)
- [Addresses](#addresses)
- [Streaming](#streaming)
- [PHP files of your own](#php-files-of-your-own)
- [A site in another folder](#a-site-in-another-folder)
- [`js-ssr`: PHP and Node](#js-ssr-php-and-node)
- [Builds for several sites](#builds-for-several-sites)
- [When something does not work](#when-something-does-not-work)

## What the host needs

- **PHP 8.1 or newer.** Use a version that still gets security fixes. No extension is required. With
  `curl`, or with `openssl` and `allow_url_fopen`, your PHP files can also ask HTTPS servers with
  `sk_fetch()`.
- **Apache 2.4** with `mod_rewrite`, where `.htaccess` files may use `Options`, `Indexes` and `FileInfo`
  rules, as shared hosting usually lets them. LiteSpeed reads the same files, but is not tested here.
  With **nginx**, you add the rules [below](#nginx) once.
- For `js-ssr`, a Node process that keeps running next to PHP.

Set `display_errors=0` in PHP's settings on the host. The site turns it off by itself, but PHP can have
something to say about a request before the site starts.

## Upload a site

Upload everything that is in `build`, and make sure that your program also sends names that start with a
dot: `.htaccess` is one of them. Put it into an empty folder, or in place of the whole last version. Files
of an older build that stay behind would still answer.

Keep the deny rule and generated PHP handlers together in `_protected/`. The local file
`_protected/.sveltekit-php.json` lists those handlers for the repository's deployment tool.
You can omit the list itself on the host.

With a shell on the host, visitors do not see a half-finished upload:

```sh
rsync -a build/ user@host:site-new/
ssh user@host 'mv site site-old && mv site-new site'
```

Other software and files that visitors sent, such as a WordPress in `blog/` or an `uploads/` folder, are
not part of the build. Keep them out of the way when you replace it.

| In the build              | What it is                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `index.php`, `about/index.php` | Pages and PHP endpoints, each in the folder of its address                        |
| `__data.php`, `__data.json`    | The data of a page, for visitors who come by a link in the app                    |
| `_page.php`               | A page that shares its address with an endpoint. Private                               |
| `_app/`                   | JavaScript, styles and images of the app                                               |
| `_protected/`             | Copies of your PHP route files. Private                                                |
| `_runtime/`               | The PHP code of the adapter. Private, except for `build-stamp.json`                    |
| `router.php`              | Finds what answers when no file has the address: parameters, special names, errors     |
| `.htaccess`               | The rules for Apache                                                                   |

Private files are refused, but it is better to have nothing secret in them: keep passwords and libraries
[beside the site](PHP-ROUTES.md#shared-code), not in it.

The first part of an address cannot be `_app`, a custom `kit.appDir`, `_runtime`, `adapter`, `server` or `router.php`. No part can be
`_protected`, `index.php`, `_page.php` or `__data`, contain `.server`, or start with a dot, except for
`/.well-known`. The build stops if a route has such a name, and the server refuses files in `static/` that do.

## Apache

There is nothing to set up: the rules are in the `.htaccess` of the build. For rules of your own, make a
file `static/.htaccess` in your project. The build puts them in front of its rules:

```apacheconf
# static/.htaccess
SetEnv SK_ORIGIN https://example.com

Redirect 301 /old-page /new-page

<IfModule mod_headers.c>
	Header always set Referrer-Policy "strict-origin-when-cross-origin"
	Header always set X-Frame-Options "SAMEORIGIN"
</IfModule>
```

Leave out rules that send every address to one file, as other frameworks have them: they would take the
requests away from the site.

For PHP's own settings, such as the size of uploads, most hosts read a file `static/.user.ini`.

An address and the file behind it are the same thing to the rules here: `/legacy/tool` runs
`legacy/tool.php`, and a `<Files "tool.php">` rule counts for both.

## nginx

Put this into the `server` block of the site. The path to `root` and the last line depend on your host:

```nginx
root /var/www/example.com;

charset utf-8;
include /etc/nginx/mime.types;
types {
	application/manifest+json webmanifest;
	text/javascript mjs;
	text/markdown md;
}

location / {
	try_files $uri /router.php$is_args$args;

	# The router knows which PHP files are pages, and refuses private ones.
	location ~* \.php$|/\.|/_(?:protected|runtime)(?:/|$) {
		rewrite ^ /router.php last;
	}
}
location /_app/immutable/ {
	add_header Cache-Control "public, max-age=31536000, immutable";
	try_files $uri =404;
}
location = /router.php {
	include /etc/nginx/fastcgi_params;
	fastcgi_param SCRIPT_FILENAME $document_root/router.php;
	fastcgi_buffering off;
	fastcgi_pass unix:/run/php/php-fpm.sock;
}
```

- [Settings](#all-settings) go into the last block: `fastcgi_param SK_ORIGIN https://example.com;`
- For a site at `/shop`, write `/shop/`, `/shop/_app/immutable/` and `/shop/router.php` in place of `/`,
  `/_app/immutable/` and `/router.php`.
- With the option `precompress`, add `gzip_static on;` to send the `.gz` copies. The `.br` copies need a
  module that nginx does not come with.
- `/legacy/tool` and `/legacy/tool.php` run the same file. A rule that protects one address has to name the
  other one too.

## Other servers

A server fits if it serves the files that exist, and runs `router.php` for every other request and for every
`.php` file. The router finds the page, the endpoint or the file, and refuses private ones. It must not
serve `_protected/`, `_runtime/` and names that start with a dot by itself.

PHP's own server does that. It is meant for a look at the build, not for visitors:

```sh
SK_ORIGIN=http://127.0.0.1:8080 php -S 127.0.0.1:8080 -t build build/router.php
```

It answers one request at a time. Outside of Windows, `PHP_CLI_SERVER_WORKERS=4` lets it answer four.

## The address of your site

Set `SK_ORIGIN` to the part of the address that all pages have in common, without a path:
`https://example.com`. SvelteKit 3 can also have it in its config, as `paths.origin`. The build takes that
over, and the setting on the host wins.

The site needs it to tell its own forms from those of other sites. PHP could read the address from the
request, but there it is whatever the sender claims. Without the setting,

- form actions answer 400, in `js-ssr` mode every request that is not a `GET`, `HEAD` or `OPTIONS`,
- `sk_fetch('/path')` does not work, and
- `$event['url']` has the host that the request named.

A site has one address. If it answers at several, such as with and without `www`, redirect the others.

Another site that may send forms to yours belongs into the list `csrf.trustedOrigins` in the config of
SvelteKit. Programs and webhooks send no `Origin` header at all. PHP endpoints accept that. Page actions
do not, and neither does anything in JavaScript in `js-ssr` mode, unless you set `SK_ALLOW_MISSING_ORIGIN=1`.

## Behind a proxy

This is for sites whose visitors reach another server first, such as a load balancer, which passes the
requests on. PHP then sees its address in place of the visitor's.

```sh
SK_TRUSTED_PROXY_HEADERS=true
SK_TRUSTED_PROXY_IPS=10.0.0.5,10.0.0.6
```

Now requests from these addresses may name the visitor in `X-Forwarded-For`, and without `SK_ORIGIN` also
the address of the site in `X-Forwarded-Proto` and `X-Forwarded-Host`. The list has single addresses, no
ranges. If there are several proxies in a row, `SK_XFF_DEPTH` is their number.

Leave this off if visitors can also reach the host directly from an address in the list. They could then
claim to be anyone.

## Size of requests

The default is 10 MiB per request. Set `SK_BODY_SIZE_LIMIT` in bytes to change it. PHP checks the body
before loading a form action or endpoint for methods other than GET, HEAD and OPTIONS. This includes
handlers that use `$_POST` or `$_FILES` directly. A request over the limit gets 413.

PHP and the web server also have limits. Set `post_max_size` for the whole form and `upload_max_filesize`
for each file, for example in `static/.user.ini`. PHP file size errors also produce 413, even for a file
in a nested field. Empty optional file inputs are allowed.

The limit includes multipart boundaries and field headers. When PHP has already parsed a multipart
POST and the raw body is unavailable, the host must provide `Content-Length` or the request gets 411.
PHP can check raw input as it reads it even without a length. The proxy buffers a bounded request
before sending it to Node. It can stream the response.

## All settings

These are environment variables of PHP. Set them with `SetEnv` in `static/.htaccess`, with `fastcgi_param`
in nginx, with `env[NAME]` in the configuration of PHP-FPM, or in the panel of your host.

| Name                       | Default          | What it is                                                                                    |
| -------------------------- | ---------------- | --------------------------------------------------------------------------------------------- |
| `SK_ORIGIN`                | `paths.origin`   | [The address of your site](#the-address-of-your-site)                                         |
| `SK_ALLOW_MISSING_ORIGIN`  |                  | `1` accepts forms without an `Origin` header                                                  |
| `SK_BASE_PATH`             | from the build   | The path of the site, see [a site in another folder](#a-site-in-another-folder)               |
| `SK_BODY_SIZE_LIMIT`       | `10485760`       | [Size of requests](#size-of-requests), in bytes                                               |
| `SK_FETCH_TIMEOUT_MS`      | `10000`          | How long `sk_fetch()` waits, in milliseconds                                                  |
| `SK_TRUSTED_PROXY_HEADERS` |                  | `true` for a site [behind a proxy](#behind-a-proxy)                                           |
| `SK_TRUSTED_PROXY_IPS`     | `127.0.0.1,::1`  | The addresses of the proxies                                                                  |
| `SK_XFF_DEPTH`             | `1`              | The number of proxies in a row                                                                |
| `SK_DEBUG`                 |                  | `1` writes more to PHP's error log. `ADAPTER_DEBUG` does the same                             |

In `js-ssr` mode, PHP also reads these:

| Name                       | Default                 | What it is                                                                      |
| -------------------------- | ----------------------- | ------------------------------------------------------------------------------- |
| `PHP_SIDECAR_URL`          | `http://127.0.0.1:3000` | Where Node listens. `SIDECAR_HOST` and `SIDECAR_PORT` can set the parts         |
| `ALLOW_NONLOCAL_SIDECAR`   |                         | `1` lets that be another machine. Nothing encrypts the way there, unless it is `https` |
| `PROXY_CONNECT_TIMEOUT_MS` | `500`                   | How long PHP waits for the connection to Node                                   |
| `PROXY_TIMEOUT_MS`         | `10000`                 | How long it waits for the next part of an answer                                |
| `MAX_BODY_BYTES`           | `SK_BODY_SIZE_LIMIT`    | A limit of its own for requests that go to Node                                 |

And Node reads `SK_ORIGIN`, `SK_BODY_SIZE_LIMIT`, `SK_TRUSTED_PROXY_HEADERS`, `SK_TRUSTED_PROXY_IPS`,
`SK_XFF_DEPTH` and `SK_DEBUG` from the environment it is started in, and two of its own: `PORT`, which is `3000`,
and `SK_SIDECAR_HOST`, which is `127.0.0.1`.

## Headers and caches

- Files in `_app/immutable/` may stay in browsers for a year: other content gets another name.
- The adapter gives static pages and eligible buffered HTML an `ETag`. A matching conditional request can get
  a `304` response. Request-dependent shells and streaming pages can omit the tag.
- PHP page data and errors thrown by loads, actions and endpoints use `Cache-Control: private, no-store`.
  A page error can be HTML or JSON and varies by `Accept`. Prerendered `__data.json` files on Apache use `no-cache`
  so browsers revalidate them.
- For personalized HTML, call `$event['setHeaders'](['cache-control' => 'private, no-store'])` in the load.
  PHP's session headers depend on the host's `session.cache_limiter` setting.
- `precompress` makes smaller copies of files. For pages, that is up to the server.
- Apache gets `X-Content-Type-Options: nosniff`. Other security headers depend on your site.
- SvelteKit's [`csp`](https://svelte.dev/docs/kit/configuration#csp) works. Under such a policy, slow values
  arrive with the page and not after it.

## Addresses

SvelteKit's [`trailingSlash`](https://svelte.dev/docs/kit/page-options#trailingSlash) decides whether a page
is at `/about` or `/about/`. For the first, which is the default, `/about/` shows the page too, with a
`Link` header that names the right address to search engines. For the second, `/about` redirects.

An address that is no page gets the status 404 and your `src/error.html`. With the option `fallback`, it
gets the start page of the client with the status 200, and the client shows the page or your
`+error.svelte`. An address that looks like a file, such as `/missing.png`, is always a 404.

## Streaming

[Slow values](PHP-ROUTES.md#slow-values), and pages that stream in `js-ssr` mode, need a server that passes
on each part of an answer when it comes. The rules for nginx above do that. Apache holds small parts back when
it compresses pages, and with PHP-FPM until its buffer is full, unless the host sets `flushpackets=on`.

If parts are held back, nothing breaks. The page arrives a little later, and complete.

## PHP files of your own

The build copies `static/` as it is, with PHP files in it. `static/legacy/tool.php` runs at `/legacy/tool.php`
and at `/legacy/tool`, like on a host without SvelteKit: in its own folder, without `$event` or the `sk_`
functions, and with the `Authorization` header.

Such files are public. For PHP that belongs to the app, use [endpoints](PHP-ROUTES.md#endpoints).

## A site in another folder

A site is built for one address. If it is not at the root of a domain, tell SvelteKit with `paths.base`, and
upload the site to the folder with that name.

If only the host knows the place, or if one build goes to several, the adapter has two options:

- `basePath: '/preview'` is the path on the host, when it is different from `paths.base`.
- `baseMode: 'auto'` finds out for every request where the site is. PHP's own server cannot tell: set
  `SK_BASE_PATH` for it, to `/` at the root.

Both need SvelteKit's relative paths, which are the default: do not set `paths.relative` to `false`. In your
own links, use `resolve()` from `$app/paths` and in PHP `sk_base_path()`.

`SK_BASE_PATH` on the host is stronger than both options. Use it when a proxy shows the site at another path
than the one it has on the host.

## `js-ssr`: PHP and Node

```js
adapter({ mode: 'js-ssr' });
```

PHP gets every request. It answers with files, prerendered pages and PHP endpoints, and passes everything else
to a Node server that runs SvelteKit. The build makes two folders:

- `build/` is the public one. Upload it [as described above](#upload-a-site).
- `build-server/` is the Node server. Keep it where visitors cannot reach it.

`build-server/` has the code of your app and not its packages, so it has to be next to a `package.json` and a
`node_modules` folder:

```text
/srv/my-app/
	package.json
	node_modules/
	build/           the folder that the domain shows
	build-server/    only for Node
```

The app's server code imports `@sveltejs/kit` and `svelte`, which new projects have in `devDependencies`. Move
them to `dependencies` before you install with `npm ci --omit=dev`, together with what else runs on the server.

Start it with `node build-server/handler.mjs`, and let the system keep it running, for example with systemd:

```ini
[Unit]
Description=My app
After=network.target

[Service]
User=www-data
WorkingDirectory=/srv/my-app
Environment=SK_ORIGIN=https://example.com
Environment=SK_TRUSTED_PROXY_HEADERS=true
ExecStart=/usr/bin/node build-server/handler.mjs
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

- Set the same `SK_ORIGIN` for PHP and for Node.
- `SK_TRUSTED_PROXY_HEADERS` lets Node believe PHP, which tells it the address of the visitor. Without it,
  `getClientAddress()` is `127.0.0.1`. PHP sends one address, so do not set `SK_XFF_DEPTH` for Node.
- Node only listens on `127.0.0.1`, so that nobody gets around PHP. Another `SK_SIDECAR_HOST` needs a firewall.
- After an update, upload both folders and restart Node.
- `/__health` and `/__ready` answer 200 as soon as Node takes requests.
- When Node does not answer, visitors get the status 502, and 504 when it takes too long.

It needs the version of Node that your SvelteKit asks for: at least 18.17 for SvelteKit 2, and 22.17 for 3.

## Builds for several sites

If one project makes several sites, let the build check that it made the right one. It stops when a text is
missing, or when one is there that belongs to another site:

```js
adapter({
	buildIdentity: {
		name: 'shop',
		required: ['shop.example.com'],
		forbidden: ['staging.example.com']
	}
});
```

It looks into the `.php`, `.html` and `.json` files of the build, or those with the endings in `extensions`.
The variables `SVELTEKIT_PHP_BUILD_IDENTITY`, `SVELTEKIT_PHP_BUILD_REQUIRED_MARKERS` and
`SVELTEKIT_PHP_BUILD_FORBIDDEN_MARKERS` do the same. The last two are lists in JSON, or texts with `;;`
between them.

`/_runtime/build-stamp.json` says which build is online: its mode, path, time, version of the adapter, these
texts, and what the variables `PUBLIC_SITE_ID` and `PUBLIC_SITE_URL` had when it was made. Everyone can
read it.

Every build deletes what is in `out`, so it only writes to folders in your project, or in the one that the system
has for temporary files. To build into another folder, name one above it in `SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS`,
a list with `;` between the names. Folders such as `/var` or `Documents` are refused all the same.

## When something does not work

PHP's error log has the reason for most problems, on lines with `[sveltekit-php]`.

| What you see                                                  | What to look at                                                                                  |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 500 at every address, on Apache                               | The host does not allow a rule in `.htaccess`. Apache's error log names it.                      |
| Addresses with parameters are not found, on Apache            | `.htaccess` was not uploaded, or the host does not read it. Private files are open then, too.    |
| The browser shows PHP code or saves it                        | The host does not run PHP in this folder.                                                        |
| "Invalid request origin configuration"                        | [`SK_ORIGIN`](#the-address-of-your-site) is missing, or is not an address.                       |
| "Cross-site form submissions are forbidden"                   | `SK_ORIGIN` is another address than the one in the browser: `http`, `https` and `www` count.     |
| Data is there after a reload, but not after a click on a link | On SvelteKit 2, the plugin `phpLoads()` is missing in `vite.config.js`.                          |
| Data shows up late, or images from PHP do not                 | See [data](PHP-ROUTES.md#data): the page itself is made without PHP.                             |
| "Internal Error"                                              | Something in your PHP failed. The error log says what.                                           |
| 413                                                           | See [size of requests](#size-of-requests).                                                       |
| 502 or 504                                                    | [Node](#js-ssr-php-and-node) does not run, or needs more time than `PROXY_TIMEOUT_MS`.           |
| The site is still the old one                                 | PHP keeps compiled files. If `opcache.validate_timestamps` is off, restart PHP after an upload.  |
