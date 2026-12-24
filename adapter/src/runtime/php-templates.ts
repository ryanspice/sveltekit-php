import { phpArrayString } from '../utils/paths.js';
import { getRouterJsSsrPhp } from './router/js-ssr';
import { getRouterPhpStaticPhp } from './router/php-static';
import { getRouterSharedPhp } from './router/shared';

/** Shared by generated action entrypoints and the PHP-to-JavaScript proxy. */
export function getPhpRequestSecurity() {
	return String.raw`
if (!function_exists('sk_is_ascii_digits')) {
function sk_is_ascii_digits(string $value): bool {
    // ctype is optional; numeric request limits must work without shared extensions.
    return $value !== '' && strspn($value, '0123456789') === strlen($value);
}
}
if (!function_exists('sk_normalize_origin')) {
function sk_normalize_origin($value): ?string {
    if (!is_string($value) || $value === '' || preg_match('/[\x00-\x20\x7f,\\\\]/', $value)) return null;
    $parts = parse_url($value);
    if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])) return null;
    $scheme = strtolower($parts['scheme']);
    $host = strtolower($parts['host']);
    if (!in_array($scheme, ['http', 'https'], true) || isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])) return null;
    if (($parts['path'] ?? '') !== '' && $parts['path'] !== '/') return null;
    if (!preg_match('/^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])$/', $host)) return null;
    $port = $parts['port'] ?? null;
    if ($port !== null && ($port < 1 || $port > 65535)) return null;
    $default = ($scheme === 'https' ? 443 : 80);
    return $scheme . '://' . $host . ($port !== null && $port !== $default ? ':' . $port : '');
}
}
if (!function_exists('sk_trust_proxy_headers')) {
function sk_trust_proxy_headers(): bool {
    if (getenv('SK_TRUSTED_PROXY_HEADERS') !== 'true') return false;
    $remote = $_SERVER['REMOTE_ADDR'] ?? '';
    if (str_starts_with($remote, '::ffff:')) $remote = substr($remote, 7);
    $trusted = explode(',', getenv('SK_TRUSTED_PROXY_IPS') ?: '127.0.0.1,::1');
    return in_array($remote, array_map('trim', $trusted), true);
}
}
if (!function_exists('sk_request_origin')) {
function sk_request_origin(): ?string {
    $configured = getenv('SK_ORIGIN');
    if ($configured !== false && $configured !== '') return sk_normalize_origin($configured);
    $scheme = (($_SERVER['HTTPS'] ?? '') === 'on' || ($_SERVER['HTTPS'] ?? '') === '1') ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? '';
    if (sk_trust_proxy_headers()) {
        $scheme = $_SERVER['HTTP_X_FORWARDED_PROTO'] ?? $scheme;
        $host = $_SERVER['HTTP_X_FORWARDED_HOST'] ?? $host;
    }
    return sk_normalize_origin($scheme . '://' . $host);
}
}
if (!function_exists('sk_request_origin_strict')) {
function sk_request_origin_strict(): ?string {
    $configured = getenv('SK_ORIGIN');
    if ($configured === false || $configured === '') return null;
    return sk_normalize_origin($configured);
}
}
if (!function_exists('sk_client_address')) {
function sk_client_address(): string {
    $remote = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
    if (!sk_trust_proxy_headers() || !isset($_SERVER['HTTP_X_FORWARDED_FOR'])) return $remote;
    $depth = getenv('SK_XFF_DEPTH') ?: '1';
    if (!sk_is_ascii_digits($depth) || (int)$depth < 1) return $remote;
    $chain = array_map('trim', explode(',', $_SERVER['HTTP_X_FORWARDED_FOR']));
    $index = count($chain) - (int)$depth;
    return $index >= 0 && filter_var($chain[$index], FILTER_VALIDATE_IP) !== false ? $chain[$index] : $remote;
}
}
if (!function_exists('sk_read_limited_body')) {
function sk_read_limited_body(): string {
    static $body = null;
    if ($body !== null) return $body;
    $limit = getenv('SK_BODY_SIZE_LIMIT');
    if ($limit === false || $limit === '') $limit = '10485760';
    if (!sk_is_ascii_digits($limit) || (int)$limit < 1 || (int)$limit >= PHP_INT_MAX) {
        http_response_code(500);
        exit('Invalid SK_BODY_SIZE_LIMIT');
    }
    $length = $_SERVER['CONTENT_LENGTH'] ?? null;
    if ($length !== null && (!sk_is_ascii_digits((string)$length) || (int)$length > (int)$limit)) {
        http_response_code(413);
        exit('Payload Too Large');
    }
    $raw = file_get_contents('php://input', false, null, 0, (int)$limit + 1);
    $body = is_string($raw) ? $raw : '';
    if (strlen($body) > (int)$limit) {
        http_response_code(413);
        exit('Payload Too Large');
    }
    return $body;
}
}
if (!function_exists('sk_check_action_origin')) {
function sk_check_action_origin(): void {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (in_array($method, ['GET', 'HEAD', 'OPTIONS'], true)) return;
    $expected = sk_request_origin_strict();
    if ($expected === null) {
        http_response_code(400);
        exit('Invalid request origin configuration');
    }
    $origin = $_SERVER['HTTP_ORIGIN'] ?? null;
    $allowMissing = $origin === null && getenv('SK_ALLOW_MISSING_ORIGIN') === '1';
    if (!$allowMissing && ($origin === null || sk_normalize_origin($origin) !== $expected)) {
        http_response_code(403);
        exit('Cross-site form submissions are forbidden');
    }
}
}
if (!function_exists('sk_validate_action_origin')) {
function sk_validate_action_origin(): void {
    sk_check_action_origin();
    // Safe methods keep their previous behavior: no body read, no body-limit enforcement.
    if (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD', 'OPTIONS'], true)) sk_read_limited_body();
}
}
`;
}

// Emit these modules once per php-static distribution. All includes are relative
// to the generated file. A request never chooses a PHP file or loads a site-wide table.
export function getBridgeRuntime(inline = true): Record<string, string> {
	return {
		'request.php': `<?php
declare(strict_types=1);
${getPhpRequestSecurity()}
function sk_init_page_runtime(): void {
// Runtime Hardening
if (!defined('SK_HARDENED')) {
	define('SK_HARDENED', 1);
	// 1. Output Buffering
	if (ob_get_level() === 0) ob_start();

	// 2. Error Output Policy
	ini_set('display_errors', '0');
	ini_set('log_errors', '1');
	ini_set('error_log', 'php://stderr');

	// 3. Capture warnings/notices
	set_error_handler(function($severity, $message, $file, $line) {
		if (!(error_reporting() & $severity)) {
			return false;
		}
		error_log("[php-warning] $message in $file:$line");
		return true;
	});
}
}
`,
		'data.php': getSharedDataPhp(),
		'action.php': getSharedActionPhp(),
		...(inline
			? { 'bootstrap.php': getSharedBootstrapPhp(), 'footer.php': getSharedFooterPhp() }
			: {})
	};
}

