<?php
declare(strict_types=1);

/**
 * The part of the runtime that every generated PHP file needs: the request, the event that
 * loads, actions and endpoints receive, and the helpers a `+*.php` route file may call.
 */

if (PHP_VERSION_ID < 80100) {
	http_response_code(500);
	header('Content-Type: text/plain; charset=utf-8');
	exit('This app requires PHP 8.1+.');
}

// What PHP itself had to say about the request, before a later message can replace it.
define('SK_REQUEST_ERROR', (string)(error_get_last()['message'] ?? ''));

// Visitors never see PHP errors. They go to the log the host has configured.
ini_set('display_errors', '0');
ini_set('log_errors', '1');

function sk_debug_enabled(): bool {
	$value = getenv('SK_DEBUG');
	if ($value === false) $value = getenv('ADAPTER_DEBUG');
	return $value !== false && in_array(strtolower($value), ['1', 'true', 'yes', 'on'], true);
}

function sk_debug_log(string $message): void {
	if (sk_debug_enabled()) error_log('[sveltekit-php] ' . $message);
}

/** JSON that is also safe inside a script element. */
function sk_json_encode($value): string {
	return json_encode(
		$value,
		JSON_UNESCAPED_SLASHES
			| JSON_UNESCAPED_UNICODE
			| JSON_HEX_TAG
			| JSON_HEX_AMP
			| JSON_HEX_APOS
			| JSON_HEX_QUOT
			| JSON_INVALID_UTF8_SUBSTITUTE
			| JSON_THROW_ON_ERROR
	);
}

/** End the request with a short plain-text answer. */
function sk_abort(int $status, string $message): never {
	http_response_code($status);
	header('Content-Type: text/plain; charset=utf-8');
	exit($message);
}

/** End the request with JSON. */
function sk_send_json($data, int $status = 200): never {
	$json = sk_json_encode($data);
	if (ob_get_level() > 0) ob_clean();
	http_response_code($status);
	header('Content-Type: application/json');
	exit($json);
}

/** Answer a method the address does not support, or an OPTIONS request that asks which it does. */
function sk_method_not_allowed(array $allowed): never {
	$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
	header('Allow: ' . implode(', ', $allowed));
	if ($method === 'OPTIONS' && in_array('OPTIONS', $allowed, true)) {
		http_response_code(204);
		exit;
	}
	sk_abort(405, $method . ' method not allowed');
}

/** The app's `error.html`, for when none of its pages can be shown. */
function sk_error_document(int $status, string $message): never {
	http_response_code($status);
	header('Content-Type: text/html; charset=utf-8');
	exit(strtr((string)file_get_contents(__DIR__ . '/error.html'), [
		'%sveltekit.status%' => (string)$status,
		'%sveltekit.error.message%' => htmlspecialchars($message, ENT_QUOTES)
	]));
}

/** Whether a client asked for JSON rather than for a page. */
function sk_expects_json(): bool {
	$accept = $_SERVER['HTTP_ACCEPT'] ?? '';
	return str_contains($accept, 'application/json') && !str_contains($accept, 'text/html');
}

// ---------------------------------------------------------------------------------------------
// Redirects and expected errors

final class SK_Redirect extends Exception {
	public int $status;
	public string $location;

	public function __construct(int $status, string $location) {
		if ($status < 300 || $status > 308) throw new InvalidArgumentException('Invalid redirect status: ' . $status);
		parent::__construct('Redirect');
		$this->status = $status;
		$this->location = $location;
	}
}

final class SK_Error extends Exception {
	public int $status;
	public $body;

	public function __construct(int $status, $body = 'Error') {
		if ($status < 400 || $status > 599) throw new InvalidArgumentException('Invalid error status: ' . $status);
		parent::__construct('Error');
		$this->status = $status;
		$this->body = $body;
	}
}

function sk_redirect(int $status, string $location): never {
	throw new SK_Redirect($status, $location);
}

