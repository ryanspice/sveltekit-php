<?php
declare(strict_types=1);

/**
 * Finds what answers a request. The PHP built-in server asks for every request, Apache and other
 * servers for those they have no file for.
 */

require_once __DIR__ . '/compat.php';

const SK_MIME_TYPES = [
	'avif' => 'image/avif',
	'css' => 'text/css; charset=utf-8',
	'csv' => 'text/csv; charset=utf-8',
	'eot' => 'application/vnd.ms-fontobject',
	'gif' => 'image/gif',
	'htm' => 'text/html; charset=utf-8',
	'html' => 'text/html; charset=utf-8',
	'ico' => 'image/x-icon',
	'jpeg' => 'image/jpeg',
	'jpg' => 'image/jpeg',
	'js' => 'text/javascript; charset=utf-8',
	'json' => 'application/json',
	'map' => 'application/json',
	'md' => 'text/markdown; charset=utf-8',
	'mdx' => 'text/markdown; charset=utf-8',
	'mjs' => 'text/javascript; charset=utf-8',
	'mp3' => 'audio/mpeg',
	'mp4' => 'video/mp4',
	'otf' => 'font/otf',
	'pdf' => 'application/pdf',
	'png' => 'image/png',
	'svg' => 'image/svg+xml',
	'ttf' => 'font/ttf',
	'txt' => 'text/plain; charset=utf-8',
	'wasm' => 'application/wasm',
	'webm' => 'video/webm',
	'webmanifest' => 'application/manifest+json',
	'webp' => 'image/webp',
	'woff' => 'font/woff',
	'woff2' => 'font/woff2',
	'xml' => 'text/xml; charset=utf-8'
];

/** Whether a decoded path names something that only the server may read. */
function sk_is_private_path(string $path): bool {
	$segments = array_values(array_filter(explode('/', strtr($path, '\\', '/')), 'strlen'));
	foreach ($segments as $i => $segment) {
		// Windows ignores letter case, and dots and spaces at the end of a name.
		$name = strtolower(rtrim($segment, ' .'));
		if ($i === 0) {
			if (in_array($name, ['server', 'adapter', 'router.php'], true)) return true;
			if ($name === '_runtime') return array_slice($segments, 1) !== ['build-stamp.json'];
			if ($name === '.well-known') continue;
		}
		if ($name === '_protected' || $name === '_page.php' || $segment[0] === '.' || preg_match('/\.server(?:\.|$)/', $name)) return true;
	}
	return false;
}

/** Decode as often as a server in front of PHP might, to judge what a path really names. */
function sk_decode_fully(string $path): string {
	for ($i = 0; $i < 3 && str_contains($path, '%'); $i++) $path = rawurldecode($path);
	return strtr($path, '\\', '/');
}

/**
 * The public file at an encoded path under the canonical root, or null. Check `realpath` too, so
 * links, letter case and the other names a file system knows for a file make no difference.
 */
function sk_find_file(string $root, string $path, ?bool &$exists = null): ?string {
	$exists = false;
	// An encoded slash is part of a name, and no file has one in its name.
	if (str_contains($path, '%')) {
		if (preg_match('/%(?:2f|5c)/i', $path)) return null;
		$path = rawurldecode($path);
	}
	$file = realpath($root . $path);
	$exists = $file !== false;
	if ($file === false || !is_file($file) || !str_starts_with($file, $root . DIRECTORY_SEPARATOR)) return null;
	return sk_is_private_path(substr($file, strlen($root) + 1)) ? null : $file;
}

/** Send a file. PHP files are returned: the caller runs them, in the global scope. */
function sk_answer_with(string $file): ?string {
	$extension = strtolower(pathinfo($file, PATHINFO_EXTENSION));
	if ($extension === 'php') {
		$_SERVER['SCRIPT_FILENAME'] = $file;
		chdir(dirname($file));
		return $file;
	}
	$type = SK_MIME_TYPES[$extension] ?? null;
	if ($type === null && function_exists('mime_content_type')) $type = mime_content_type($file) ?: null;
	header('Content-Type: ' . ($type ?? 'application/octet-stream'));
	header('Content-Length: ' . filesize($file));
	if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'HEAD') readfile($file);
	return null;
}

/** Redirect within the app. `$path` is still encoded and starts with one slash. */
function sk_route_redirect(string $path, string $query, int $status): void {
	header('Location: ' . SK_BASE_PATH . $path . ($query === '' ? '' : '?' . $query), true, $status);
}

function sk_not_found(): never {
	if (!str_contains($_SERVER['HTTP_ACCEPT'] ?? '', 'text/html')) sk_abort(404, '404 Not Found');
	sk_error_document(404, 'Not Found');
}

/**
 * Only patterns under a literal prefix of the address can match. For /api/items/42, check the
 * groups at "", "/api", "/api/items" and so on. The earliest match in Kit's order wins, even
 * when it has no PHP file or a shorter prefix. Each group is already in that order.
 */
