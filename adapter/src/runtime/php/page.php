<?php
declare(strict_types=1);

/**
 * Pages that have PHP files: their loads, their actions, and the data SvelteKit asks for when a
 * visitor navigates. A generated `index.php` or `__data.php` describes its page and calls this.
 */

require_once __DIR__ . '/compat.php';
require_once __DIR__ . '/static.php';

// ---------------------------------------------------------------------------------------------
// Values on their way to the browser

/** A value that follows after the page. The browser sees a promise. */
final class SK_Deferred {
	public Closure $compute;

	public function __construct(callable $compute) {
		$this->compute = Closure::fromCallable($compute);
	}
}

function sk_defer(callable $compute): SK_Deferred {
	return new SK_Deferred($compute);
}

/** Writes PHP values in the two formats SvelteKit reads, and keeps the deferred ones for later. */
final class SK_Values {
	private const MAX_DEPTH = 256;
	/** @var array<int, Closure> What is still to be computed, by its ID. */
	public array $deferred = [];
	/** Whether scripts can follow the page. Otherwise `source` computes deferred values in place. */
	public bool $streams = true;
	private int $nextId;
	private array $list = [];
	private array $seen = [];

	public function __construct(int $firstId = 1) {
		$this->nextId = $firstId;
	}

	/** JSON of the flat list that devalue's `unflatten` reads. `__data.json` and actions use it. */
	public function wire($value): string {
		try {
			$this->add($value, 0);
			return sk_json_encode($this->list);
		} finally {
			// The stream retains this encoder for later chunks. They each have their own indices.
			$this->list = [];
			$this->seen = [];
		}
	}

	private function add($value, int $depth): int {
		if ($depth > self::MAX_DEPTH || !(is_scalar($value) || $value === null)) {
			$value = self::simplify($value, $depth);
		}
		if (is_string($value) || is_int($value)) {
			// Keep 1 and "1" separate without copying every string to add a type prefix.
			$type = (int)is_string($value);
			if (isset($this->seen[$type][$value])) return $this->seen[$type][$value];
			$this->seen[$type][$value] = count($this->list);
		}
		$at = count($this->list);
		$this->list[] = $value;
		if ($value instanceof DateTimeInterface) {
			$this->list[$at] = ['Date', self::isoDate($value)];
		} elseif ($value instanceof SK_Deferred) {
			$this->list[$at] = ['Promise', $this->add($this->defer($value), $depth)];
		} elseif (is_array($value) || is_object($value)) {
			$children = [];
			foreach ($value as $key => $child) $children[$key] = $this->add($child, $depth + 1);
			$this->list[$at] = is_array($value) && array_is_list($value) ? $children : (object)$children;
		}
		return $at;
	}

	/** JavaScript source, for the data inside the HTML. */
	public function source($value, int $depth = 0): string {
		if ($depth <= self::MAX_DEPTH && (is_scalar($value) || $value === null)) return sk_json_encode($value);
		$value = self::simplify($value, $depth);
		// Most loads return plain arrays. Encode the whole tree in one pass in PHP's JSON
		// encoder, after checking for values that need the JavaScript representation below.
		if ($depth === 0 && is_array($value) && self::plain($value, 0)) return sk_json_encode($value);
		if ($value instanceof DateTimeInterface) return 'new Date("' . self::isoDate($value) . '")';
		if ($value instanceof SK_Deferred) {
			if ($this->streams) return '__sk_php.job(' . $this->defer($value) . ').promise';
			return 'Promise.resolve(' . $this->source(($value->compute)(), $depth + 1) . ')';
		}
		if (!is_array($value) && !is_object($value)) return sk_json_encode($value);
		$parts = [];
		if (is_array($value) && array_is_list($value)) {
			foreach ($value as $child) $parts[] = $this->source($child, $depth + 1);
			return '[' . implode(',', $parts) . ']';
		}
		foreach ($value as $key => $child) {
			$parts[] = sk_json_encode((string)$key) . ':' . $this->source($child, $depth + 1);
		}
		return '{' . implode(',', $parts) . '}';
	}