function requestGuard(relToRoot: string) {
	return `require_once __DIR__ . '/${relToRoot}_runtime/request.php';
sk_validate_action_origin();`;
}

export function getDataPhp(
	includes: string[],
	base: string = '',
	relToRoot: string = './',
	gaps: number[] = []
) {
	return `<?php
declare(strict_types=1);
${requestGuard(relToRoot)}
sk_init_page_runtime();
require_once __DIR__ . '/${relToRoot}_runtime/compat.php';
if (!defined('SK_REL_TO_ROOT')) {
	define('SK_REL_TO_ROOT', '${relToRoot}');
}

if (!defined('SK_BASE_PATH')) {
	define('SK_BASE_PATH', getenv('SK_BASE_PATH') ?: '${base}');
}
if (!defined('SK_ROUTE_REGEX')) {
	define('SK_ROUTE_REGEX', 'PLACEHOLDER_ROUTE_REGEX');
}
if (!defined('SK_ROUTE_PARAM_MAP')) {
	define('SK_ROUTE_PARAM_MAP', PLACEHOLDER_ROUTE_PARAM_MAP);
}

${includes.join('\n')}

if (!defined('SK_PAGE_APP_ID')) define('SK_PAGE_APP_ID', 'PLACEHOLDER_APP_ID');
if (isset($skPageDirectory) || basename($_SERVER['SCRIPT_FILENAME']) === '__data.php') {
	$skPageTemplate = 'PLACEHOLDER_TEMPLATE_B64';
	$skPageLoads = PLACEHOLDER_LOAD_FNS;
	$skPageRoute = PLACEHOLDER_ROUTE_ID;
	$skPageMode = PLACEHOLDER_INLINE_MODE;${gaps.length ? `\n	$skPageGaps = [${gaps.join(', ')}];` : ''}
}
require_once __DIR__ . '/${relToRoot}_runtime/data.php';
`;
}

