<?php
declare(strict_types=1);

/** `+server.php` endpoints, including those that share their address with a page. */

require_once __DIR__ . '/compat.php';

function sk_request_body(): string {
	return sk_read_limited_body();
}

function sk_json_body() {
	return json_decode(sk_read_limited_body(), true);
}

/** Whether the Accept header ranks HTML above JSON and above "anything". */
function sk_prefers_html(): bool {
	$ranges = [];
	foreach (explode(',', $_SERVER['HTTP_ACCEPT'] ?? '*/*') as $i => $range) {
		if (!preg_match('~^\s*([^/\s]+)/([^;\s]+)\s*(?:;.*?\bq=([0-9.]+))?~', $range, $part)) continue;
		// Quality first, then exact types before wildcards, then the order in the header.
		$quality = (float)($part[3] ?? 1);
		if ($quality <= 0) continue;
		$ranges[] = [-$quality, $part[2] === '*', $part[1] === '*', $i, strtolower($part[1] . '/' . $part[2])];
	}
	sort($ranges);
	foreach ($ranges as $range) {
		if (in_array($range[4], ['text/html', 'text/*'], true)) return true;
		if (in_array($range[4], ['application/json', 'application/*', '*/*'], true)) return false;
	}
	return false;
}

/** Whether the page answers at an address that also has an endpoint. The rules are SvelteKit's. */
function sk_is_for_page(array $handlers): bool {
	$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
	if (!in_array($method, ['GET', 'HEAD', 'POST'], true)) return false;
	if ($method === 'POST') {
		if (($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true') return true;
	} else {
		header('Vary: Accept', false);
	}
	$handled = isset($handlers[$method]) || ($method === 'HEAD' && isset($handlers['GET']));
	return !$handled || sk_prefers_html();
}

/**
 * Every generated endpoint starts here, before it loads any of its own PHP files. Returns null when
 * the request is for the page at the same address.
 */
function sk_endpoint(array $endpoint): ?array {
	sk_mount($endpoint['base'], $endpoint['depth']);
	if ($endpoint['page'] && sk_is_for_page($endpoint['handlers'])) return null;
	if (sk_is_foreign_form()) sk_abort(403, 'Cross-site POST form submissions are forbidden');
	if (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD', 'OPTIONS'], true)) sk_read_limited_body();
	ob_start();
	return $endpoint;
}

/** Answer for an endpoint when one of its files threw this. */
function sk_stop_endpoint(Throwable $error): never {
	if ($error instanceof SK_Redirect) {
		header('Location: ' . $error->location, true, $error->status);
		exit;
	}
	$error = sk_public_error($error);
	header('Cache-Control: private, no-store');
	// SvelteKit sends the error itself. Version 1 of this adapter wrapped it, so both work.
	sk_send_json($error + ['type' => 'error', 'error' => $error], $error['status']);
}

function sk_endpoint_response(array $endpoint): void {
	// Drop what the route files printed while they were loaded, such as blank lines at their end.
	ob_end_clean();
	$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
	$handlers = $endpoint['handlers'];
	if (isset($handlers['GET'])) $handlers += ['HEAD' => $handlers['GET']];
	if (!isset($handlers[$method])) sk_method_not_allowed(array_keys($handlers));

	$event = sk_event($endpoint);
	$event['request'] = new SK_Request($event['url']->href, sk_request_headers());
	try {
		$result = $handlers[$method]($event);
		$body = $result['body'] ?? null;
		$isJson = is_array($body) || is_object($body);
		$text = $isJson ? sk_json_encode($body) : (string)$body;
	} catch (Throwable $error) {
		sk_stop_endpoint($error);
	}
	if (isset($result['status'])) http_response_code((int)$result['status']);
	if ($isJson) header('Content-Type: application/json');
	sk_set_headers($result['headers'] ?? []);
	echo $text;
}