	private static function plain(array $values, int $depth): bool {
		if (($depth === self::MAX_DEPTH && $values) || array_key_exists('__proto__', $values)) return false;
		foreach ($values as $value) {
			if (is_array($value)) {
				if (!self::plain($value, $depth + 1)) return false;
			} elseif (is_object($value) || is_resource($value)) return false;
		}
		return true;
	}

	/** Compute the deferred values, which may hold further ones. `$write` gets ID, success and value. */
	public function settle(callable $write): void {
		while (($id = array_key_first($this->deferred)) !== null) {
			$compute = $this->deferred[$id];
			unset($this->deferred[$id]);
			try {
				$text = $write($id, true, $compute());
			} catch (Throwable $error) {
				$text = $write($id, false, sk_public_error($error));
			}
			echo $text;
			flush();
		}
	}

	private function defer(SK_Deferred $value): int {
		$this->deferred[$this->nextId] = $value->compute;
		return $this->nextId++;
	}

	private static function simplify($value, int $depth) {
		if ($depth > self::MAX_DEPTH) throw new LogicException('Data for the browser is nested too deeply, or contains itself');
		while ($value instanceof JsonSerializable) $value = $value->jsonSerialize();
		if ($value instanceof BackedEnum) return $value->value;
		if (is_resource($value) || (is_object($value) && !$value instanceof stdClass
			&& !$value instanceof DateTimeInterface && !$value instanceof SK_Deferred)) {
			throw new LogicException('Cannot send a value of type ' . get_debug_type($value) . ' to the browser');
		}
		// In JavaScript this key would replace the object's prototype.
		if (is_array($value) ? array_key_exists('__proto__', $value) : is_object($value) && property_exists($value, '__proto__')) {
			throw new LogicException('Cannot send a value with the key __proto__ to the browser');
		}
		return $value;
	}

	private static function isoDate(DateTimeInterface $date): string {
		return DateTimeImmutable::createFromInterface($date)->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.v\Z');
	}
}

/** Let the browser have each part as soon as it is ready. Only before the first output. */
function sk_start_stream(): void {
	ini_set('zlib.output_compression', '0');
	header('X-Accel-Buffering: no');
}

function sk_flush(): void {
	while (ob_get_level() > 0) ob_end_flush();
	flush();
}

// ---------------------------------------------------------------------------------------------
// Loads