function getSharedDataPhp() {
	return `<?php
declare(strict_types=1);
if (!defined('SK_PAGE_APP_ID')) { http_response_code(404); exit; }
if (!function_exists('sk_json_encode')) {
function sk_json_encode($value): string {
	$json = json_encode(
		$value,
		JSON_UNESCAPED_SLASHES
			| JSON_UNESCAPED_UNICODE
			| JSON_HEX_TAG
			| JSON_HEX_AMP
			| JSON_HEX_APOS
			| JSON_HEX_QUOT
	);
	return $json === false ? 'null' : $json;
}
}

if (!class_exists('SK_URLSearchParams')) {
final class SK_URLSearchParams {
	private array $pairs = [];

	public function __construct(string $queryString) {
		$qs = ltrim($queryString, '?');
		if ($qs === '') return;
		foreach (explode('&', $qs) as $part) {
			if ($part === '') continue;
			$kv = explode('=', $part, 2);
			$key = urldecode($kv[0]);
			$val = urldecode($kv[1] ?? '');
			if (!array_key_exists($key, $this->pairs)) $this->pairs[$key] = [];
			$this->pairs[$key][] = $val;
		}
	}

	public function get(string $key): ?string {
		$vals = $this->pairs[$key] ?? null;
		if (!$vals) return null;
		return $vals[0] ?? null;
	}

	public function has(string $key): bool {
		return array_key_exists($key, $this->pairs);
	}

	public function __get(string $key): ?string {
		return $this->get($key);
	}

	public function __isset(string $key): bool {
		return $this->has($key);
	}

	public function all(string $key): array {
		return $this->pairs[$key] ?? [];
	}

	public function toString(): string {
		$out = [];
		foreach ($this->pairs as $k => $vals) {
			foreach ($vals as $v) {
				$out[] = rawurlencode($k) . '=' . rawurlencode($v);
			}
		}
		return implode('&', $out);
	}
}
}

if (!class_exists('__SK_Deferred')) {
final class __SK_Deferred {
	public $fn;
	public function __construct($fn) {
		$this->fn = $fn;
	}
}
}
if (!class_exists('__SK_Deferred_Placeholder')) {
final class __SK_Deferred_Placeholder {
	public int $id;
	public function __construct(int $id) {
		$this->id = $id;
	}
}
}

if (!function_exists('sk_defer')) {
function sk_defer(callable $fn): __SK_Deferred { return new __SK_Deferred($fn); }
}


if (!function_exists('sk_assert_jsonable')) {
function sk_assert_jsonable($value, string $path = '', int $depth = 0): void {
	if ($depth > 256) {
		throw new RuntimeException("Possible cyclic or too-deep JSON value at $path");
	}
	if ($value instanceof __SK_Deferred || $value instanceof __SK_Deferred_Placeholder) return;
	if (is_null($value) || is_bool($value) || is_int($value) || is_string($value)) return;
	if (is_float($value)) {
		if (is_nan($value) || is_infinite($value)) {
			throw new RuntimeException("Non-JSON float at $path");
		}
		return;
	}
	if (is_array($value)) {
		foreach ($value as $k => $v) {
			$next = $path === '' ? (string)$k : ($path . '.' . (string)$k);
			sk_assert_jsonable($v, $next, $depth + 1);
		}
		return;
	}
	if (is_object($value)) {
		if ($value instanceof JsonSerializable) {
			sk_assert_jsonable($value->jsonSerialize(), $path, $depth + 1);
			return;
		}
		throw new RuntimeException("Non-JSON object at $path");
	}
	if (is_resource($value)) throw new RuntimeException("Non-JSON resource at $path");
	throw new RuntimeException("Non-JSON value at $path");
}
}

if (!function_exists('sk_recursive_resolve')) {
function sk_recursive_resolve($data, ?array &$deferreds = null) {
	if ($data instanceof __SK_Deferred) {
		if ($deferreds !== null) {
			$id = count($deferreds) + 1;
			$deferreds[$id] = $data;
			return new __SK_Deferred_Placeholder($id);
		}
		$fn = $data->fn;
		return sk_recursive_resolve($fn(), $deferreds);
	}
	if (is_array($data)) {
		foreach ($data as $k => $v) {
			$data[$k] = sk_recursive_resolve($v, $deferreds);
		}
	}
	return $data;
}
}

/**
 * Locates the "nodes" array within the template payload.
 * Supports:
 *   A) { "type":"data", "nodes":[ ... ] }
 *   B) devalue-like: [ { "type":1, "nodes":2 }, ..., <nodes at index 2>, ... ]
 */
if (!function_exists('sk_get_nodes_ref')) {
function sk_get_nodes_ref(array &$payload): array {
	// A) associative with nodes
	if (array_key_exists('nodes', $payload) && is_array($payload['nodes'])) {
		return ['kind' => 'assoc', 'key' => 'nodes'];
	}

	// B) packed array with header object at 0
	if (isset($payload[0]) && is_array($payload[0]) && array_key_exists('nodes', $payload[0]) && is_int($payload[0]['nodes'])) {
		$idx = $payload[0]['nodes'];
		if (isset($payload[$idx]) && is_array($payload[$idx])) {
			return ['kind' => 'index', 'idx' => $idx];
		}
	}

	// fallback: treat as already nodes
	return ['kind' => 'self'];
}
}

if (!function_exists('sk_serialize')) {
function sk_serialize($value): array {
	$flattened = [];
	$map = [];
	$object_stack = [];

	$add_primitive = function($val) use (&$flattened, &$map) {
		$key = is_string($val)
			? 's_'.$val
			: (is_int($val)
				? 'i_'.$val
				: (is_float($val) ? 'f_'.$val : json_encode($val)));
		if (array_key_exists($key, $map)) {
			return $map[$key];
		}

		$flattened[] = $val;
		$idx = count($flattened) - 1;
		$map[$key] = $idx;
		return $idx;
	};

	// Recursive closure to flatten the structure.
	// Composite identity is intentionally not deduped into shared references; this keeps output
	// devalue-compatible enough for SvelteKit hydration while avoiding incorrect identity claims.
	$fn = function($val, int $depth = 0) use (&$flattened, &$map, &$object_stack, &$fn, $add_primitive) {
		if ($depth > 256) {
			throw new RuntimeException('Cannot serialize cyclic or too-deep data structure');
		}

		// Primitives
		if (is_string($val) || is_int($val) || is_float($val) || is_bool($val) || is_null($val)) {
			return $add_primitive($val);
		}

		if ($val instanceof __SK_Deferred_Placeholder) {
			$id_idx = $add_primitive($val->id);
			$flattened[] = ["Promise", $id_idx];
			return count($flattened) - 1;
		}

		if (!is_array($val) && !is_object($val)) {
			throw new RuntimeException('Cannot serialize unsupported value type');
		}

		if (is_object($val)) {
			$oid = spl_object_id($val);
			if (isset($object_stack[$oid])) {
				throw new RuntimeException('Cannot serialize cyclic object graph');
			}
			$object_stack[$oid] = true;
		}

		// Arrays / Objects
		// Detect if it's a list (array) or object (associative)
		$is_list = is_array($val) && array_is_list($val);
		$flattened[] = $is_list ? [] : (object)[];
		$idx = count($flattened) - 1;
		$map['o_'.$idx] = $idx;

		foreach ($val as $k => $v) {
			$vIdx = $fn($v, $depth + 1);
			if (is_array($flattened[$idx])) {
				$flattened[$idx][] = $vIdx;
			} else {
				$flattened[$idx]->{$k} = $vIdx;
			}
		}
		if (is_object($val)) {
			unset($object_stack[spl_object_id($val)]);
		}
		return $idx;
	};

	try {
		$fn($value);
		return $flattened;
	} finally {
		// Break the recursive closure's reference to its own tables, even on failure.
		$fn = null;
	}
}
}

/**
 * Unflattens a Devalue-serialized array back into a PHP structure (array/object).
 * This is used to provide hydrated data to the client in a format SvelteKit's start() accepts (objects).
 */
if (!function_exists('sk_unflatten')) {
function sk_unflatten(array $data) {
	if (empty($data)) return null;
	$memo = [];
	$costs = [];
	$heights = [];
	$visiting = [];
	$limit = 100000;
	$resolve = function($idx, int $depth = 0) use ($data, &$resolve, &$memo, &$costs, &$heights, &$visiting, $limit) {
		if (!is_int($idx) || $idx < 0 || !array_key_exists($idx, $data)) {
			throw new RuntimeException('Unsupported devalue reference or non-JSON sentinel in PHP hydration');
		}
		if ($depth > 256) throw new RuntimeException('PHP hydration data exceeds maximum depth 256');
		if (isset($visiting[$idx])) throw new RuntimeException('Cyclic devalue data is unsupported in PHP hydration');
		if (array_key_exists($idx, $memo)) {
			if ($depth + $heights[$idx] > 256) throw new RuntimeException('PHP hydration data exceeds maximum depth 256');
			return $memo[$idx];
		}
		$val = $data[$idx];
		if (!is_array($val) && !is_object($val)) {
			if (is_resource($val) || (is_float($val) && !is_finite($val))) {
				throw new RuntimeException('Non-JSON value is unsupported in PHP hydration');
			}
			$costs[$idx] = 1;
			$heights[$idx] = 0;
			return $memo[$idx] = $val;
		}
		$visiting[$idx] = true;
		if (is_array($val) && isset($val[0]) && is_string($val[0])) {
			if ($val[0] !== 'Promise' || count($val) !== 2) {
				throw new RuntimeException('Unsupported devalue tag in PHP JSON hydration: ' . $val[0]);
			}
			$id = $resolve($val[1], $depth + 1);
			if (!is_int($id) || $id < 1) throw new RuntimeException('Invalid deferred promise ID in PHP hydration');
			unset($visiting[$idx]);
			$costs[$idx] = 2;
			$heights[$idx] = 1;
			return $memo[$idx] = '%%%SK_DEFER_' . $id . '%%%';
		}
		if (is_object($val) && !($val instanceof stdClass)) {
			throw new RuntimeException('Non-JSON object is unsupported in PHP hydration');
		}
		$is_list = is_array($val) && array_is_list($val);
		$res = $is_list ? [] : (object)[];
		$cost = 1;
		$height = 0;
		foreach ($val as $key => $ref) {
			$child = $resolve($ref, $depth + 1);
			// JSON repeats shared subtrees. Bound that expanded size, not just table size.
			if ($cost > $limit - $costs[$ref]) throw new RuntimeException('PHP hydration data exceeds expanded node limit 100000');
			$cost += $costs[$ref];
			$height = max($height, 1 + $heights[$ref]);
			if ($is_list) $res[] = $child;
			else $res->{$key} = $child;
		}
		unset($visiting[$idx]);
		$costs[$idx] = $cost;
		$heights[$idx] = $height;
		return $memo[$idx] = $res;
	};

	// Devalue root is always at index 0
	try {
		return $resolve(0);
	} finally {
		$resolve = null;
	}
}
}

if (!function_exists('sk_set_node_data')) {
function sk_set_node_data(&$node, $server_data): void {
	if (!is_array($node)) {
		$node = [];
	}

	$node['type'] = 'data';

	sk_assert_jsonable($server_data);

	// SvelteKit expects data to be the serialized array (devalue format).
	// We use sk_serialize to produce a devalue-compatible flattened array.
	// We force array_values to ensure it's encoded as a JSON list, not an object.
	$encoded = sk_serialize($server_data);
	$node['data'] = array_values($encoded);

	$node['uses'] = $node['uses'] ?? (object)[];
	// Force uses to be an object if it's an empty array
	if (is_array($node['uses']) && count($node['uses']) === 0) {
		$node['uses'] = (object)[];
	}
}
}

if (!function_exists('sk_set_payload_form')) {
function sk_set_payload_form(&$payload, $form): void {
	if (is_array($payload) && isset($payload[0]) && is_array($payload[0])) {
		$payload[0]['form'] = $form;
		return;
	}

	if (is_array($payload)) {
		$payload['form'] = $form;
	}
}
}

if (!function_exists('sk_apply_loads')) {
function sk_apply_loads(string $routeid, array $loadFns, array &$payload, string $inline_mode, ?array &$deferreds = null): array {
	if (!$loadFns && !sk_debug_enabled()) return $payload;
	$base = [];
	$server_results = [];
	$next_chunk_id = 1;
	$params = sk_extract_params($_SERVER['REQUEST_URI'] ?? '', SK_BASE_PATH, SK_ROUTE_REGEX, SK_ROUTE_PARAM_MAP);

	// Loop through load functions (from root layout to leaf page)
	foreach ($loadFns as $i => $fn) {
		if (!function_exists($fn)) {
			continue;
		}

		// Prepare URL object to match dev environment
		$qs = $_SERVER['QUERY_STRING'] ?? '';
		$searchParams = new SK_URLSearchParams($qs);
		sk_debug_log("DEBUG: sk_apply_loads - route: $routeid, fn: $fn, qs: $qs");

		// Execute the load function
		// Pass $base (merged parent data) as 'parentdata' if needed, though SvelteKit usually
		// passes a parent() function. For this simple adapter, we simulate parent merging
		// by accumulating data in $base.
		$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
		$locals = &sk_locals();

		try {
			$res = $fn([
				'params' => $params,
				'url' => (object)[
					'searchParams' => $searchParams,
					'pathname' => $_SERVER['REQUEST_URI'] ?? ''
				],
				'request' => (object)[
					'method' => $method,
					'headers' => (object)[
						'cookie' => $_SERVER['HTTP_COOKIE'] ?? ''
					]
				],
				'cookies' => new SK_Cookies($_COOKIE),
				'route' => (object)[
					'id' => $routeid
				],
				'parent' => function() use (&$base) {
					return $base;
				},
				'locals' => &$locals,
				'depends' => function(...$deps) {
					return null;
				},
				'fetch' => function($input, $init = []) {
					return sk_fetch($input, $init ?? []);
				},
				'routeid' => $routeid,
				'parentdata' => $base,
				'method' => $method,
				'query' => $_GET,
				'server' => $_SERVER
			]);
		} catch (SK_Redirect $e) {
			header('Location: ' . $e->location, true, $e->status);
			exit;
		} catch (SK_Error $e) {
			http_response_code($e->status);
			echo sk_json_encode(['error' => $e->body]);
			exit;
		}

		// Merge result into base for next level
		if (is_array($res)) {
			$res = sk_recursive_resolve($res, $deferreds);
			$base = array_merge($base, $res);
			$server_results[$i] = $res;
		} else {
			// Handle non-array results? (e.g. redirect/error usually throw)
			$res = sk_recursive_resolve($res, $deferreds);
			$server_results[$i] = $res;
		}
	}

    sk_debug_log("DEBUG: server_results=" . json_encode($server_results));

	// Update the payload with server results
	$ref = sk_get_nodes_ref($payload);

	// Helper to access nodes array by reference
	$nodes = [];
	if ($ref['kind'] === 'assoc') {
		$nodes = &$payload[$ref['key']];
	} else if ($ref['kind'] === 'index') {
		$nodes = &$payload[$ref['idx']];
	} else {
		$nodes = &$payload;
	}

	foreach ($server_results as $i => $data) {
		// Map load index to node index
		// $i is string (key from loadFns)
		$nodeIdx = $i;

		if (array_key_exists($nodeIdx, $nodes)) {
			sk_set_node_data($nodes[$nodeIdx], $data);
		}
	}

	// Inline Mode: return full payload (no streaming needed for now)
	return $payload;
}
}

// Kit metadata uses associative arrays. Only devalue tables retain JSON object identity.
if (!function_exists('sk_template_metadata')) {
function sk_template_metadata($value) {
	if (!is_object($value) && !is_array($value)) return $value;
	$fields = (array)$value;
	foreach ($fields as $key => $field) {
		if (is_object($field) || is_array($field)) $fields[$key] = sk_template_metadata($field);
	}
	return $fields;
}
}

if (!function_exists('sk_decode_template_payload')) {
function sk_decode_template_payload(string $templateJson): array {
	// Decode once. Leave the large, typed data arrays untouched while converting
	// just the envelope, node records and metadata to the shapes expected by PHP.
	$decoded = json_decode($templateJson);
	if (!is_array($decoded) && !is_object($decoded)) {
		// PHP only permits keys starting with NUL in associative mode.
		if (json_last_error() === JSON_ERROR_INVALID_PROPERTY_NAME) return json_decode($templateJson, true) ?? [];
		return [];
	}
	$payload = (array)$decoded;
	unset($decoded);
	if (isset($payload[0]) && is_object($payload[0])) $payload[0] = (array)$payload[0];
	$templateRef = sk_get_nodes_ref($payload);
	if ($templateRef['kind'] === 'self') {
		$templateNodes = &$payload;
	} else {
		$index = $templateRef['key'] ?? $templateRef['idx'];
		foreach ($payload as $key => $field) {
			if ($key !== $index && (is_object($field) || is_array($field))) $payload[$key] = sk_template_metadata($field);
		}
		unset($field);
		$templateNodes = &$payload[$index];
	}
	foreach ($templateNodes as &$node) {
		if (!is_object($node) && !is_array($node)) continue;
		$node = (array)$node;
		foreach ($node as $key => $field) {
			if ($key === 'data' && is_array($field)) continue;
			if (is_object($field) || is_array($field)) $node[$key] = sk_template_metadata($field);
		}
	}
	unset($node);
	return $payload;
}
}

if (!function_exists('sk_build_embed_data')) {
function sk_build_embed_data(string $routeid, array $loadFns, string $templateJson, string $inline_mode, bool $streaming = false, array $gaps = []): array {
	$payload = sk_decode_template_payload($templateJson);
	if (!$payload) return ['[]', []];

	$deferreds = $streaming ? [] : null;
	$finalPayload = sk_apply_loads($routeid, $loadFns, $payload, $inline_mode, $deferreds);
	unset($payload);
	if (array_key_exists('__SK_ACTION_RESULT', $GLOBALS)) {
		sk_set_payload_form($finalPayload, $GLOBALS['__SK_ACTION_RESULT']);
	}

	// Extract nodes to generate the hydration array
	$ref = sk_get_nodes_ref($finalPayload);
	$nodes = [];
	if ($ref['kind'] === 'assoc') {
		$nodes = &$finalPayload[$ref['key']];
	} elseif ($ref['kind'] === 'index') {
		$nodes = &$finalPayload[$ref['idx']];
	} else {
		$nodes = &$finalPayload;
	}
	// Kit lists positions without a layout in __data.json, but not in the page's own data.
	if ($gaps) $nodes = array_values(array_diff_key($nodes, array_flip($gaps)));
	// Inline hydration receives decoded values; only __data navigation receives wire tables.
	foreach ($nodes as &$node) {
		if (is_array($node) && ($node['type'] ?? '') === 'data' && is_array($node['data'] ?? null)) {
			$node['data'] = sk_unflatten($node['data']);
		} elseif (is_array($node) && ($node['type'] ?? '') === 'data' && is_int($node['data'] ?? null) && $node['data'] < 0) {
			throw new RuntimeException('Unsupported non-JSON devalue sentinel in PHP hydration');
		}
	}
	unset($node);

	$outputPayload = $finalPayload;

	// If inline_mode is 'nodes', we want the parallel array of data objects
	// SvelteKit hydration expects [ data_0, data_1, ... ] matching node_ids
	// The nodes use { type: 'data', data: { ...decoded values }, uses: ... } here.
	if ($inline_mode === 'nodes' || $inline_mode === 'unknown') {
		$outputPayload = $nodes;
	}

	$json = sk_json_encode($outputPayload);
	// Debug dumps are opt-in and go only to an operator-chosen file (SK_DEBUG_PAYLOAD_FILE, outside the document root).
	$debugPayloadFile = getenv('SK_DEBUG_PAYLOAD_FILE');
	if (sk_debug_enabled() && is_string($debugPayloadFile) && $debugPayloadFile !== '') {
		file_put_contents($debugPayloadFile, $json . "\n", FILE_APPEND);
	}

	// Replace deferred placeholders with JS calls
	if ($streaming && $deferreds) {
		// We need to be careful not to replace things inside strings that look like our marker,
		// but our marker is very specific.
		// The marker is "%%%SK_DEFER_ID%%%" (quoted in JSON).
		// We want to replace "%%%SK_DEFER_ID%%%" with the page app ID and .defer(ID).
		// Note the lack of quotes in the replacement.

		$json = preg_replace_callback('/"%%%SK_DEFER_(\\d+)%%%"/', function($matches) {
			$id = (int)$matches[1];
			// sk_recursive_resolve uses 1-based IDs to match SvelteKit chunk ids.
			return SK_PAGE_APP_ID . ".defer($id)";
		}, $json);
	}

	return [$json, $deferreds];
}
}

// Main execution if called directly (client navigation)
if (basename($_SERVER['SCRIPT_FILENAME']) === '__data.php') {
	header('Content-Type: application/json; charset=utf-8');

    // Intercept redirects to ensure they point to __data.json
    // This fixes the issue where SvelteKit client navigation receives HTML instead of JSON
    // when a load function redirects to a page URL.
    register_shutdown_function(function() {
        if (headers_sent()) return;

        $headers = headers_list();
        foreach ($headers as $h) {
            // Case-insensitive check for Location header
            if (stripos($h, 'Location:') === 0) {
                $location = trim(substr($h, 9));

                // If redirecting to a page (not already __data.json)
                if (strpos($location, '__data.json') === false) {
                    // Only rewrite local paths (starting with /)
                    // This covers most SvelteKit redirects.
                    if (strpos($location, '/') === 0) {
                         $parts = parse_url($location);
                         $path = $parts['path'] ?? '';

                         // Append /__data.json
                         // SvelteKit normalization usually strips trailing slash, but we are appending a file.
                         // /foo -> /foo/__data.json
                         // /foo/ -> /foo/__data.json
                         $newPath = rtrim($path, '/') . '/__data.json';
						 if (SK_BASE_PATH !== '' && strpos($newPath, SK_BASE_PATH . '/') !== 0 && $newPath !== SK_BASE_PATH) {
							 $newPath = SK_BASE_PATH . $newPath;
						 }

                         $newLocation = $newPath;
                         if (isset($parts['query'])) $newLocation .= '?' . $parts['query'];
                         if (isset($parts['fragment'])) $newLocation .= '#' . $parts['fragment'];

                         // Replace the Location header
                         header("Location: $newLocation", true);
                    }
                }
            }
        }
	});

	// Execute loads
	$templateJson = base64_decode($skPageTemplate);
	$payload = sk_decode_template_payload(is_string($templateJson) ? $templateJson : '');
	$loadFns = $skPageLoads;
	$routeId = $skPageRoute;
	$inlineMode = $skPageMode;

	// Blocking mode for client navigation
	sk_debug_log("DEBUG: __data.php processing request for $routeId");
	$finalPayload = sk_apply_loads($routeId, $loadFns, $payload, $inlineMode);
	$json = sk_json_encode($finalPayload);

	header('Content-Length: ' . strlen($json));

	if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') {
		echo $json;
	}
	sk_debug_log("DEBUG: __data.php response sent");
}
`;
}