function sk_error(int $status, $body = 'Error'): never {
	throw new SK_Error($status, $body);
}

/** The result of an action that rejects its input. */
function sk_fail(int $status, $data = null): array {
	return ['type' => 'failure', 'status' => $status, 'data' => $data];
}

/** An error as SvelteKit's client expects it: always with a message and the status. */
function sk_error_body($error, int $status): array {
	if (is_object($error)) $error = get_object_vars($error);
	if (is_string($error)) $error = ['message' => $error];
	if (!is_array($error)) $error = [];
	if (!is_string($error['message'] ?? null)) $error['message'] = $status >= 500 ? 'Internal Error' : 'Error';
	return ['status' => $status] + $error;
}

/** What a visitor may know about an exception: what sk_error() was given. The log has the rest. */
function sk_public_error(Throwable $error): array {
	if ($error instanceof SK_Error) return sk_error_body($error->body, $error->status);
	error_log(sprintf('[sveltekit-php] %s: %s in %s:%d', get_class($error), $error->getMessage(), $error->getFile(), $error->getLine()));
	return sk_error_body('Internal Error', 500);
}

// ---------------------------------------------------------------------------------------------
// Origin, proxies and request size

/**
 * What the config of SvelteKit says about origins. The build fills this in: `paths.origin` is the
 * site's own, and `csrf.trustedOrigins` lists other sites that may send forms.
 */
const SK_ORIGINS = ['own' => '', 'trusted' => []];

function sk_is_ascii_digits(string $value): bool {
	// ctype is optional, and limits must work without it.
	return $value !== '' && strspn($value, '0123456789') === strlen($value);
}

function sk_normalize_origin($value): ?string {
	if (!is_string($value) || $value === '' || preg_match('/[\x00-\x20\x7f,\\\\]/', $value)) return null;
	$parts = parse_url($value);
	if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])) return null;
	$scheme = strtolower($parts['scheme']);
	$host = strtolower($parts['host']);
	if (!in_array($scheme, ['http', 'https'], true)) return null;
	if (isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])) return null;
	if (($parts['path'] ?? '') !== '' && $parts['path'] !== '/') return null;
	if (!preg_match('/^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])$/', $host)) return null;
	$port = $parts['port'] ?? null;
	if ($port !== null && ($port < 1 || $port > 65535)) return null;
	$default = $scheme === 'https' ? 443 : 80;
	return $scheme . '://' . $host . ($port !== null && $port !== $default ? ':' . $port : '');
}

function sk_trust_proxy_headers(): bool {
	if (getenv('SK_TRUSTED_PROXY_HEADERS') !== 'true') return false;
	$remote = $_SERVER['REMOTE_ADDR'] ?? '';
	if (str_starts_with($remote, '::ffff:')) $remote = substr($remote, 7);
	$trusted = explode(',', getenv('SK_TRUSTED_PROXY_IPS') ?: '127.0.0.1,::1');
	return in_array($remote, array_map('trim', $trusted), true);
}

/** The origin set on the host or for the build. The Host header is the visitor's to choose. */
function sk_origin_setting(): string {
	return getenv('SK_ORIGIN') ?: SK_ORIGINS['own'];
}

function sk_configured_origin(): ?string {
	return sk_normalize_origin(sk_origin_setting());
}

/** The origin of this request: the one that is set, otherwise what the request itself says. */
function sk_request_origin(): ?string {
	if (sk_origin_setting() !== '') return sk_configured_origin();
	$scheme = in_array(strtolower($_SERVER['HTTPS'] ?? ''), ['on', '1'], true) ? 'https' : 'http';
	$host = $_SERVER['HTTP_HOST'] ?? '';
	if (sk_trust_proxy_headers()) {
		$scheme = $_SERVER['HTTP_X_FORWARDED_PROTO'] ?? $scheme;
		$host = $_SERVER['HTTP_X_FORWARDED_HOST'] ?? $host;
	}
	return sk_normalize_origin($scheme . '://' . $host);
}

