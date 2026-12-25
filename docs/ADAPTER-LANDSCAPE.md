# How it compares with other adapters

There are many ways to put a SvelteKit app online, and a few other projects bring PHP into one. This page
says when `sveltekit-php` fits, when something else fits better, and what it leaves out on purpose.

## Which one for what

| You have or want                                                    | Use                                                                                                                          |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| A PHP host, and data, forms or endpoints written in PHP             | `sveltekit-php` in `php-static` mode                                                                                         |
| A PHP host that can also keep a Node process running                | `sveltekit-php` in `js-ssr` mode                                                                                             |
| Only static files, with no server code of your own                  | [`@sveltejs/adapter-static`](https://svelte.dev/docs/kit/adapter-static). With `trailingSlash = 'always'`, its files work on a PHP host too |
| A host that runs Node, and no PHP                                   | [`@sveltejs/adapter-node`](https://svelte.dev/docs/kit/adapter-node). `js-ssr` would only add a step                         |
| Pages as templates for a PHP framework, Blade, Handlebars and so on | [`sveltekit-adapter-html-like`](https://github.com/idleberg/sveltekit-adapter-html-like)                                     |
| A Svelte app inside a WordPress post                                | [`sveltekit-adapter-wordpress-shortcode`](https://github.com/tomatrow/sveltekit-adapter-wordpress-shortcode) (last changed in 2022) |
| A Svelte app as a page of WordPress' admin area                     | [`sveltekit-adapter-wordpress-admin`](https://github.com/lolcabanon/sveltekit-adapter-wordpress-admin)                       |
| A SvelteKit server on Node that calls PHP files through PHP-FPM     | [`vite-plugin-sveltekit-php-backend`](https://github.com/basuke/vite-plugin-sveltekit-php-backend) (last changed in 2023)    |

That last one has the same file names, such as `+page.server.php`, but works the other way round: there,
SvelteKit is the server and asks PHP for data. Here, PHP is the server and `php-static` needs no Node at all.

## What each can do

|                                            | `php-static`                      | `js-ssr`             | adapter-static          | adapter-node   |
| ------------------------------------------ | --------------------------------- | -------------------- | ----------------------- | -------------- |
| Runs on the host                           | PHP                               | PHP and Node         | any web server          | Node           |
| Pages rendered for each request            | no                                | yes                  | no                      | yes            |
| Fresh data in the HTML                     | yes, as data for the hydration    | yes                  | no                      | yes            |
| Loads and guards on the server             | PHP                               | JavaScript           | no                      | JavaScript     |
| Form actions                               | PHP (see below)                   | JavaScript           | no                      | JavaScript     |
| Endpoints                                  | PHP                               | JavaScript and PHP   | prerendered ones        | JavaScript     |
| Hooks, matchers in JavaScript on the host  | no                                | yes                  | no                      | yes            |
| `read` from `$app/server`, instrumentation | no                                | yes                  | no                      | yes            |
| Remote functions                           | no                                | no                   | prerendered ones        | yes            |

"Fresh data in the HTML" in `php-static` means: PHP puts the data of the request into the page that
SvelteKit rendered before, and the client shows it when it starts. The text of the page itself is that of the
build until then. Search engines that do not run JavaScript see the text of the build.

It is the same with forms. PHP runs the action for every visitor, but only one with JavaScript sees its result in the
page. A redirect works for all of them.

## Left out on purpose

- **Svelte components rendered by PHP.** That would need a second Svelte. `js-ssr` is the answer if HTML has
  to be rendered for each request.
- **Logins, roles, image resizing, cached pages that renew themselves.** These belong in your app, in a
  library, or in front of the site. PHP files in your routes can use what your host has.
- **Plugins for WordPress** and other systems. Put the app [next to them](recipes/wordpress.md).
- **Changes to the HTML after the build.** `src/app.html` and hooks can do that while SvelteKit renders.

## Ideas for later

None of these is promised:

- PHP files that run in `vite dev`.
- A `js-ssr` server in one bundle, without `node_modules` on the host.
- Rules for nginx written by the build, like `.htaccess` is.
- Remote functions; the [policy](REMOTE-FUNCTIONS-ALPHA-POLICY.md) says what that takes.