// Preserve the legacy /__action response without loading the action dispatcher
// or running any page code on a safe method. Only used without PHP dependencies.
export function getMissingActionPhp(relToRoot = './') {
	return `<?php
$skMissingActionDirectory = __DIR__;
require __DIR__ . '/${relToRoot}_runtime/action.php';
`;
}

export function getActionPhp(
	includes: string[],
	routeId: string,
	pagePrefix: string | null,
	relToRoot: string = './'
) {
	return `<?php
declare(strict_types=1);
${requestGuard(relToRoot)}
require_once __DIR__ . '/${relToRoot}_runtime/compat.php';
${includes.join('\n')}
require_once __DIR__ . '/__data.php';
$skActionPrefix = ${phpArrayString(pagePrefix ?? '')};
$skActionRoute = ${phpArrayString(routeId)};
require __DIR__ . '/${relToRoot}_runtime/action.php';
`;
}

function getSharedActionPhp() {
	return `<?php
declare(strict_types=1);
if (isset($skMissingActionDirectory)) {
    if (in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET','HEAD','OPTIONS'], true)) {
        http_response_code(405);
        exit('Method Not Allowed');
    }
    // This import also validates Origin and enforces the request size limit.
    require_once $skMissingActionDirectory . '/__data.php';
    $skActionPrefix = '';
    $skActionRoute = '';
}
if (!isset($skActionPrefix, $skActionRoute)) { http_response_code(404); exit; }
// Helper for SvelteKit fail()
if (!function_exists('sk_fail')) {
function sk_fail(int $status, $data): array {
	return ['type' => 'failure', 'status' => $status, 'data' => $data];
}
}

if (!function_exists('sk_action_serialize')) {
function sk_action_serialize($value): string {
	if (!is_array($value) || !isset($value['type'])) {
		$value = ['type' => 'success', 'data' => $value];
	}
	if ($value['type'] === 'success' || $value['type'] === 'failure') {
		$value['status'] = (int)($value['status'] ?? ($value['type'] === 'failure' ? 400 : 200));
		$value['location'] = sk_action_location();
		http_response_code($value['status']);
		if (array_key_exists('data', $value)) {
			// Kit deserializes a JSON object whose data field alone is devalue encoded.
			$value['data'] = sk_json_encode(array_values(sk_serialize($value['data'])));
		}
	}
	if ($value['type'] === 'error') {
		$error = $value['error'] ?? [];
		if (is_object($error)) $error = get_object_vars($error);
		if (is_string($error)) $error = ['message' => $error];
		if (!is_array($error)) $error = [];
		$status = (int)($value['status'] ?? $error['status'] ?? 500);
		if ($status < 400 || $status > 599) $status = 500;
		$error['status'] = $status;
		if (!isset($error['message']) || !is_string($error['message'])) $error['message'] = 'Internal Server Error';
		$value['error'] = $error;
		$value['status'] = $status;
		$value['location'] = sk_action_location();
		http_response_code($status);
	}
	return sk_json_encode($value);
}
}

if (!function_exists('sk_action_location')) {
function sk_action_location(): string {
	$uri = explode('?', (string)($_SERVER['REQUEST_URI'] ?? '/'), 2);
	$pathname = preg_replace('~/__action(?:[.]php)?$~', '', $uri[0]) ?: '/';
	if (!str_starts_with($pathname, '/')) $pathname = '/' . $pathname;
	// Match Kit 3: leading double slashes must not become a protocol-relative URL.
	if (str_starts_with($pathname, '//')) $pathname = '/.' . $pathname;
	$query = [];
	$actionKey = null;
	foreach (explode('&', $uri[1] ?? '') as $part) {
		$key = urldecode(explode('=', $part, 2)[0]);
		if ($actionKey === null && str_starts_with($key, '/')) $actionKey = $key;
		// URLSearchParams.delete removes every occurrence of the selected decoded key.
		if ($key === $actionKey) continue;
		if ($part !== '') $query[] = $part;
	}
	return $pathname . ($query ? '?' . implode('&', $query) : '');
}
}

if (!function_exists('sk_action_content_type')) {
function sk_action_content_type(): string {
	$raw = $_SERVER['CONTENT_TYPE'] ?? $_SERVER['HTTP_CONTENT_TYPE'] ?? '';
	$parts = explode(';', (string)$raw, 2);
	return strtolower(trim($parts[0]));
}
}

if (!function_exists('sk_action_raw_body')) {
function sk_action_raw_body(): string {
	return sk_read_limited_body();
}
}

if (!function_exists('sk_action_parse_body')) {
function sk_action_parse_body() {
	$contentType = sk_action_content_type();

	if ($contentType === 'application/json' || str_ends_with($contentType, '+json')) {
		$decoded = json_decode(sk_action_raw_body(), true);
		return json_last_error() === JSON_ERROR_NONE ? $decoded : null;
	}

	if ($contentType === 'application/x-www-form-urlencoded' && empty($_POST)) {
		$parsed = [];
		parse_str(sk_action_raw_body(), $parsed);
		return $parsed;
	}

	if (!empty($_POST)) return $_POST;

	$raw = sk_action_raw_body();
	return $raw === '' ? [] : ['_body' => $raw];
}
}

if (!function_exists('sk_action_form_data')) {
function sk_action_form_data(): array {
	$parsed = sk_action_parse_body();
	$form = is_array($parsed) ? $parsed : ['_body' => $parsed];
	return array_merge($form, $_FILES);
}
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
	http_response_code(405);
	exit('Method Not Allowed');
}

// 1. Determine Action Name
// SvelteKit passes action name in query string usually ?/actionName
// Or default action if ?/
$actionName = 'default';
foreach($_GET as $key => $val) {
	if (str_starts_with($key, '/')) {
		$name = substr($key, 1);
		$actionName = $name === '' ? 'default' : $name;
		break;
	}
}

// 2. Call the action
$isEnhanced = (($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true');
$pagePrefix = $skActionPrefix;
$fnName = $pagePrefix . '_action_' . $actionName;

if (!function_exists($fnName)) {
	http_response_code(404);
	header('Content-Type: application/json; charset=utf-8');
	$error = ['type' => 'error', 'error' => ['message' => 'Action not found']];
	echo $isEnhanced ? sk_action_serialize($error + ['status' => 404]) : sk_json_encode($error);
	exit;
}

// 3. Execute
// PHP populates $_POST only for form-urlencoded and multipart bodies.
// Fall back to php://input so JSON/raw action posts do not silently become empty input.

try {
	$params = sk_extract_params($_SERVER['REQUEST_URI'] ?? '', SK_BASE_PATH, SK_ROUTE_REGEX, SK_ROUTE_PARAM_MAP);
	$method = $_SERVER['REQUEST_METHOD'] ?? 'POST';
	$locals = &sk_locals();
	$actionBody = sk_action_parse_body();
	$actionFormData = sk_action_form_data();

	$result = $fnName([
		'request' => (object)[
			'method' => $method,
			'formData' => function () {
				return sk_action_form_data();
			},
			'body' => $actionBody,
			'rawBody' => sk_action_raw_body(),
			'json' => function () {
				return json_decode(sk_action_raw_body(), true);
			},
			'text' => function () {
				return sk_action_raw_body();
			}
		],
		'url' => (object)[
			'searchParams' => new SK_URLSearchParams($_SERVER['QUERY_STRING'] ?? ''),
			'pathname' => parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH)
		],
		'params' => $params,
		'route' => (object)[
			'id' => $skActionRoute
		],
		'locals' => &$locals,
		'depends' => function(...$deps) {
			return null;
		},
		'fetch' => function($input, $init = []) {
			return sk_fetch($input, $init ?? []);
		},
		'cookies' => new SK_Cookies($_COOKIE),
		'post' => is_array($actionBody) ? $actionBody : ['_body' => $actionBody],
		'body' => $actionBody,
		'rawBody' => sk_action_raw_body(),
		'formData' => $actionFormData,
		'files' => $_FILES
    ]);

	// 4. Return result
	// SvelteKit actions return { type: 'success'|'failure'|'redirect'|'error', data: ... }
	// We assume the PHP code returns an array/object matching this.

	if ($isEnhanced) {
		header('Content-Type: application/json; charset=utf-8');
		echo sk_action_serialize($result);
		exit;
	}

	$accept = $_SERVER['HTTP_ACCEPT'] ?? '';
	$expectsJson = strpos($accept, 'application/json') !== false;

	if (isset($result['type']) && $result['type'] === 'redirect') {
		if ($expectsJson) {
			header('Content-Type: application/json; charset=utf-8');
			echo sk_json_encode($result);
			exit;
		}

		header('Location: '.$result['location']);
		http_response_code($result['status'] ?? 303);
		exit;
	}

	if ($expectsJson) {
		header('Content-Type: application/json; charset=utf-8');
		echo sk_json_encode($result);
		exit;
	}

	if (isset($result['type']) && $result['type'] === 'failure') {
		http_response_code($result['status'] ?? 400);
		$GLOBALS['__SK_ACTION_RESULT'] = $result['data'] ?? null;
		return;
	}

	if (isset($result['type']) && $result['type'] === 'error') {
		http_response_code($result['status'] ?? 500);
		$GLOBALS['__SK_ACTION_RESULT'] = $result['error'] ?? null;
		return;
	}

	if (isset($result['type']) && $result['type'] === 'success') {
		$GLOBALS['__SK_ACTION_RESULT'] = $result['data'] ?? null;
		return;
	}

	if (is_array($result)) {
		$GLOBALS['__SK_ACTION_RESULT'] = $result;
		return;
	}

	http_response_code(500);

} catch (SK_Redirect $e) {
	if (!$isEnhanced) {
		header('Location: ' . $e->location, true, $e->status);
		exit;
	}
	header('Content-Type: application/json; charset=utf-8');
	echo sk_json_encode(['type' => 'redirect', 'location' => $e->location, 'status' => $e->status]);
	exit;
} catch (SK_Error $e) {
	http_response_code($e->status);
	if ($isEnhanced) {
		header('Content-Type: application/json; charset=utf-8');
		echo sk_action_serialize(['type' => 'error', 'error' => $e->body, 'status' => $e->status]);
		exit;
	}
	$GLOBALS['__SK_ACTION_RESULT'] = $e->body;
	return;
} catch (Throwable $e) {
	http_response_code(500);
	error_log('[sveltekit-php] action error: ' . $e->getMessage());
	header('Content-Type: application/json; charset=utf-8');
	$error = ['type' => 'error', 'error' => ['message' => 'Internal Server Error'], 'status' => 500];
	echo $isEnhanced ? sk_action_serialize($error) : sk_json_encode($error);
	exit;
}
`;
}