function sk_client_address(): string {
	$remote = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
	if (!isset($_SERVER['HTTP_X_FORWARDED_FOR']) || !sk_trust_proxy_headers()) return $remote;
	$depth = getenv('SK_XFF_DEPTH') ?: '1';
	if (!sk_is_ascii_digits($depth) || (int)$depth < 1) return $remote;
	$chain = array_map('trim', explode(',', $_SERVER['HTTP_X_FORWARDED_FOR']));
	$address = $chain[count($chain) - (int)$depth] ?? '';
	return filter_var($address, FILTER_VALIDATE_IP) !== false ? $address : $remote;
}

/** A limit in bytes, from the first of these variables that is set. */
function sk_size_limit(string ...$names): int {
	foreach ($names as $name) {
		$limit = getenv($name);
		if ($limit === false || $limit === '') continue;
		if (!sk_is_ascii_digits($limit) || (int)$limit < 1 || (int)$limit === PHP_INT_MAX) sk_abort(500, 'Invalid ' . $name);
		return (int)$limit;
	}
	return 10485760;
}

/** PHP keeps a separate error code for each file in a nested form field. */
function sk_check_upload_size($error): void {
	if (is_array($error)) {
		foreach ($error as $item) sk_check_upload_size($item);
	} elseif ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) {
		sk_abort(413, 'Payload Too Large');
	}
}

/** The raw request body. One that exceeds SK_BODY_SIZE_LIMIT ends the request. */
function sk_read_limited_body(): string {
	static $body = null;
	if ($body !== null) return $body;
	$limit = sk_size_limit('SK_BODY_SIZE_LIMIT');
	// nginx passes on an empty length for a request that names none.
	$length = (string)($_SERVER['CONTENT_LENGTH'] ?? '');
	if ($length !== '' && (!sk_is_ascii_digits($length) || (int)$length > $limit)) {
		sk_abort(413, 'Payload Too Large');
	}
	// PHP has a limit of its own, and drops the whole body of a form that exceeds it.
	if (str_contains(SK_REQUEST_ERROR, 'POST Content-Length')) sk_abort(413, 'Payload Too Large');
	foreach ($_FILES ?? [] as $file) sk_check_upload_size($file['error'] ?? null);
	$raw = file_get_contents('php://input', false, null, 0, $limit + 1);
	if ($raw === false) sk_abort(400, 'Invalid request body');
	if (strlen($raw) > $limit) sk_abort(413, 'Payload Too Large');
	// PHP consumes multipart POSTs before the script runs. The parsed fields and
	// files alone cannot tell us how many bytes the original form contained.
	if ($length === '' && $raw === '' && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST'
		&& sk_content_type() === 'multipart/form-data'
		&& filter_var(ini_get('enable_post_data_reading'), FILTER_VALIDATE_BOOLEAN)) {
		sk_abort(411, 'Length Required');
	}
	$body = $raw;
	return $body;
}

/** Whether the app takes forms from this other site as well. `*` in the list stands for every site. */
function sk_is_trusted_origin(?string $sent): bool {
	return in_array('*', SK_ORIGINS['trusted'], true) || in_array($sent, SK_ORIGINS['trusted'], true);
}

