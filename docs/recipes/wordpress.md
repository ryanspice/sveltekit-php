# WordPress as a source of content

WordPress can keep your posts while SvelteKit shows them. It stays a site of its own, for example at
`cms.example.com`, and your app asks its [REST API](https://developer.wordpress.org/rest-api/), which every
WordPress has.

## Posts in the build

SvelteKit can load the posts while it renders the site. Search engines then find the text in the HTML, and
WordPress does not have to answer when visitors come:

```js
// src/routes/blog/[slug]/+page.server.js
import { error } from '@sveltejs/kit';

const POSTS = 'https://cms.example.com/wp-json/wp/v2/posts';

export async function entries() {
	const response = await fetch(`${POSTS}?per_page=100&_fields=slug`);
	return await response.json();
}

export async function load({ params, fetch }) {
	const response = await fetch(`${POSTS}?slug=${params.slug}&_fields=title,content`);
	const [post] = await response.json();
	if (!post) error(404, 'There is no such post');
	return { title: post.title.rendered, html: post.content.rendered };
}
```

```svelte
<!-- src/routes/blog/[slug]/+page.svelte -->
<script>
	import Html from '#lib/Html.svelte'; // in SvelteKit 2: '$lib/Html.svelte'

	let { data } = $props();
</script>

<h1><Html html={data.title} /></h1>
<Html html={data.html} />
```

`Html.svelte` is the component from [the guide](../PHP-ROUTES.md#images-and-html). It shows whatever WordPress sends, so
only do this with a WordPress whose authors you trust.

New posts and changes need a new build. WordPress sends at most 100 posts at a time; more are at `&page=2` and so on.

## Changes without a new build

Add a PHP file that loads the same post for every visitor:

```php
<?php // src/routes/blog/[slug]/+page.server.php
function load($event) {
	$query = ['slug' => $event['params']['slug'], '_fields' => 'title,content'];
	$response = sk_fetch('https://cms.example.com/wp-json/wp/v2/posts?' . http_build_query($query));
	if (!$response->ok()) sk_error(502, 'The blog does not answer');
	$posts = $response->json();
	if (!$posts) sk_error(404, 'There is no such post');
	return [
		'title' => $posts[0]['title']['rendered'],
		'html' => $posts[0]['content']['rendered']
	];
}
```

SvelteKit still uses the JavaScript file for the HTML of the build, and the host uses this one. For posts that did
not exist when you built the site, add this line to the JavaScript file:

```js
export const prerender = 'auto';
```

Their pages have no text in the HTML until the next build: the browser renders them.

WordPress now has to answer for every visitor. If that is too slow, leave the PHP file out, and let WordPress start a
new build when a post changes.

## An app beside WordPress

If WordPress has the domain, the app can have a folder in it. Set SvelteKit's `paths.base` to `/shop`, and upload the
build as the folder `shop/` next to `wp-admin/`. There, only the rules of the app count, on Apache by themselves. On
nginx, add [the rules for a site at `/shop`](../HOSTING-CONTRACT.md#nginx) to those that WordPress has.

If the app has the domain, give WordPress another one, such as `cms.example.com`. A WordPress in a folder of the app
would be gone after the next upload.

A Svelte app inside a WordPress post, or in its admin area, needs [another adapter](../ADAPTER-LANDSCAPE.md).