export function getBootstrapPhp(
	requirePrefix = '',
	relToRoot = './',
	load = "require_once $skPageDirectory . '/__data.php';",
	inline: string | null = null,
	layoutFile?: string
) {
	const runtime = `$skPageDirectory = __DIR__ . '${requirePrefix}';
${load}
require __DIR__ . '/${relToRoot}_runtime/bootstrap.php';`;
	if (inline === null) return `<?php\n${runtime}\n?>`;
	// A PHP single-quoted string only interprets escaped apostrophes and backslashes.
	const literal = inline.replaceAll('\\','\\\\').replaceAll("'", "\\'");
	if (layoutFile && !/^layout-[0-9a-f]{24}\.php$/.test(layoutFile))
		throw new Error('Invalid shared layout filename');
	const prefix = layoutFile
		? `if (!defined('SK_PAGE_ENTRY')) define('SK_PAGE_ENTRY', true);
    $dataPayload = (require __DIR__ . '/${relToRoot}_runtime/${layoutFile}')[0] . `
		: '$dataPayload = ';
	return `<?php
if (in_array($_SERVER['REQUEST_METHOD'] ?? '', ['GET','HEAD'], true) &&
    getenv('SK_DEBUG') === false && getenv('ADAPTER_DEBUG') === false) {
    ${prefix}'${literal}';
} else {
${runtime}
}
?>`;
}