function sk_match_route(string $address): ?string {
	[$depth, $groups] = require __DIR__ . '/route-manifest.php';
	if (!$groups) return null;
	$path = sk_decode_pathname($address);
	$prefix = '';
	$first = PHP_INT_MAX;
	$page = null;
	// The path starts with a slash. Keep one extra part so the last folder is never cut short.
	foreach (explode('/', $path, $depth + 2) as $i => $part) {
		if ($i > $depth) break;
		if ($i) $prefix .= '/' . $part;
		$group = $groups[$prefix] ?? null;
		if ($group === null) continue;
		// Only single-route groups are packed. Larger groups can stop at the first match
		// without decoding any of the later routes.
		if (is_string($group)) $group = json_decode($group, true, 512, JSON_THROW_ON_ERROR);
		foreach ($group as [$order, $pattern, $folder]) {
			if ($order >= $first) break;
			if (!preg_match($pattern, $path)) continue;
			$first = $order;
			$page = $folder;
			break;
		}
	}
	return $page;
}

/**
 * Answer a request. Returns the PHP file that does, for the caller to run, or null when the answer
 * has been sent. `$app` has the base path the app was built for (null when it follows from the
 * folder the app is in), the name of the folder with its assets, the page for unknown addresses,
 * and whether a Node server answers what has no file.
 */
function sk_route(array $app): ?string {
	// Resolve the root once. A single request may try several public files before matching a route.
	$root = realpath(dirname(__DIR__));
	if ($root === false) sk_abort(404, '404 Not Found');
	$root = rtrim($root, '/\\');
	// The built-in server names the requested address as the running file.
	sk_mount($app['base'] ?? (PHP_SAPI === 'cli-server' ? '' : null));

	[$path, $query] = sk_request_target();
	$path = preg_replace('~/{2,}~', '/', $path);
	$decoded = sk_decode_fully($path);
	if (preg_match('~[\x00-\x1f\x7f]|(?:^|/)\.\.?(?:/|$)~', $decoded)) sk_abort(400, 'Bad Request');

	$isInside = SK_BASE_PATH === '' || $path === SK_BASE_PATH || str_starts_with($path, SK_BASE_PATH . '/');
	if ($isInside && SK_BASE_PATH !== '') {
		$path = substr($path, strlen(SK_BASE_PATH)) ?: '/';
		$decoded = sk_decode_fully($path);
	}
	if (sk_is_private_path($decoded)) sk_abort(403, 'Access Denied');
	$file = sk_find_file($root, $path, $exists);
	if (!$isInside) {
		if ($path === '/') {
			sk_route_redirect('/', $query, 308);
			return null;
		}
		// Browsers and crawlers ask for some files at the root of a site, such as `/robots.txt`.
		if ($file === null || str_ends_with(strtolower($file), '.php')) sk_abort(404, '404 Not Found');
	}
	if ($file !== null) return sk_answer_with($file);

	// A page's data comes from the folder that has its page.
	$isData = str_ends_with($path, '/__data.json');
	$address = $isData ? (substr($path, 0, -strlen('/__data.json')) ?: '/') : $path;
	$entry = $isData ? '__data.php' : 'index.php';
	$folder = rtrim($address, '/');
	// A missing path has no index files. A missing __data.json may still have a PHP handler.
	$file = $isData || $exists ? sk_find_file($root, $folder . '/' . $entry) : null;
	if ($file !== null) return sk_answer_with($file);

	$hasSlash = str_ends_with($address, '/');
	if (!$isData) {
		$file = $exists ? sk_find_file($root, $folder . '/index.html') : null;
		if ($file !== null) {
			if ($hasSlash) return sk_answer_with($file);
			// The page's relative links count on the slash.
			sk_route_redirect($address . '/', $query, 301);
			return null;
		}
		// `/name` stands for `name.php` and `name.html`, unless the build wrote that file. Apache looks
		// for them by itself: here, the rules a site has for its own files would not count.
		$isServed = $hasSlash || preg_match('~/(?:index|__data)$~', $address)
			|| preg_match('/apache|litespeed/i', $_SERVER['SERVER_SOFTWARE'] ?? '');
		foreach ($isServed ? [] : ['.php', '.html'] as $extension) {
			$file = sk_find_file($root, $address . $extension);
			if ($file !== null) return sk_answer_with($file);
		}
	}

	$isAsset = str_starts_with($path, '/' . $app['assets'] . '/');
	// A page that exists and has no data here must not get the data of a route with a parameter.
	$isSettled = $isAsset || ($isData && sk_find_file($root, $folder . '/index.php') !== null);
	$page = $isSettled ? null : sk_match_route($address);
	if ($page !== null) {
		$file = $root . '/' . $page . '/' . $entry;
		if (is_file($file)) return sk_answer_with($file);
	}

	if ($app['proxy']) {
		require_once __DIR__ . '/proxy.php';
		sk_proxy(SK_BASE_PATH);
	}
	if ($isData) sk_send_json(['message' => 'Not Found'], 404);
	// A missing image or script is not a page.
	if ($isAsset || isset(SK_MIME_TYPES[strtolower(pathinfo($path, PATHINFO_EXTENSION))])) sk_abort(404, '404 Not Found');
	$isRead = in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true);
	if (!$isRead || $app['fallback'] === null) sk_not_found();
	return sk_answer_with($root . '/' . $app['fallback']);
}
