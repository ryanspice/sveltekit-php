# PHP in your routes

PHP files in `src/routes` load data, answer forms and serve endpoints. This page describes them for the
`php-static` mode. In `js-ssr` mode SvelteKit's own server renders the pages, runs their loads and
actions, and of the files here only `+server.php` counts.

- [Files and functions](#files-and-functions)
- [Data](#data)
- [Guards](#guards)
- [Forms](#forms)
- [Endpoints](#endpoints)
- [The event](#the-event)
- [Redirects, errors and requests](#redirects-errors-and-requests)
- [Shared code](#shared-code)
- [Development](#development)

## Files and functions

| File                 | Functions                                                         | Runs for                              |
| -------------------- | ----------------------------------------------------------------- | ------------------------------------- |
| `+page.server.php`   | `load`, `action_default`, `action_<name>`                         | the page in the same folder           |
| `+layout.server.php` | `load`                                                            | every page in its folder and below    |
| `+server.php`        | `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`        | its address                           |

Every function gets one argument, [the event](#the-event).

Folders work as in SvelteKit: `[id]`, `[[optional]]`, `[...rest]` and `(groups)`, in the same order of
precedence. A matcher such as `[id=integer]` is JavaScript, which does not run on the host. For pages the
build warns about it, and for PHP endpoints it stops. Use `[id]` there, and check the value in PHP.

`+page@.server.php` and `+layout@.server.php` leave out the PHP layouts of the folders above. A
`+page@.svelte` alone does not do that, so a page cannot lose its guard by a change of its looks.

If a folder has a file of the same kind in both languages, such as `+page.server.js` and
`+page.server.php`, SvelteKit uses the JavaScript one while it renders the page, and the host uses the
PHP one. `+page.js` and `+layout.js` run in the browser as always, and get the data from PHP.

## Data

```php
<?php // src/routes/products/[id]/+page.server.php
function load($event) {
	$product = find_product($event['params']['id']);
	if ($product === null) sk_error(404, 'There is no such product');
	return [
		'name' => $product['name'],
		'changed' => new DateTimeImmutable($product['changed'])
	];
}
```

```svelte
<script>
	let { data } = $props();
</script>

<h1>{data.name ?? ''}</h1>
```

PHP runs whenever someone opens the page or navigates to it. The data goes into the page's script, so it
shows up as soon as SvelteKit starts in the browser.

**PHP does not run during the build.** The HTML of a page is the same for every visitor, and it is made
without the data from PHP. That has three consequences:

- Your components have to cope with missing values: `data.name ?? ''`, `{#each data.items ?? [] as item}`.
- Search engines, and visitors without JavaScript, see the HTML from the build. Text that they should see
  has to be there at that time. A `+page.server.js` next to the PHP file can load it then.
- [Images and `{@html}`](#images-and-html) need a block around them.

### Values

A load returns an array with names. It can hold strings, numbers, booleans, `null`, arrays, `stdClass`
objects, objects that implement `JsonSerializable`, enums with values, and dates, which become a
JavaScript `Date`. Any other object is an error, so that a database row or a user with a password does
not get out by accident. The key `__proto__` and non-finite floats (`NAN`, `INF`) are errors as well.

### Images and HTML

When SvelteKit starts, it corrects what is different in the page now. Svelte 5 leaves two things as they are in the
HTML, even if they are empty there: the `src` and `srcset` of an image, and what `{@html}` shows. A block that only
exists with the data from PHP is no problem:

```svelte
{#if data.photo}<img src={data.photo} alt="" />{/if}
{#if data.text}{@html data.text}{/if}
```

If the build has a value for them as well, from a `+page.server.js`, use two blocks. The browser then always renders
its own:

```svelte
<!-- src/lib/Html.svelte -->
<script>
	import { browser } from '$app/env'; // in SvelteKit 2: '$app/environment'

	let { html } = $props();
</script>

{#if !browser}{@html html}{:else}{@html html}{/if}
```

### Slow values

`sk_defer()` sends the page first and the value when it is ready. In the browser it is a promise:

```php
<?php // src/routes/blog/[slug]/+page.server.php
function load($event) {
	return [
		'post' => find_post($event['params']['slug']),
		'comments' => sk_defer(fn() => find_comments($event['params']['slug']))
	];
}
```

```svelte
{#await data.comments}
	<p>Loading…</p>
{:then comments}
	{#each comments ?? [] as comment}<p>{comment.text}</p>{/each}
{:catch}
	<p>The comments could not be loaded.</p>
{/await}
```

Nothing can be sent as a header or cookie from such a function: the page has left by then. If the host
[holds answers back](HOSTING-CONTRACT.md#streaming) until they are complete, the value just arrives with
the rest. When a page uses a content security policy with script hashes, deferred values are computed in
place instead of streamed in extra `<script>` tags; nonce-based CSP does not cover streamed chunks.

### Data from layouts

The data of a `+layout.server.php` is part of `data` for the pages below, if SvelteKit has a layout in the
same folder: add a `+layout.svelte`. Without one, the build tells you, and only PHP can read the data. For a
[guard](#guards) that is fine.

A load gets what the PHP loads above it returned from `$event['parent']()`, or as the array
`$event['parentdata']`. Data from JavaScript loads is not part of that.

### When a load runs again

In the browser, SvelteKit asks for data again when something changed that the load depends on. The build
finds this out from the code: a load that reads `$event['params']` runs again for other parameters, one
that reads `$event['url']` for another address. If it cannot tell, for example because the file includes
others, the load runs for every navigation.

`$event['depends']('app:cart')` adds a name for `invalidate('app:cart')`.

## Guards

All loads of a page run before any of it is sent, from the root layout down. A load that redirects or fails
keeps the whole page and its data from the visitor:

```php
<?php // src/routes/(members)/+layout.server.php
function load($event) {
	session_start();
	if (!isset($_SESSION['user'])) sk_redirect(303, '/login');
	$event['locals']['user'] = $_SESSION['user'];
	return [];
}
```

Code outside of the functions works too: it may call `sk_redirect()` or `sk_error()`, or send a `Location`
header and `exit`. A file can also consist of such code only.

A guard counts for every way to a page: its address, a link in the app, its data and its forms. One thing is as
in SvelteKit: between pages of the same folder, the browser does not ask again if there is only the `load` of a
layout, and [nothing changed](#when-a-load-runs-again) that it depends on. Code outside of the functions runs
every time. On unprerendered pages (and pages with `ssr = false`), a direct visit runs PHP loads and
top-level guards twice: once before sending the HTML shell, and again when the browser requests
`__data.json`; deferred values arrive on that second request.

What a load does not guard:

- **Text in components.** It is in the JavaScript files, which everyone can open. Load such text with PHP.
- **Actions.** A form runs its action before any load. Check the visitor in the action as well, or in code
  outside of the functions, which runs first. That can also be in a `+layout.server.php`.
- **Endpoints.** Layouts do not run for them.

## Forms

```php
<?php // src/routes/login/+page.server.php
function action_default($event) {
	$name = $event['formData']['name'] ?? '';
	if ($name === '') return sk_fail(422, ['missing' => 'name']);
	$event['cookies']->set('name', $name, ['maxAge' => 86400]);
	sk_redirect(303, '/account');
}

function action_logout($event) {
	$event['cookies']->delete('name');
	return ['done' => true];
}
```

`action_logout` answers `<form method="POST" action="?/logout">`. What an action returns is `form` in the
page, with the status 200, or the one of `sk_fail()`.

Actions have more in their event:

| Key        | Value                                                            |
| ---------- | ---------------------------------------------------------------- |
| `formData` | fields and files together                                        |
| `post`     | the fields: `$_POST`, or a JSON body                             |
| `files`    | `$_FILES`                                                        |
| `body`     | the decoded body                                                 |
| `rawBody`  | the body as it was sent; empty for uploads, which PHP takes apart |

A form only counts if it comes from your own site. That needs its address, which is the setting
[`SK_ORIGIN`](HOSTING-CONTRACT.md#the-address-of-your-site): without it, forms get the status 400.

Use [`enhance`](https://svelte.dev/docs/kit/form-actions#Progressive-enhancement) on your forms. A form
without it also runs its action, but PHP cannot render the page that comes back:

- `form` has the result as soon as SvelteKit starts, and only on a page that was prerendered. Visitors
  without JavaScript never see it. A redirect works for everyone, for example to a page that says thanks.
- An action that calls `sk_error()` shows `src/error.html` instead of `+error.svelte`.

## Endpoints

```php
<?php // src/routes/api/orders/[id]/+server.php
function GET($event) {
	$order = find_order($event['params']['id']);
	if ($order === null) return ['status' => 404, 'body' => ['message' => 'Not found']];
	return ['body' => $order, 'headers' => ['Cache-Control' => 'private, no-store']];
}

function DELETE($event) {
	delete_order($event['params']['id']);
	return ['status' => 204];
}
```

- An array or object in `body` is sent as JSON. A string is sent as it is: name its type in `headers`,
  because PHP says `text/html` otherwise.
- A function can also use `header()`, `http_response_code()` and `echo` itself, and return nothing.
- `HEAD` uses `GET` if there is no function for it. Other methods get a 405 that lists the ones there are.
- `sk_request_body()` has the body as text and `sk_json_body()` decodes it. Both respect
  [the limit for its size](HOSTING-CONTRACT.md#size-of-requests).
- An endpoint may share its folder with a page. Then a browser gets the page, and a request that prefers
  JSON the endpoint, as in SvelteKit.

A form on another site cannot post to an endpoint, unless that site is in `csrf.trustedOrigins` of the
SvelteKit config. Requests without an `Origin` header are accepted, because scripts and webhooks send none.
Endpoints that change something need a check of their own, such as a session or a signature.

## The event

`$event` is an array. In loads, actions and endpoints it has:

| Key                | Value                                                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `params`           | the parameters of the route, decoded                                                                                        |
| `url`              | an object with `href`, `origin`, `protocol`, `host`, `hostname`, `port`, `pathname`, `search` and `searchParams`             |
| `request`          | an object with `method`, `url`, `header('name')`, `text()`, `json()`, `formData()` and `headers`: an array with the names as they were sent in endpoints, and an object with lowercase names elsewhere |
| `cookies`          | `get('a')`, `getAll()`, `set('a', 'b', $options)` and `delete('a')`; also `$event['cookies']['a']`                          |
| `locals`           | an array for your own values, shared by everything that runs for the request                                                |
| `route`            | an object with the `id` of the route, such as `/blog/[slug]`                                                                |
| `fetch`            | the function [`sk_fetch`](#redirects-errors-and-requests)                                                                   |
| `setHeaders`       | a function that takes an array of headers                                                                                   |
| `getClientAddress` | a function; behind a proxy it needs [settings](HOSTING-CONTRACT.md#behind-a-proxy)                                          |
| `depends`          | a function, see [when a load runs again](#when-a-load-runs-again)                                                           |
| `parent`           | a function, only in loads, see [data from layouts](#data-from-layouts)                                                      |
| `isDataRequest`    | whether the browser navigates, and only wants the data                                                                      |
| `method`           | the method of the request                                                                                                   |
| `query`, `server`  | `$_GET` without SvelteKit's own parameters, and `$_SERVER`                                                                  |

`searchParams` has `get('a')`, `getAll('a')` and `has('a')`, and works in `foreach`.

Cookies get SvelteKit's defaults: `HttpOnly`, `SameSite=Lax`, the path `/`, and `Secure` on HTTPS. The
options are `path`, `domain`, `maxAge`, `expires`, `httpOnly`, `secure` and `sameSite`.

## Redirects, errors and requests

| Function                          | What it does                                                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `sk_redirect($status, $location)` | Ends the function with a redirect. The status is 300 to 308; 303 is right after a form.                                  |
| `sk_error($status, $body)`        | Ends it with an error, 400 to 599. `$body` is a text, or an array with a `message`, which `+error.svelte` finds in `page.error`. |
| `sk_fail($status, $data)`         | The result of an action that did not accept its input. Return it.                                                        |
| `sk_defer($function)`             | A value that [follows later](#slow-values).                                                                              |
| `sk_base_path()`                  | The path of the site on its host, for links: `sk_base_path() . '/about'`. Empty at the root of a domain.                 |
| `sk_fetch($url, $options)`        | A request to another server, or to `/path` on this one if its address is set.                                            |

Any other exception is an error 500 for the visitor, with the text "Internal Error" and nothing else. The
message is in PHP's error log.

```php
$response = sk_fetch('https://api.example.com/items', [
	'method' => 'POST',
	'headers' => ['Authorization' => 'Bearer ' . getenv('API_TOKEN')],
	'body' => ['name' => 'New']
]);
if (!$response->ok()) sk_error(502, 'The shop does not answer');
$item = $response->json();
```

The answer has `ok()`, `status()`, `headers()`, `text()` and `json()`. An array in `body` is sent as JSON.
Only `http` and `https` work, redirects are not followed, and a request without an answer has the status 0. It
takes no longer than `SK_FETCH_TIMEOUT_MS`, which is 10 seconds unless you set it.

## Shared code

The build copies your route files to `_protected/` in the site, so their relative paths do not work there.
From a route file,

- `dirname(__DIR__)` is the folder of the site, and
- `dirname(__DIR__, 2)` is the folder that the site is in, which visitors cannot reach if the site is all
  that your domain shows. Put libraries, passwords and data there:

```php
require_once dirname(__DIR__, 2) . '/vendor/autoload.php';
```

The files of a page run together. Two of them cannot have a function with the same name, except for the ones
in [this table](#files-and-functions), and the build stops when they do.

PHP files in `static/` are copied as they are, and [run by themselves](HOSTING-CONTRACT.md#php-files-of-your-own).

## Development

`vite dev` does not run PHP. There are two ways to see your PHP at work:

1. **Look at the build.** Keep `npx vite build --watch` running next to PHP's server, and reload the page
   after a change. This is what the host will show:

   ```sh
   SK_ORIGIN=http://127.0.0.1:8080 php -S 127.0.0.1:8080 -t build build/router.php
   ```

   SvelteKit does not look for new files while it watches. Start the first command again after you add a page.

2. **Let `vite dev` ask PHP.** Add a `+page.server.js` next to the PHP file that gets the page's
   `__data.json` from the server above while you develop. The demo app of this repository does that:
   [`src/lib/server/php-dev.ts`](https://github.com/ryanspice/sveltekit-php/blob/main/src/lib/server/php-dev.ts)
   has the function, and `server.proxy` in its
   [`vite.config.ts`](https://github.com/ryanspice/sveltekit-php/blob/main/vite.config.ts) sends `/api` to
   PHP.

TypeScript does not know what PHP returns. Give `data` a type of your own:

```svelte
<script lang="ts">
	let { data }: { data: { name?: string } } = $props();
</script>
```

With `SK_DEBUG=1`, the error log also tells about output that was dropped, and why `sk_fetch` failed. On
SvelteKit 2, only include `phpLoads()` in `vite.config.js` when building in `php-static` mode, so `js-ssr`
builds do not mark PHP-only routes as having server loads.