function getSharedBootstrapPhp() {
	return `<?php
if (!defined('SK_PAGE_APP_ID') || !isset($skPageDirectory, $skPageTemplate)) { http_response_code(404); exit; }
ini_set('output_buffering', '0');
ini_set('zlib.output_compression', '0');
ini_set('implicit_flush', '1');
while (ob_get_level()) ob_end_flush();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    require $skPageDirectory . '/__action.php';
} elseif (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET','HEAD'], true)) {
    http_response_code(405);
    header('Allow: GET, HEAD');
    exit('Method Not Allowed');
}
$routeId = $skPageRoute;
$loadFns = $skPageLoads;
$templateJson = base64_decode($skPageTemplate);
$inlineMode = $skPageMode;
// Build data with streaming support
list($data, $sk_deferreds) = sk_build_embed_data($routeId, $loadFns, $templateJson, $inlineMode, true, $skPageGaps ?? []);

$dataPayload = $data;
sk_debug_log("DEBUG: dataPayload=" . substr($dataPayload, 0, 500));

?>`;
}

export function getFooterPhp(relToRoot = './') {
	return `<?php if (!empty($sk_deferreds)) require __DIR__ . '/${relToRoot}_runtime/footer.php'; ?>`;
}

function getSharedFooterPhp() {
	return `<?php
if (!defined('SK_PAGE_APP_ID') || !isset($skPageDirectory)) { http_response_code(404); exit; }
// Footer to handle streaming
// Flush HTML
while (ob_get_level()) ob_end_flush();
flush();

sk_debug_log("DEBUG: Footer running. deferreds count: " . (isset($sk_deferreds) ? count($sk_deferreds) : '0'));

if (!empty($sk_deferreds)) {
	foreach($sk_deferreds as $id => $deferred) {
		$fn = $deferred -> fn;
		// Resolve
		// We use sk_recursive_resolve to resolve the deferred value (blocking for this chunk)
		$data = sk_recursive_resolve($fn());

		// Serialize
		// TODO: Support full Devalue serialization for deferreds (requires client-side unflattening)
		// For now, we use simple JSON encoding to avoid the need for unflattening on the client.
		$serialized = sk_json_encode($data);

		echo '<script>if(typeof '.SK_PAGE_APP_ID.' !== "undefined") { '.SK_PAGE_APP_ID.'.resolve('.$id. ', () => ['.$serialized.', null]); } else { globalThis.console.error("App ID undefined: '.SK_PAGE_APP_ID.'"); }</script>';
		flush();
	}
}
?>`;
}

