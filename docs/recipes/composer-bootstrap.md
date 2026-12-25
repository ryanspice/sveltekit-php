# Composer packages

PHP files in your routes can use packages from [Composer](https://getcomposer.org), and classes of your own. The
adapter needs no option for that: the packages have to be on the host, beside the site.

## On your computer

Install packages in the folder of your project:

```sh
composer require nesbot/carbon
```

Load them in the route files that use them:

```php
<?php // src/routes/news/+page.server.php
require_once dirname(__DIR__, 2) . '/vendor/autoload.php';

use Carbon\Carbon;

function load($event) {
	return ['published' => Carbon::parse('2026-12-24')->diffForHumans()];
}
```

The build puts a copy of this file into `_protected/` in the site. From there, `dirname(__DIR__, 2)` is the folder
that has the site in it. While you develop, that is your project, because the site is in `build/`.

For classes of your own, tell Composer in `composer.json` where they are, and run `composer dump-autoload`:

```json
{
	"autoload": { "psr-4": { "App\\": "php/" } }
}
```

`App\Orders` is then in `php/Orders.php`, and the line above loads it as well.

## On the host

Keep the same places: `vendor/` and `php/` are next to the folder that your domain shows, where visitors cannot
reach them.

```text
/home/you/
	composer.json
	composer.lock
	php/
	vendor/           made by: composer install --no-dev --optimize-autoloader
	public_html/      everything that is in build/
```

Without a shell on the host, run that command on your computer, with the same version of PHP, and upload the result.

If the site is in a folder of the domain, such as `public_html/shop/`, visitors can reach the folder around it. Leave
the packages where they are, and write `dirname(__DIR__, 3)`.

## In one place

- **For all pages:** the line can be in `src/routes/+layout.server.php`, which runs before the files of every page.
  But then every page asks PHP each time someone comes by a link, also those that have no data from it. Endpoints do
  not run layouts and need a line of their own.
- **For everything:** PHP can load a file before any other. On most hosts, that is a line in `static/.user.ini`:

  ```ini
  auto_prepend_file=/home/you/vendor/autoload.php
  ```

  PHP's own server does not read this file. From PHP 8.4 on, start it with
  `php -d auto_prepend_file=vendor/autoload.php -S 127.0.0.1:8080 -t build build/router.php`. In PHP 8.3 it
  loads no other file before a router.