/** Every generated file of a page starts here, before it loads any of the page's own PHP files. */
function sk_page(array $page, bool $isData = false): array {
	sk_mount($page['base'], $page['depth']);
	if ($page['slash']) sk_add_slash();
	sk_check_action_origin();
	$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
	if (!in_array($method, ['GET', 'HEAD', 'OPTIONS'], true)) sk_read_limited_body();
	$page['enhanced'] = $method === 'POST' && ($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true';
	$page['scripted'] = $isData || $page['enhanced'] || ($method === 'POST' && sk_expects_json());
	if ($page['scripted']) sk_redirect_as_json();
	ob_start();
	return $page;
}

/** Answer for a page that is not shown because one of its files threw this. */
function sk_stop_page(array $page, Throwable $error): never {
	if ($error instanceof SK_Redirect) {
		header('Location: ' . $error->location, true, $error->status);
		exit;
	}
	$error = sk_public_error($error);
	if (!$page['scripted']) sk_error_page($page, $error);
	header('Cache-Control: private, no-store');
	sk_send_json(['type' => 'error', 'error' => $error] + $error, $error['status']);
}

/** The full address of a `depends()` name, which may be a URL, a path or `app:name`. */
function sk_dependency(string $name): string {
	if (preg_match('~^[a-z][a-z0-9+.-]*:~i', $name)) return $name;
	$url = sk_request_url();
	if (str_starts_with($name, '//')) return $url->protocol . $name;
	if (str_starts_with($name, '/')) return $url->origin . $name;
	return $url->origin . substr($url->pathname, 0, strrpos($url->pathname, '/') + 1) . $name;
}

/** Run one load. Returns its result and what has to change before the browser asks for it again. */
function sk_run_load(array $page, string $load, array $uses, array $parent): array {
	$event = sk_event($page);
	$event['parent'] = static fn(): array => $parent;
	$event['parentdata'] = $parent;
	$event['routeid'] = $page['id'];
	$event['depends'] = static function (string ...$names) use (&$uses): void {
		foreach ($names as $name) $uses['dependencies'][] = sk_dependency($name);
	};
	$data = $load($event);
	return [$data, $uses];
}

/**
 * Run a page's loads from the root layout down to the page. All of them run, even when the browser
 * only asks for some: a layout may guard the page, and a load can read what those above it returned.
 *
 * `$encode` writes the data. Returns the nodes by their position, and the error that ended the run
 * with the position it belongs to. A `0` in `$wanted` marks a node the browser already has.
 */
function sk_run_loads(array $page, callable $encode, string $wanted = ''): array {
	$nodes = [];
	$parent = [];
	foreach ($page['loads'] as [$position, $hasNode, $load, $uses]) {
		try {
			[$data, $uses] = sk_run_load($page, $load, $uses, $parent);
			if ($hasNode && ($wanted[$position] ?? '1') !== '0') {
				$nodes[$position] = '{"type":"data","data":' . $encode($data) . ',"uses":' . sk_json_encode((object)$uses) . '}';
			}
		} catch (SK_Redirect $redirect) {
			throw $redirect;
		} catch (Throwable $error) {
			return [$nodes, sk_public_error($error), $position];
		}
		if (is_array($data) || $data instanceof stdClass) $parent = array_merge($parent, (array)$data);
	}
	return [$nodes, null, 0];
}

/**
 * Scripts cannot follow a redirect to a page: they need to be told. At the end of the request, this
 * turns a Location header into JSON, also one that a route file sent before it called `exit`.
 */
function sk_redirect_as_json(): void {
	register_shutdown_function(static function (): void {
		if (headers_sent()) return;
		foreach (headers_list() as $header) {
			if (stripos($header, 'Location:') !== 0) continue;
			$redirect = ['type' => 'redirect', 'status' => http_response_code(), 'location' => trim(substr($header, 9))];
			if (ob_get_level() > 0) ob_clean();
			header_remove('Location');
			http_response_code(200);
			header('Content-Type: application/json');
			header('Cache-Control: private, no-store');
			// Other functions may still have something to do now, so this must not exit.
			echo sk_json_encode($redirect);
		}
	});
}

/**
 * Answer a request for `__data.json`. `$nodes` has the JSON of every node as SvelteKit rendered it
 * at build time, and `$chunks` the deferred values that belong to them.
 */
function sk_data_response(array $page, array $nodes, string $chunks = ''): never {
	if (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true)) sk_method_not_allowed(['GET', 'HEAD']);
	$wanted = $_GET['x-sveltekit-invalidated'] ?? '';
	if (!is_string($wanted)) $wanted = '';
	// SvelteKit numbers its own deferred values from 1.
	$values = new SK_Values(1000001);
	try {
		[$loaded, $error, $position] = sk_run_loads($page, [$values, 'wire'], $wanted);
	} catch (SK_Redirect $redirect) {
		sk_stop_page($page, $redirect);
	}
	$nodes = $loaded + $nodes;
	ksort($nodes);
	foreach ($nodes as $i => $node) {
		if (($wanted[$i] ?? '1') === '0' || ($error !== null && $i > $position)) $nodes[$i] = '{"type":"skip"}';
	}
	if ($error !== null) {
		$nodes[$position] = sk_json_encode(['type' => 'error', 'error' => $error, 'status' => $error['status']]);
	}

	ob_clean();
	http_response_code(200);
	header('Cache-Control: private, no-store');
	$streams = $chunks !== '' || $values->deferred;
	// Proxies hold JSON back until it is complete. SvelteKit has its own type for this reason.
	header('Content-Type: ' . ($streams ? 'text/sveltekit-data' : 'application/json'));
	if ($values->deferred) sk_start_stream();
	echo '{"type":"data","nodes":[' . implode(',', $nodes) . "]}\n", $chunks;
	if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'HEAD' && $values->deferred) {
		sk_flush();
		$values->settle(static fn(int $id, bool $ok, $value): string =>
			'{"type":"chunk","id":' . $id . ($ok ? ',"data":' : ',"error":') . $values->wire($value) . "}\n");
	}
	exit;
}