export function getMinimalBootstrapPhp(requirePrefix: string = '', relToRoot = './') {
	return `<?php
if (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET','HEAD','OPTIONS'], true)) {
	${requestGuard(relToRoot)}
}
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST' && file_exists(__DIR__ . '${requirePrefix}/__action.php')) {
    require __DIR__ . '${requirePrefix}/__action.php';
} elseif (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET','HEAD'], true)) {
    http_response_code(405);
    header('Allow: GET, HEAD');
    exit('Method Not Allowed');
}
?>
`;
}

export function getApiPhp(
	includes: string[],
	prefix: string,
	base: string,
	routeRegex: string,
	routeParamMapPhp: string,
	compatRel: string = './_runtime/compat.php',
	relToRoot: string = compatRel.replace(/_runtime\/compat\.php$/, '')
) {
	return `<?php
/**
 * Generated by sveltekit-php
 * - Handles API endpoints (+server.php)
 */
declare(strict_types=1);

require_once __DIR__ . '/${compatRel}';

if (!defined('SK_REL_TO_ROOT')) {
	define('SK_REL_TO_ROOT', '${relToRoot}');
}

// Allow env override for base path
define('SK_BASE_PATH', getenv('SK_BASE_PATH') ?: '${base}');
const SK_ROUTE_REGEX = '${routeRegex}';
const SK_ROUTE_PARAM_MAP = ${routeParamMapPhp};

${includes.join('\n')}

const SK_API_PREFIX = ${phpArrayString(prefix)};
require __DIR__ . '/${relToRoot}_runtime/api.php';
`;
}

