<?php
declare(strict_types=1);

/**
 * Pages without PHP files of their own. This file runs for each of them, so it stays small. The
 * rest of the runtime is only loaded for the rare request that needs it.
 */

/**
 * Whether the address ends with a slash that the page was not rendered for. Such a page is shown
 * all the same: a redirect could go in circles, because some servers, and version 1 of this
 * adapter, send browsers the other way, and browsers remember that.
 */
function sk_has_extra_slash(): bool {
	$path = explode('?', (string)($_SERVER['REQUEST_URI'] ?? '/'), 2)[0];
	return str_ends_with($path, '/') || str_ends_with($path, '/index.php');
}

/** Relative addresses in a page count on its own address, whose last part is `$name`. */
function sk_base_element(string $name): string {
	return sk_has_extra_slash() ? '<base href="../' . $name . '">' : '';
}

/** What a content security policy allows an inline script by. */
function sk_script_hash(string $script): string {
	return 'sha256-' . base64_encode(hash('sha256', $script, true));
}

/**
 * Send the headers of a page whose HTML follows. `$hash` identifies its content, or is null when
 * that depends on the request. `$slash` is for pages whose address ends with one.
 */
function sk_static_page(?string $hash, bool $slash = false): void {
	$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
	$isRead = $method === 'GET' || $method === 'HEAD';
	if (!$isRead) {
		require_once __DIR__ . '/compat.php';
		// Such a page has no actions. SvelteKit's `use:enhance` reads the reason as JSON.
		if ($method === 'POST' && ($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true') {
			header('Allow: GET');
			$error = sk_error_body('POST method not allowed. No form actions exist for this page', 405);
			sk_send_json(['type' => 'error', 'status' => 405, 'error' => $error], 405);
		}
		sk_method_not_allowed(['GET', 'HEAD', 'OPTIONS']);
	}
	if ($slash || sk_has_extra_slash()) {
		require_once __DIR__ . '/compat.php';
		$slash ? sk_add_slash() : sk_link_canonical();
	}
	header('Content-Type: text/html; charset=utf-8');
	if ($hash === null) return;
	header('ETag: "' . $hash . '"');
	// A server that compresses the page changes the tag, as in "hash-gzip".
	if (str_contains($_SERVER['HTTP_IF_NONE_MATCH'] ?? '', $hash)) {
		http_response_code(304);
		exit;
	}
}