// ---------------------------------------------------------------------------------------------
// Documents

/** A page on its way out. The generated file prints these parts into the HTML SvelteKit rendered. */
final class SK_Document {
	/** The result of a form that was sent without JavaScript. */
	public string $form = 'null';
	/** `, status: 422` when such a form was rejected. */
	public string $status = '';
	/** The start of the page's script when deferred values are to follow. */
	public string $script = '';
	/** @var array<int, string> */
	public array $nodes = [];
	private SK_Values $values;

	public function __construct(SK_Values $values) {
		$this->values = $values;
	}

	public function node(int $position): string {
		return $this->nodes[$position] ?? 'null';
	}

	/** Send the deferred values. The page is already visible by then. */
	public function finish(): void {
		if (!$this->values->deferred || ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'HEAD') return;
		sk_flush();
		$this->values->settle(fn(int $id, bool $ok, $value): string =>
			'<script>__sk_php.job(' . $id . ')' . ($ok ? '.fulfil(' : '.reject(') . $this->values->source($value) . ')</script>');
	}
}

/** Give a page whose HTML follows a tag, and spare the browser one that it still has. */
function sk_tag_page(): void {
	ob_start(static function (string $html): string {
		$headers = strtolower(implode("\n", headers_list()));
		if (http_response_code() !== 200 || preg_match('/^(?:etag:|cache-control:.*no-store)/m', $headers)) return $html;
		$hash = hash('xxh128', $html);
		header('ETag: "' . $hash . '"');
		if (!str_contains($_SERVER['HTTP_IF_NONE_MATCH'] ?? '', $hash)) return $html;
		http_response_code(304);
		return '';
	});
}

/** Run a page's action, for a POST, and its loads. Only returns when the page is to be shown. */
function sk_document(array $page): SK_Document {
	$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
	if (!in_array($method, ['GET', 'HEAD', 'POST'], true)) {
		sk_method_not_allowed(['GET', 'HEAD', 'OPTIONS', ...($page['actions'] ? ['POST'] : [])]);
	}
	header('Content-Type: text/html; charset=utf-8');
	if (!$page['slash'] && sk_has_extra_slash()) sk_link_canonical();
	$values = new SK_Values();
	$values->streams = $page['streams'];
	$document = new SK_Document($values);
	if ($method === 'POST') {
		[$form, $status] = sk_answer_action($page);
		$document->form = $values->source($form);
		if ($status !== 200) $document->status = ', status: ' . $status;
	}
	try {
		[$document->nodes, $error] = sk_run_loads($page, [$values, 'source']);
	} catch (SK_Redirect $redirect) {
		sk_stop_page($page, $redirect);
	}
	if ($error !== null) sk_error_page($page, $error);
	// The page starts with its doctype, whatever its route files printed.
	if (ob_get_length() > 0) {
		sk_debug_log('Output of the route files was dropped: ' . substr((string)ob_get_contents(), 0, 200));
		ob_clean();
	}
	if ($values->deferred) {
		sk_start_stream();
		// A value can arrive before the page's script asks for it, so either side may come first.
		$document->script = 'globalThis.__sk_php={jobs:{},job(id){return this.jobs[id]??=(()=>{const job={};job.promise=new Promise((fulfil,reject)=>Object.assign(job,{fulfil,reject}));job.promise.catch(()=>{});return job})()}};';
	} elseif ($method !== 'POST') {
		sk_tag_page();
	}
	return $document;
}

/**
 * Show an error in place of a page. With a client, that is the app's own `+error.svelte`: the client
 * asks for the page's data and gets the same error. Without one it is the app's `error.html`.
 */
function sk_error_page(array $page, array $error): never {
	// A load may have set a public cache policy before a later guard failed.
	header('Cache-Control: private, no-store');
	header('Vary: Accept', false);
	if (sk_expects_json()) sk_send_json($error, $error['status']);
	ob_clean();
	if (!$page['client']) sk_error_document($error['status'], $error['message']);
	http_response_code($error['status']);
	header('Content-Type: text/html; charset=utf-8');
	require __DIR__ . '/shell.php';
	exit;
}