export function getSharedApiPhp() {
	return `<?php
declare(strict_types=1);
if (!defined('SK_API_PREFIX')) { http_response_code(404); exit; }
if (!function_exists('sk_json_encode')) {
function sk_json_encode($value): string {
	$json = json_encode(
		$value,
		JSON_UNESCAPED_SLASHES
			| JSON_UNESCAPED_UNICODE
			| JSON_HEX_TAG
			| JSON_HEX_AMP
			| JSON_HEX_APOS
			| JSON_HEX_QUOT
	);
	return $json === false ? 'null' : $json;
}
}

if (!class_exists('SK_URLSearchParams')) {
final class SK_URLSearchParams {
	private array $pairs = [];

	public function __construct(string $queryString) {
		$qs = ltrim($queryString, '?');
		if ($qs === '') return;
		foreach (explode('&', $qs) as $part) {
			if ($part === '') continue;
			$kv = explode('=', $part, 2);
			$key = urldecode($kv[0]);
			$val = urldecode($kv[1] ?? '');
			if (!array_key_exists($key, $this->pairs)) $this->pairs[$key] = [];
			$this->pairs[$key][] = $val;
		}
	}

	public function get(string $key): ?string {
		$vals = $this->pairs[$key] ?? null;
		if (!$vals) return null;
		return $vals[0] ?? null;
	}

	public function has(string $key): bool {
		return array_key_exists($key, $this->pairs);
	}

	public function __get(string $key): ?string {
		return $this->get($key);
	}

	public function __isset(string $key): bool {
		return $this->has($key);
	}

	public function all(string $key): array {
		return $this->pairs[$key] ?? [];
	}

	public function toString(): string {
		$out = [];
		foreach ($this->pairs as $k => $vals) {
			foreach ($vals as $v) {
				$out[] = rawurlencode($k) . '=' . rawurlencode($v);
			}
		}
		return implode('&', $out);
	}
}
}

if (!function_exists('sk_extract_params')) {
function sk_extract_params(string $request_uri, string $base, string $regex, array $map): array {
	$path = parse_url($request_uri, PHP_URL_PATH) ?? '';
	if ($base !== '' && str_starts_with($path, $base)) {
		$path = substr($path, strlen($base));
		if ($path === '') $path = '/';
	}
	// A page's data and action addresses carry the same parameters as the page.
	$path = preg_replace('~/(?:__data\\.json|__action)$~', '', $path);
	if ($path !== '/' && str_ends_with($path, '/')) $path = rtrim($path, '/');
	if ($path === '') $path = '/';

	$m = [];
	if (!preg_match($regex, $path, $m)) return [];

	$params = [];
	foreach ($map as $idx => $name) {
		$i = (int)$idx;
		if (!isset($m[$i])) continue;
		if ($m[$i] === '') continue;
		$params[(string)$name] = rawurldecode($m[$i]);
	}
	return $params;
}
}

${getPhpRequestSecurity()}
if (!function_exists('sk_request_body')) {
function sk_request_body(): string {
	// Bounded by SK_BODY_SIZE_LIMIT (413 before dispatch); the result is cached per request.
	return sk_read_limited_body();
}
}

if (!function_exists('sk_json_body')) {
function sk_json_body() {
	$raw = sk_request_body();
	return json_decode($raw, true);
}
}

// Build param object similar to RequestEvent
if (!function_exists('sk_api_param')) {
function sk_api_param(): array {
	$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
	$headers = [];
	if (function_exists('getallheaders')) {
		$headers = getallheaders();
	} else {
		foreach ($_SERVER as $name => $value) {
			if (substr($name, 0, 5) == 'HTTP_') {
				$headers[str_replace(' ', '-', ucwords(strtolower(str_replace('_', ' ', substr($name, 5)))))] = $value;
			}
		}
	}

	$url = (object)[
		'searchParams' => new SK_URLSearchParams($_SERVER['QUERY_STRING'] ?? ''),
		'pathname' => parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH)
	];
	$locals = &sk_locals();

	return [
		'request' => (object)[
			'method' => $method,
			'headers' => $headers,
			'body' => sk_json_body(), // Default to parsed JSON for convenience
			'rawBody' => sk_request_body()
		],
		'url' => $url,
		'cookies' => new SK_Cookies($_COOKIE),
		'params' => sk_extract_params($_SERVER['REQUEST_URI'] ?? '', SK_BASE_PATH, SK_ROUTE_REGEX, SK_ROUTE_PARAM_MAP),
		'route' => (object)[
			'id' => SK_API_PREFIX
		],
		'locals' => &$locals,
		'depends' => function(...$deps) {
			return null;
		},
		'fetch' => function($input, $init = []) {
			return sk_fetch($input, $init ?? []);
		}
	];
}
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$fn_name = SK_API_PREFIX.'_'.$method;

if (!function_exists($fn_name)) {
	// HEAD fallback to GET
	if ($method === 'HEAD' && function_exists(SK_API_PREFIX.'_GET')) {
		$fn_name = SK_API_PREFIX.'_GET';
	} else {
		http_response_code(405);
		exit;
	}
}

$param = sk_api_param();

try {
	$res = $fn_name($param);
} catch (SK_Redirect $e) {
	header('Location: ' . $e->location, true, $e->status);
	exit;
} catch (SK_Error $e) {
	http_response_code($e->status);
	header('Content-Type: application/json; charset=utf-8');
	echo sk_json_encode(['type' => 'error', 'error' => $e->body, 'status' => $e->status]);
	exit;
} catch (Throwable $e) {
	http_response_code(500);
	error_log('[sveltekit-php] endpoint error: ' . $e->getMessage());
	header('Content-Type: text/plain; charset=utf-8');
	echo 'Internal Server Error';
	exit;
}

// Normalize response
$status = $res['status'] ?? 200;
$headers = $res['headers'] ?? [];
$body = $res['body'] ?? null;

// Apply headers
http_response_code((int)$status);
foreach($headers as $k => $v) {
	if (is_array($v)) {
		foreach($v as $val) {
			header("$k: $val", false);
		}
	} else {
		header("$k: $v");
	}
}

if ($body !== null) {
	$content = '';
	if (is_array($body) || is_object($body)) {
		if (!isset($headers['Content-Type']) && !isset($headers['content-type'])) {
			header('Content-Type: application/json');
		}
		$content = sk_json_encode($body);
	} else {
		$content = (string)$body;
	}

	if (!isset($headers['Content-Length']) && !isset($headers['content-length'])) {
		header('Content-Length: '.strlen($content));
	}

	if ($method !== 'HEAD') {
		echo $content;
	}
}
`;
}

export function getRouterPhp(
	base: string,
	mode: 'php-static' | 'js-ssr',
	fallback?: string | boolean
) {
	let fallbackFile = 'index.php'; // default SPA fallback
	if (typeof fallback === 'string' && fallback) {
		fallbackFile = fallback;
	} else if (fallback === true) {
		fallbackFile = '200.html'; // Default Kit fallback
	}
	// If we converted .html to .php, we should look for .php version first or check both
	// In the template, we'll check for the file.

	const shared = getRouterSharedPhp(base);
	const routerBody =
		mode === 'php-static' ? getRouterPhpStaticPhp(fallback, fallbackFile) : getRouterJsSsrPhp();
	return `${shared}${routerBody}
?>`;
}
