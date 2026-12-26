# SvelteKit PHP Adapter

Build a [SvelteKit](https://svelte.dev/docs/kit) app for a PHP host.

SvelteKit renders your pages when you build the site. PHP files next to them load data, handle forms
and answer as endpoints. The result is a folder that you can upload to ordinary shared hosting, and in
the browser it is still a SvelteKit app. If pages have to be rendered for each request, the adapter can
also put PHP in front of a Node server.

> **Status:** `2.0.0-alpha.1` is a [GitHub prerelease](https://github.com/ryanspice/sveltekit-php/releases/tag/v2.0.0-alpha.1).
> The npm `latest` tag still points to `1.0.1`. [Install this build](#set-it-up) or read the
> [migration notes](docs/MIGRATION-2.0.md) if you use version 1.

## Choose a mode

|                               | `php-static` (default)                                              | `js-ssr`                                               |
| ----------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------ |
| The host runs                 | PHP                                                                 | PHP and Node                                           |
| Pages are rendered            | when you build                                                      | for each request                                       |
| Data, form actions, endpoints | PHP files                                                           | JavaScript files, and PHP files for endpoints          |
| Fits                          | shared hosting: blogs, marketing sites, apps with a back end in PHP | pages whose HTML has to be different for every visitor |

Mode choice:

- Choose `php-static` if the HTML of your pages can be made ahead of time. PHP can still put fresh data
  into them for every request, and guard them.
- Choose `js-ssr` if a page needs SvelteKit's own rendering on the server, streaming from JavaScript
  loads, or `+page.server.js` files at run time. The host has to keep a Node process running.
- Neither mode runs SvelteKit's remote functions. The build stops when it finds them; see
  [`docs/REMOTE-FUNCTIONS-ALPHA-POLICY.md`](docs/REMOTE-FUNCTIONS-ALPHA-POLICY.md).

PHP cannot run Svelte components, so in `php-static` mode a page that was not prerendered is rendered by
the browser.

## Set it up

You need PHP 8.1 or newer on the host (use a version that still gets security fixes) and SvelteKit 2 or
3 in your app. Run this in your app to install the GitHub prerelease.

```sh
pnpm add -D https://github.com/ryanspice/sveltekit-php/releases/download/v2.0.0-alpha.1/sveltekit-php-2.0.0-alpha.1.tgz
```

To build the package yourself, use Node 24 and [pnpm](https://pnpm.io) 11.21.0.
The frozen install provides [Bun](https://bun.sh) 1.2.23 for the adapter bundle.

```sh
git clone --branch v2.0.0-alpha.1 https://github.com/ryanspice/sveltekit-php
cd sveltekit-php
pnpm install --frozen-lockfile
npm pack
```

Then install the file in your app:

```sh
pnpm add -D ../sveltekit-php/sveltekit-php-2.0.0-alpha.1.tgz
```

**SvelteKit 3** has its config in `vite.config.js`:

```js
import { sveltekit } from '@sveltejs/kit/vite';
import adapter from 'sveltekit-php';

export default {
	plugins: [sveltekit({ adapter: adapter() })]
};
```

**SvelteKit 2** has it in `svelte.config.js`:

```js
import adapter from 'sveltekit-php';

export default {
	kit: { adapter: adapter() }
};
```

For `php-static`, SvelteKit 2 also needs a plugin in `vite.config.js`. It tells the client which pages have
data from PHP:

```js
import { sveltekit } from '@sveltejs/kit/vite';
import { phpLoads } from 'sveltekit-php';

export default {
	plugins: [phpLoads(), sveltekit()]
};
```

For `php-static`, let SvelteKit render your pages, for example all of them with a
`src/routes/+layout.js`:

```js
export const prerender = true;
```

## Add PHP

**Data for a page**, in `src/routes/about/+page.server.php`:

```php
<?php
function load($event) {
	return [
		'title' => 'About Us',
		'server_time' => time()
	];
}
```

The page gets it like any other data: `let { data } = $props();`. All of it goes to the browser, so only
return what visitors may see. SvelteKit renders the page without PHP, so at that time the values are
missing: write `data.title ?? ''`.

**A form**, in `src/routes/contact/+page.server.php`:

```php
<?php
function load($event) {
	return ['title' => 'Contact'];
}

function action_default($event) {
	$email = $event['formData']['email'] ?? '';
	if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
		return sk_fail(400, ['email' => $email, 'invalid' => true]);
	}
	return ['success' => true];
}
```

`enhance` from `$app/forms` and the `form` prop work as usual. Actions need to know the address of your site: see
[`SK_ORIGIN`](docs/HOSTING-CONTRACT.md#the-address-of-your-site).

**An endpoint**, in `src/routes/api/hello/+server.php`:

```php
<?php
function GET($event) {
	return ['body' => ['msg' => 'Hello from PHP']];
}
```

Arrays are sent as JSON. An endpoint can also set the status and headers, as in
`src/routes/api/health/+server.php`:

```php
<?php
function GET($event) {
	return [
		'status' => 200,
		'headers' => ['Cache-Control' => 'no-store'],
		'body' => ['ok' => true]
	];
}
```

[PHP in your routes](docs/PHP-ROUTES.md) has the rest: layouts and guards, parameters, cookies,
redirects and errors, uploads, streaming, and what `$event` holds.

## Options

```js
adapter({ mode: 'php-static', out: 'build', fallback: true });
```

| Option          | Default        | What it does                                                                                                                                                                                    |
| --------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`          | `'php-static'` | `'php-static'` or `'js-ssr'`, see [above](#choose-a-mode).                                                                                                                                      |
| `out`           | `'./build'`    | The folder for the site. Every build empties it.                                                                                                                                                |
| `assets`        | `out`          | An explicit folder separates client files in `php-static`. In `js-ssr`, they also stay in `out`. An absolute URL leaves files in `out`.                                                         |
| `fallback`      | `false`        | What answers at an address that is no page: `false` for a 404, `true` for the client, which then shows `+error.svelte` or a page of its own. A string such as `'app.html'` also names the file. |
| `precompress`   | `false`        | Also write `.br` and `.gz` copies of files, which Apache then sends.                                                                                                                            |
| `strict`        | `true`         | Stop the build at a mistake in the routes. `false` only warns.                                                                                                                                  |
| `basePath`      | `paths.base`   | The path of the site on its host, if it is another one than SvelteKit built the app for. `php-static` only.                                                                                     |
| `baseMode`      | `'fixed'`      | `'auto'` lets the site work in whichever folder it is in. `php-static` only.                                                                                                                    |
| `buildIdentity` | `false`        | Texts that the build has to contain, or must not contain. See [builds for several sites](docs/HOSTING-CONTRACT.md#builds-for-several-sites).                                                    |

## Try it

PHP's own server is enough to look at a finished `php-static` build:

```sh
pnpm run build
SK_ORIGIN=http://127.0.0.1:8080 php -S 127.0.0.1:8080 -t build build/router.php
```

In PowerShell, set the variable first: `$env:SK_ORIGIN = 'http://127.0.0.1:8080'`.

PHP files do not run in `vite dev`. [PHP in your routes](docs/PHP-ROUTES.md#development) shows how to
get their data there.

## Put it online

Upload everything in `build` to the folder that your domain shows, into an empty folder or in place of
the whole last version. On Apache, and hosts that read `.htaccess` files, that is all: the build brings
its own. Then set `SK_ORIGIN`, for example with a line in `static/.htaccess`, which the build adds to
its rules:

```apacheconf
SetEnv SK_ORIGIN https://example.com
```

[Hosting](docs/HOSTING-CONTRACT.md) has the rules for nginx, the setup of `js-ssr`, all settings, and
what to look at when something does not work.

## What it does not do

- Render Svelte components in PHP.
- Run `+page.server.js`, `+server.js`, hooks or parameter matchers in `php-static`. SvelteKit uses them
  while it prerenders, but nothing runs them on the host. The build names the ones that visitors would
  miss.
- Remote functions, `read` from `$app/server` and `instrumentation.server.js` in `php-static`.

## Tested with

Every change runs against SvelteKit 2 and 3 with the packed adapter, on PHP 8.3 and 8.5, with PHP's own
server, Apache and nginx. On PHP 8.1, the smaller tests run. The versions of SvelteKit are in
[`docs/SVELTEKIT-3-COMPATIBILITY.md`](docs/SVELTEKIT-3-COMPATIBILITY.md). LiteSpeed reads the same
`.htaccess` files, but is not part of these tests.

## Documentation

- [PHP in your routes](docs/PHP-ROUTES.md)
- [Hosting](docs/HOSTING-CONTRACT.md)
- [From version 1 to 2](docs/MIGRATION-2.0.md), and the [changelog](CHANGELOG.md)
- Recipes: [Composer packages](docs/recipes/composer-bootstrap.md),
  [WordPress as a source of content](docs/recipes/wordpress.md)
- [How it compares with other adapters](docs/ADAPTER-LANDSCAPE.md)

## Work on the adapter

Run `pnpm install --frozen-lockfile` to link dependencies from pnpm’s shared store. Then run
`pnpm run dev` to start the demo app in `src/` together with a PHP server.

- [Project goals](https://github.com/ryanspice/sveltekit-php/blob/main/INTENT.md)
- [Contributor instructions](https://github.com/ryanspice/sveltekit-php/blob/main/AGENTS.md)
- [Build instructions](https://github.com/ryanspice/sveltekit-php/blob/main/OPERATIONS.md)
- [Tests for each type of change](https://github.com/ryanspice/sveltekit-php/blob/main/TESTING.md)

Files under `docs/` that start with `AUDIT-`, `CHAT-` or `EXECUTE-`, and those in `docs/security/`,
record earlier versions.

## License

[MIT](LICENSE)