// ---------------------------------------------------------------------------------------------
// Actions

/** The form's address without the name of the action, which is where its result belongs. */
function sk_action_location(): string {
	[$path, $query] = explode('?', (string)($_SERVER['REQUEST_URI'] ?? '/'), 2) + [1 => ''];
	// Browsers read a backslash as a slash, and `//host` as another site.
	$path = strtr($path, '\\', '/');
	if (str_starts_with($path, '//')) $path = '/.' . $path;
	$name = null;
	$kept = [];
	foreach (explode('&', $query) as $pair) {
		$key = urldecode(explode('=', $pair, 2)[0]);
		if ($name === null && str_starts_with($key, '/')) $name = $key;
		if ($pair !== '' && $key !== $name) $kept[] = $pair;
	}
	return $path . ($kept ? '?' . implode('&', $kept) : '');
}

/** Run the action named in the address, as in `?/save`. Returns what it returned or threw. */
function sk_run_action(array $page) {
	$name = 'default';
	foreach (sk_request_url()->searchParams as $key => $value) {
		if (!str_starts_with($key, '/')) continue;
		if ($key !== '/') $name = substr($key, 1);
		break;
	}
	if (!$page['actions']) {
		header('Allow: GET');
		return ['type' => 'error', 'status' => 405, 'error' => 'POST method not allowed. No form actions exist for this page'];
	}
	$action = $page['actions'][$name] ?? null;
	if ($action === null) return ['type' => 'error', 'status' => 404, 'error' => 'Action not found'];

	$event = sk_event($page);
	$event['post'] = sk_form_fields();
	$event['files'] = $_FILES;
	foreach (['body', 'rawBody'] as $key) $event[$key] = $event['request']->$key;
	$event['formData'] = $event['request']->formData();
	try {
		return $action($event);
	} catch (SK_Redirect $redirect) {
		return ['type' => 'redirect', 'status' => $redirect->status, 'location' => $redirect->location];
	} catch (Throwable $error) {
		$error = sk_public_error($error);
		return ['type' => 'error', 'status' => $error['status'], 'error' => $error];
	}
}

/** Answer a form. Scripts get JSON. For a plain form this returns its result and status, for the page. */
function sk_answer_action(array $page): array {
	['enhanced' => $enhanced, 'scripted' => $json] = $page;
	$returned = sk_run_action($page);
	$result = $returned;
	if (!is_array($result) || !in_array($result['type'] ?? null, ['success', 'failure', 'redirect', 'error'], true)) {
		$result = ['type' => 'success', 'data' => $returned];
	}
	$type = $result['type'];
	$data = $result['data'] ?? null;
	$status = (int)($result['status'] ?? ['success' => 200, 'failure' => 400, 'redirect' => 303, 'error' => 500][$type]);

	if ($type === 'redirect') {
		header('Location: ' . ($result['location'] ?? '/'), true, $status);
		exit;
	}
	if ($type === 'error') {
		$error = sk_error_body($result['error'] ?? null, $status >= 400 && $status <= 599 ? $status : 500);
		header('Cache-Control: private, no-store');
		if (!$json) {
			// The app's own error page would ask for the page's data, and find nothing wrong with it.
			ob_clean();
			sk_error_document($error['status'], $error['message']);
		}
		$location = $enhanced ? ['location' => sk_action_location()] : [];
		sk_send_json(['type' => 'error', 'status' => $error['status'], 'error' => $error] + $location, $error['status']);
	}
	if ($json) header('Cache-Control: private, no-store');
	if ($enhanced) {
		// The client parses the data on its own, so that it can hold more than JSON does.
		sk_send_json([
			'type' => $type,
			'status' => $data === null && $type === 'success' ? 204 : $status,
			'data' => (new SK_Values())->wire($data),
			'location' => sk_action_location()
		], $status);
	}
	if ($json) sk_send_json($returned);
	http_response_code($status);
	return [$data, $status];
}