/** Page actions and the sidecar only accept state-changing requests from the site's own origin. */
function sk_check_action_origin(): void {
	if (in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD', 'OPTIONS'], true)) return;
	$sent = $_SERVER['HTTP_ORIGIN'] ?? null;
	if (sk_is_trusted_origin($sent)) return;
	$expected = sk_configured_origin();
	if ($expected === null) sk_abort(400, 'Invalid request origin configuration');
	if ($sent === null && getenv('SK_ALLOW_MISSING_ORIGIN') === '1') return;
	if (sk_normalize_origin($sent) !== $expected) sk_abort(403, 'Cross-site form submissions are forbidden');
}

/**
 * Whether a page on another site sent this form. Endpoints also serve scripts and webhooks, which
 * send no Origin header, so unlike page actions they accept a request without one.
 */
function sk_is_foreign_form(): bool {
	$sent = $_SERVER['HTTP_ORIGIN'] ?? null;
	// Browsers ask first (CORS) before a page may use another method or type on a foreign site.
	$types = ['', 'application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain', 'text/ping'];
	if ($sent === null || ($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST' || !in_array(sk_content_type(), $types, true)) return false;
	if (sk_is_trusted_origin($sent)) return false;
	$origin = sk_normalize_origin($sent);
	$own = sk_request_origin();
	if ($origin === null || $own === null) return true;
	if (sk_configured_origin() !== null) return $origin !== $own;
	// Without SK_ORIGIN the scheme is a guess: a proxy in front of PHP may have ended HTTPS.
	$address = static fn(string $url): string => preg_replace('~^https?://|:(?:80|443)$~', '', $url);
	return $address($origin) !== $address($own);
}

// ---------------------------------------------------------------------------------------------
// Addresses and parameters

/**
 * The public path the app is mounted at, without a trailing slash: SK_BASE_PATH if it is set,
 * otherwise the one it was built for. With `baseMode: 'auto'` that is null, and the path follows
 * from where the running file is; `$depth` counts the folders between that file and the app's root.
 * The result is encoded like an address, and safe to print into a page.
 */
function sk_mount(?string $built, int $depth = 0): void {
	if (defined('SK_BASE_PATH')) return;
	$base = getenv('SK_BASE_PATH');
	if ($base === false || $base === '') $base = $built;
	if ($base === null) {
		$folders = explode('/', trim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/\\'));
		$base = str_replace('%', '%25', implode('/', array_slice($folders, 0, max(0, count($folders) - $depth))));
	}
	$base = trim($base, '/');
	if ($base === '.') $base = '';
	$base = preg_replace_callback('~[^\w/.\~%!$&()*+,;=:@-]~', static fn($match) => rawurlencode($match[0]), $base);
	define('SK_BASE_PATH', $base === '' ? '' : '/' . $base);
}

function sk_base_path(): string {
	sk_mount('');
	return SK_BASE_PATH;
}

/** The path, still encoded, and the query of the request. */
function sk_request_target(): array {
	[$path, $query] = explode('?', (string)($_SERVER['REQUEST_URI'] ?? '/'), 2) + [1 => ''];
	// A client may send the whole address.
	$path = preg_replace('~^https?://[^/]*~i', '', $path);
	// Browsers read a backslash as a slash, and an address that starts with two as another site.
	return ['/' . ltrim(strtr($path, '\\', '/'), '/'), $query];
}

/** Redirect to the address with a slash at its end, for pages with `trailingSlash = 'always'`. */
function sk_add_slash(): void {
	[$path, $query] = sk_request_target();
	if (str_ends_with($path, '/') || str_ends_with($path, '.php')) return;
	header('Location: ' . $path . '/' . ($query === '' ? '' : '?' . $query), true, 308);
	exit;
}

/** Tell search engines that the address without the slash at its end is the one that counts. */
function sk_link_canonical(): void {
	$path = preg_replace('~/+(?:index\.php)?$~', '', sk_request_target()[0]);
	// The address of the site itself always has one.
	if ($path === (defined('SK_BASE_PATH') ? SK_BASE_PATH : '')) $path .= '/';
	// Without a set origin the address starts with its path: caches could keep a host that a visitor made up.
	header('Link: <' . sk_configured_origin() . strtr($path, ['<' => '%3C', '>' => '%3E']) . '>; rel="canonical"', false);
}

/** Kit matches routes against `decodeURI(path)`: reserved characters stay encoded until a parameter is read. */
function sk_decode_pathname(string $path): string {
	return preg_replace_callback('/%[0-9A-Fa-f]{2}/', static function (array $match): string {
		$character = rawurldecode($match[0]);
		return str_contains(';/?:@&=+$,#%', $character) ? $match[0] : $character;
	}, $path);
}

/** The address of the page or endpoint: a data request carries a suffix and private parameters. */
function sk_request_url(): object {
	static $url = null;
	if ($url !== null) return $url;
	[$path, $query] = sk_request_target();
	$pairs = $query === '' ? [] : explode('&', $query);
	if (preg_match('~/__data\.(?:json|php)$~', $path, $suffix)) {
		$path = substr($path, 0, -strlen($suffix[0])) ?: '/';
		if (in_array('x-sveltekit-trailing-slash=1', $pairs, true) && !str_ends_with($path, '/')) $path .= '/';
		$pairs = array_filter($pairs, static fn($pair) => !str_starts_with(urldecode($pair), 'x-sveltekit-'));
	}
	$search = $pairs ? '?' . implode('&', $pairs) : '';
	$origin = sk_request_origin() ?? 'http://localhost';
	$parts = parse_url($origin);
	$port = isset($parts['port']) ? (string)$parts['port'] : '';
	return $url = (object)[
		'href' => $origin . $path . $search,
		'origin' => $origin,
		'protocol' => $parts['scheme'] . ':',
		'host' => $parts['host'] . ($port === '' ? '' : ':' . $port),
		'hostname' => $parts['host'],
		'port' => $port,
		'pathname' => $path,
		'search' => $search,
		'hash' => '',
		'searchParams' => new SK_URLSearchParams($search)
	];
}

/** Parameter values by name. `$names` lists them in the order of the pattern's groups. */
function sk_extract_params(string $path, string $base, string $regex, array $names): array {
	if ($base !== '' && ($path === $base || str_starts_with($path, $base . '/'))) $path = substr($path, strlen($base));
	$path = '/' . trim($path, '/');
	if (!$names || !preg_match($regex, sk_decode_pathname($path), $match)) return [];
	$params = [];
	foreach (array_values($names) as $i => $name) {
		$value = $match[$i + 1] ?? '';
		$rest = str_starts_with($name, '...');
		// An optional parameter that is missing has no entry; `[...rest]` is an empty string, as in Kit.
		if ($value === '' && !$rest) continue;
		$value = rawurldecode($value);
		if (!preg_match('//u', $value)) sk_abort(400, 'Malformed URI');
		$params[$rest ? substr($name, 3) : $name] = $value;
	}
	return $params;
}

final class SK_URLSearchParams implements IteratorAggregate {
	private array $values = [];

	public function __construct(string $query) {
		foreach (explode('&', ltrim($query, '?')) as $pair) {
			if ($pair === '') continue;
			[$name, $value] = explode('=', $pair, 2) + [1 => ''];
			$this->values[urldecode($name)][] = urldecode($value);
		}
	}

	public function get(string $name): ?string {
		return $this->values[$name][0] ?? null;
	}

	public function getAll(string $name): array {
		return $this->values[$name] ?? [];
	}

	public function all(string $name): array {
		return $this->getAll($name);
	}

	public function has(string $name): bool {
		return isset($this->values[$name]);
	}

	public function __get(string $name): ?string {
		return $this->get($name);
	}

	public function __isset(string $name): bool {
		return $this->has($name);
	}

	public function getIterator(): Traversable {
		foreach ($this->values as $name => $values) {
			foreach ($values as $value) yield (string)$name => $value;
		}
	}

	public function toString(): string {
		$pairs = [];
		foreach ($this as $name => $value) $pairs[] = rawurlencode($name) . '=' . rawurlencode($value);
		return implode('&', $pairs);
	}

	public function __toString(): string {
		return $this->toString();
	}
}

// ---------------------------------------------------------------------------------------------
// Cookies

/** Cookies with SvelteKit's defaults: HttpOnly, SameSite=Lax, Path=/ and, on HTTPS, Secure. */
final class SK_Cookies implements ArrayAccess, IteratorAggregate {
	private array $cookies;

	public function __construct(?array $cookies = null) {
		$this->cookies = $cookies ?? $_COOKIE;
	}

	public function get(string $name): ?string {
		$value = $this->cookies[$name] ?? null;
		return is_string($value) ? $value : null;
	}

	public function getAll(): array {
		return $this->cookies;
	}

	public function set(string $name, string $value, array $options = []): void {
		setcookie($name, $value, $this->options($options));
		$this->cookies[$name] = $value;
	}

	public function delete(string $name, array $options = []): void {
		setcookie($name, '', ['expires' => time() - 3600] + $this->options($options));
		unset($this->cookies[$name]);
	}

	public function offsetExists($offset): bool {
		return array_key_exists($offset, $this->cookies);
	}

	public function offsetGet($offset): ?string {
		return $this->get((string)$offset);
	}

	public function offsetSet($offset, $value): void {
		if (is_string($offset)) $this->set($offset, (string)$value);
	}

	public function offsetUnset($offset): void {
		if (is_string($offset)) $this->delete($offset);
	}

	public function getIterator(): Traversable {
		return new ArrayIterator($this->cookies);
	}

	private function options(array $options): array {
		$sameSite = $options['sameSite'] ?? 'lax';
		$set = [
			'path' => (string)($options['path'] ?? '/'),
			'secure' => (bool)($options['secure'] ?? str_starts_with(sk_request_origin() ?? '', 'https:')),
			'httponly' => (bool)($options['httpOnly'] ?? true)
		];
		// As in SvelteKit, `true` means strict and `false` leaves the attribute out.
		if ($sameSite !== false) $set['samesite'] = $sameSite === true ? 'Strict' : ucfirst((string)$sameSite);
		if (isset($options['domain'])) $set['domain'] = (string)$options['domain'];
		if (isset($options['maxAge'])) {
			$set['expires'] = time() + (int)$options['maxAge'];
		} elseif (isset($options['expires'])) {
			$expires = $options['expires'];
			if ($expires instanceof DateTimeInterface) $expires = $expires->getTimestamp();
			$set['expires'] = is_numeric($expires) ? (int)$expires : (int)strtotime((string)$expires);
		}
		return $set;
	}
}

// ---------------------------------------------------------------------------------------------
// The event

final class SK_Request {
	public string $method;
	public string $url;
	/** Endpoints get an array with the names as sent, loads and actions an object with lowercase names. */
	public $headers;

	public function __construct(string $url, $headers) {
		$this->method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
		$this->url = $url;
		$this->headers = $headers;
	}

	/** A header by its name, in any case. */
	public function header(string $name): ?string {
		foreach ($this->headers as $key => $value) {
			if (strcasecmp((string)$key, $name) === 0) return (string)$value;
		}
		return null;
	}

	public function text(): string {
		return sk_read_limited_body();
	}

	public function json() {
		return json_decode($this->text(), true);
	}

	/** Submitted fields and files. */
	public function formData(): array {
		return array_merge(sk_form_fields(), $_FILES);
	}

	/** The body is only read when it is used. `($request->json)()` works like `$request->json()`. */
	public function __get(string $name) {
		return match ($name) {
			'body' => sk_parse_body(),
			'rawBody' => $this->text(),
			'json', 'text', 'formData' => fn() => $this->$name(),
			default => null
		};
	}

	public function __isset(string $name): bool {
		return $this->__get($name) !== null;
	}
}

function sk_content_type(): string {
	return strtolower(trim(explode(';', (string)($_SERVER['CONTENT_TYPE'] ?? $_SERVER['HTTP_CONTENT_TYPE'] ?? ''), 2)[0]));
}

/** Form fields as PHP parses them, or decoded JSON. Null for anything else. */
function sk_parse_body() {
	if ($_POST) return $_POST;
	$raw = sk_read_limited_body();
	// PHP only parses forms by itself when the method is POST.
	if (sk_content_type() !== 'application/x-www-form-urlencoded') return json_decode($raw, true);
	parse_str($raw, $fields);
	return $fields;
}

/** What a form sent. A body that is not a set of fields is under `_body`. */
function sk_form_fields(): array {
	$body = sk_parse_body();
	if (is_array($body)) return $body;
	$raw = sk_read_limited_body();
	return $raw === '' ? [] : ['_body' => $body ?? $raw];
}

/** Request headers with their names as sent. */
function sk_request_headers(): array {
	if (function_exists('getallheaders')) return getallheaders();
	$headers = [];
	foreach ($_SERVER as $name => $value) {
		if (!is_string($name) || !str_starts_with($name, 'HTTP_')) continue;
		$headers[str_replace(' ', '-', ucwords(strtolower(str_replace('_', ' ', substr($name, 5)))))] = $value;
	}
	return $headers;
}

function &sk_locals(): array {
	if (!array_key_exists('__SK_LOCALS', $GLOBALS)) $GLOBALS['__SK_LOCALS'] = [];
	return $GLOBALS['__SK_LOCALS'];
}

function sk_set_headers(array $headers): void {
	foreach ($headers as $name => $value) {
		// These add to what was set before: other cookies, and that the answer depends on Accept.
		$replace = !in_array(strtolower((string)$name), ['set-cookie', 'vary'], true);
		foreach (is_array($value) ? $value : [$value] as $item) {
			header($name . ': ' . $item, $replace);
			$replace = false;
		}
	}
}

/**
 * What a load, an action and an endpoint receive. `$route` has the route's id, its pattern and
 * the names of its parameters. Cookies and locals are shared by everything that runs for a request.
 */
function sk_event(array $route): array {
	static $cookies = null, $headers = null;
	$cookies ??= new SK_Cookies();
	$headers ??= (object)(array_change_key_case(sk_request_headers()) + ['cookie' => '']);
	$url = sk_request_url();
	$locals = &sk_locals();
	return [
		'params' => sk_extract_params($url->pathname, sk_base_path(), $route['regex'], $route['params']),
		'url' => $url,
		'request' => new SK_Request($url->href, $headers),
		'cookies' => $cookies,
		'route' => (object)['id' => $route['id']],
		'locals' => &$locals,
		'fetch' => static fn($input, $init = []) => sk_fetch($input, $init ?? []),
		'setHeaders' => static fn(array $values) => sk_set_headers($values),
		'getClientAddress' => static fn(): string => sk_client_address(),
		'depends' => static fn(...$dependencies) => null,
		'isDataRequest' => str_ends_with(sk_request_target()[0], '/__data.json'),
		'method' => $_SERVER['REQUEST_METHOD'] ?? 'GET',
		'query' => array_filter($_GET, static fn($key) => !str_starts_with((string)$key, 'x-sveltekit-'), ARRAY_FILTER_USE_KEY),
		'server' => $_SERVER
	];
}

// ---------------------------------------------------------------------------------------------
// Requests to other servers

final class SK_FetchResponse {
	private int $status;
	private array $headers;
	private string $body;

	public function __construct(int $status, array $headers, string $body) {
		$this->status = $status;
		$this->headers = $headers;
		$this->body = $body;
	}

	public function ok(): bool {
		return $this->status >= 200 && $this->status < 300;
	}

	public function status(): int {
		return $this->status;
	}

	public function headers(): array {
		return $this->headers;
	}

	public function text(): string {
		return $this->body;
	}

	public function json() {
		return json_decode($this->body, true);
	}
}

/**
 * A request that got no answer has status 0. Its header names a fixed category only, so hosts and
 * transport messages cannot leak when an app passes headers on; the log has the detail.
 */
function sk_fetch_error_response(string $category, string $detail = ''): SK_FetchResponse {
	sk_debug_log('sk_fetch failed: ' . ($detail !== '' ? $detail : $category));
	return new SK_FetchResponse(0, ['x-sveltekit-php-fetch-error: ' . $category], '');
}

function sk_fetch_with_curl(string $url, string $method, array $headers, ?string $body, int $timeout): ?SK_FetchResponse {
	if (!function_exists('curl_init')) return null;
	$received = [];
	$curl = curl_init($url);
	curl_setopt_array($curl, [
		CURLOPT_RETURNTRANSFER => true,
		CURLOPT_CUSTOMREQUEST => $method,
		CURLOPT_NOBODY => $method === 'HEAD',
		CURLOPT_FOLLOWLOCATION => false,
		CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
		CURLOPT_TIMEOUT_MS => $timeout,
		CURLOPT_HTTPHEADER => $headers,
		CURLOPT_HEADERFUNCTION => static function ($curl, string $line) use (&$received): int {
			if (trim($line) !== '') $received[] = trim($line);
			return strlen($line);
		}
	] + ($body !== null ? [CURLOPT_POSTFIELDS => $body] : []));
	$text = curl_exec($curl);
	if ($text === false) return sk_fetch_error_response('transport-failed', curl_error($curl));
	return new SK_FetchResponse((int)curl_getinfo($curl, CURLINFO_RESPONSE_CODE), $received, (string)$text);
}

/** An HTTP request. `/path` stands for this site, which needs SK_ORIGIN: the Host header could name any server. */
function sk_fetch(string $input, array $init = []): SK_FetchResponse {
	if (str_starts_with($input, '/') && !str_starts_with($input, '//')) {
		$origin = sk_configured_origin();
		if ($origin === null) return sk_fetch_error_response('unsupported-url', 'a relative address needs SK_ORIGIN');
		$input = $origin . $input;
	}
	// PHP would also open files, archives and its own streams under these names.
	if (!preg_match('~^https?://~i', $input)) return sk_fetch_error_response('unsupported-url', 'only http and https can be fetched');

	$method = strtoupper((string)($init['method'] ?? 'GET'));
	$configured = getenv('SK_FETCH_TIMEOUT_MS');
	$timeout = is_numeric($configured) && (int)$configured > 0 ? (int)$configured : 10000;
	$headers = [];
	foreach ($init['headers'] ?? [] as $name => $value) $headers[] = is_int($name) ? (string)$value : $name . ': ' . $value;
	$body = $init['body'] ?? null;
	if ($body !== null && !is_string($body)) {
		$body = json_encode($body);
		if (!preg_grep('/^content-type\s*:/i', $headers)) $headers[] = 'Content-Type: application/json';
	}

	$response = sk_fetch_with_curl($input, $method, $headers, $body, $timeout);
	if ($response !== null) return $response;
	if (!filter_var(ini_get('allow_url_fopen'), FILTER_VALIDATE_BOOLEAN)) {
		return sk_fetch_error_response('transport-unavailable', 'allow_url_fopen is disabled and the curl extension is unavailable');
	}
	$stream = @fopen($input, 'rb', false, stream_context_create(['http' => [
		'method' => $method,
		'header' => implode("\r\n", $headers),
		'ignore_errors' => true,
		'follow_location' => 0,
		'timeout' => $timeout / 1000
	] + ($body !== null ? ['content' => $body] : [])]));
	if ($stream === false) {
		return sk_fetch_error_response('transport-unavailable', error_get_last()['message'] ?? 'the request failed');
	}
	$received = stream_get_meta_data($stream)['wrapper_data'] ?? [];
	$text = (string)stream_get_contents($stream);
	fclose($stream);
	preg_match('/\s(\d{3})(?:\s|$)/', $received[0] ?? '', $status);
	return new SK_FetchResponse((int)($status[1] ?? 0), $received, $text);
}
