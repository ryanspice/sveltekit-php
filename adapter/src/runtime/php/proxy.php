<?php
declare(strict_types=1);

/** Passes requests on to the app's Node server, and its answers back as they arrive. */

require_once __DIR__ . '/compat.php';

/** Headers that are about one connection and never passed on. */
const SK_CONNECTION_HEADERS = [
	'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
	'te', 'trailer', 'transfer-encoding', 'upgrade'
];

/** Bytes in a php.ini value such as `8M`. No limit is 0. */
function sk_proxy_ini_bytes(string $value): int {
	$value = trim($value);
	if ($value === '-1') return 0;
	if (!preg_match('/^([0-9]+)\s*([KMG]?)$/iD', $value, $parts)) sk_abort(500, 'Invalid request body');
	$factor = ['' => 1, 'K' => 1024, 'M' => 1048576, 'G' => 1073741824][strtoupper($parts[2])];
	return (int)$parts[1] > intdiv(PHP_INT_MAX, $factor) ? PHP_INT_MAX : (int)$parts[1] * $factor;
}

/** The request's body, in memory or a temporary file, which never grows past the limit. */
final class SK_ProxyBody {
	/** @var resource */
	public $stream;
	public int $size = 0;
	public string $type;
	private int $limit;
	private string $boundary = '';

	public function __construct(int $limit) {
		$this->limit = $limit;
		$this->type = (string)($_SERVER['CONTENT_TYPE'] ?? '');
		$length = (string)($_SERVER['CONTENT_LENGTH'] ?? '');
		if ($length !== '' && !sk_is_ascii_digits($length)) self::fail(400);
		$length = $length === '' ? null : (int)$length;
		if ($length !== null && $length > $limit) self::fail(413);

		$isMultipart = (bool)preg_match('~^multipart/form-data(?:\s*;|\s*$)~i', $this->type);
		$isParsed = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST'
			&& filter_var(ini_get('enable_post_data_reading'), FILTER_VALIDATE_BOOLEAN);
		if ($isMultipart) {
			// PHP can leave the raw input readable after it failed to parse it. Checking first keeps
			// such a request from passing PHP's own limits.
			if (!preg_match('~;\s*boundary=(?:"[^"\r\n]+"|[^\s;"\r\n]+)~i', $this->type)) self::fail(400);
			if ($isParsed) {
				$parseLimit = sk_proxy_ini_bytes((string)ini_get('post_max_size'));
				if ($parseLimit > 0 && $length !== null && $length > $parseLimit) self::fail(413);
				if (preg_match('~POST Content-Length|input variables exceeded|input variable nesting|multipart|file upload|upload.*error~i', SK_REQUEST_ERROR)) self::fail(400);
			}
		}

		$stream = fopen('php://temp/maxmemory:2097152', 'w+b');
		$input = @fopen('php://input', 'rb');
		if ($stream === false || $input === false) self::fail(500);
		$this->stream = $stream;
		$this->copy($input);
		if ($this->size === 0 && $isMultipart) {
			if (!$isParsed || $length === 0) self::fail(400);
			if ($length === null) sk_abort(411, 'Length Required');
			$this->rebuild();
		}
		rewind($this->stream);
	}

	private static function fail(int $status): never {
		sk_abort($status, $status === 413 ? 'Payload Too Large' : 'Invalid request body');
	}

	private function append(string $bytes): void {
		$length = strlen($bytes);
		if ($length > $this->limit - $this->size) self::fail(413);
		if ($length > 0 && fwrite($this->stream, $bytes) !== $length) self::fail(500);
		$this->size += $length;
	}

	/** @param resource $input */
	private function copy($input): void {
		while (!feof($input)) {
			$bytes = fread($input, 8192);
			if ($bytes === false) self::fail(400);
			$this->append($bytes);
		}
		fclose($input);
	}

	/**
	 * PHP reads the multipart body of a POST before any script runs, and only its fields and files
	 * remain. The same name without brackets, names as they were spelled, and the order of fields
	 * and files among each other cannot be recovered.
	 */
	private function rebuild(): void {
		$this->boundary = 'sk-proxy-' . bin2hex(random_bytes(16));
		foreach ($_POST as $name => $value) $this->addField((string)$name, $value);
		foreach ($_FILES as $name => $file) $this->addFile((string)$name, $file);
		$this->append('--' . $this->boundary . "--\r\n");
		$this->type = 'multipart/form-data; boundary=' . $this->boundary;
	}

	/** `$parameters` go into the part's Content-Disposition header. */
	private function startPart(array $parameters, string $type = ''): void {
		$head = '--' . $this->boundary . "\r\nContent-Disposition: form-data";
		foreach ($parameters as $name => $value) {
			$value = preg_replace_callback('/[\x00-\x1f\x7f"\\\\]/', static fn($match) => sprintf('%%%02X', ord($match[0])), $value);
			$head .= '; ' . $name . '="' . $value . '"';
		}
		$this->append($head . ($type === '' ? '' : "\r\nContent-Type: " . $type) . "\r\n\r\n");
	}

	private static function childName(string $name, array $list, $key): string {
		return $name . (array_is_list($list) && !is_array($list[$key]) ? '[]' : '[' . $key . ']');
	}

	private function addField(string $name, $value, int $depth = 0): void {
		if ($depth > 64) self::fail(400);
		if (is_array($value)) {
			foreach ($value as $key => $child) $this->addField(self::childName($name, $value, $key), $child, $depth + 1);
			return;
		}
		if (!is_string($value)) self::fail(400);
		$this->startPart(['name' => $name]);
		$this->append($value);
		$this->append("\r\n");
	}

	private function addFile(string $name, $file, int $depth = 0): void {
		if ($depth > 64 || !is_array($file) || !array_key_exists('error', $file)) self::fail(400);
		$error = $file['error'];
		if (is_array($error)) {
			foreach ($error as $key => $_) {
				$child = [];
				foreach (['name', 'type', 'tmp_name', 'error', 'size'] as $property) {
					if (!is_array($file[$property] ?? null) || !array_key_exists($key, $file[$property])) self::fail(400);
					$child[$property] = $file[$property][$key];
				}
				$this->addFile(self::childName($name, $error, $key), $child, $depth + 1);
			}
			return;
		}
		if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) self::fail(413);
		if ($error !== UPLOAD_ERR_OK && $error !== UPLOAD_ERR_NO_FILE) self::fail(400);
		if (!is_string($file['name'] ?? null) || !is_string($file['type'] ?? null)) self::fail(400);
		$type = $file['type'] ?: 'application/octet-stream';
		if (!preg_match('~^[a-zA-Z0-9!#$&^_.+-]+/[a-zA-Z0-9!#$&^_.+-]+$~D', $type)) self::fail(400);
		$this->startPart(['name' => $name, 'filename' => $file['name']], $type);
		if ($error === UPLOAD_ERR_OK) {
			$upload = $file['tmp_name'] ?? null;
			$input = is_string($upload) && is_uploaded_file($upload) ? @fopen($upload, 'rb') : false;
			if ($input === false) self::fail(400);
			$this->copy($input);
		}
		$this->append("\r\n");
	}
}

/** Where the Node server listens. It has to be on this machine unless ALLOW_NONLOCAL_SIDECAR is 1. */
function sk_sidecar_origin(): string {
	$url = getenv('PHP_SIDECAR_URL')
		?: 'http://' . (getenv('SIDECAR_HOST') ?: '127.0.0.1') . ':' . (getenv('SIDECAR_PORT') ?: '3000');
	$origin = sk_normalize_origin(rtrim($url, '/'));
	$isLocal = $origin !== null && in_array(parse_url($origin, PHP_URL_HOST), ['127.0.0.1', 'localhost', '[::1]'], true);
	if ($origin === null || (!$isLocal && getenv('ALLOW_NONLOCAL_SIDECAR') !== '1')) {
		error_log('[sveltekit-php] proxy: the sidecar address is invalid, or is not local and needs ALLOW_NONLOCAL_SIDECAR=1');
		sk_abort(500, 'Configuration Error: Invalid sidecar origin');
	}
	return $origin;
}

/** The headers of the visitor, with those about the connection and the proxy replaced by our own. */
function sk_proxy_request_headers(string $id, string $origin, ?SK_ProxyBody $body): array {
	$replaced = [...SK_CONNECTION_HEADERS, 'content-length', 'content-type', 'expect', 'forwarded', 'host', 'x-request-id'];
	$headers = ['X-Request-Id: ' . $id];
	foreach (sk_request_headers() as $name => $value) {
		$key = strtolower((string)$name);
		if (in_array($key, $replaced, true) || str_starts_with($key, 'x-forwarded-')) continue;
		// Apache adds this to the tag of a page that it compresses, and Node would not know the tag.
		if ($key === 'if-none-match') $value = str_replace('-gzip"', '"', $value);
		$headers[] = $name . ': ' . $value;
	}
	$type = $body === null ? (string)($_SERVER['CONTENT_TYPE'] ?? '') : $body->type;
	if ($type !== '') $headers[] = 'Content-Type: ' . $type;
	if ($body !== null) $headers[] = 'Content-Length: ' . $body->size;
	[$scheme, $host] = explode('://', $origin, 2);
	$headers[] = 'X-Forwarded-For: ' . sk_client_address();
	$headers[] = 'X-Forwarded-Proto: ' . $scheme;
	$headers[] = 'X-Forwarded-Host: ' . $host;
	if (SK_BASE_PATH !== '') $headers[] = 'X-Forwarded-Prefix: ' . SK_BASE_PATH;
	return $headers;
}

/** Pass on one line of the head of the answer. */
function sk_proxy_response_header(string $line): void {
	static $status = 0;
	if (preg_match('~^HTTP/\S+\s+(\d{3})~i', $line, $match)) {
		$status = (int)$match[1];
		// An answer such as `100 Continue` only announces the real one.
		if ($status >= 200) http_response_code($status);
		return;
	}
	[$name, $value] = explode(':', trim($line), 2) + [1 => null];
	if ($status < 200 || $value === null) return;
	// The server in front of PHP writes the date itself.
	if (in_array(strtolower(trim($name)), [...SK_CONNECTION_HEADERS, 'date'], true)) return;
	// A name can come more than once, as Set-Cookie does. PHP would turn a Location into a 302.
	header(trim($name) . ': ' . trim($value), false, $status);
}

/** Send the request with the curl extension. Returns the status for the visitor when that fails. */
function sk_proxy_with_curl(string $url, string $method, array $headers, ?SK_ProxyBody $body, int $timeout, callable $log): ?int {
	$curl = curl_init($url);
	curl_setopt_array($curl, [
		CURLOPT_CUSTOMREQUEST => $method,
		CURLOPT_NOBODY => $method === 'HEAD',
		CURLOPT_HTTPHEADER => [...$headers, 'Expect:'],
		CURLOPT_NOPROXY => '*',
		CURLOPT_CONNECTTIMEOUT_MS => (int)(getenv('PROXY_CONNECT_TIMEOUT_MS') ?: 500),
		// An answer may take as long as it needs, as long as something arrives.
		CURLOPT_LOW_SPEED_LIMIT => 1,
		CURLOPT_LOW_SPEED_TIME => max(1, (int)ceil($timeout / 1000)),
		CURLOPT_HEADERFUNCTION => static function ($curl, string $line): int {
			sk_proxy_response_header($line);
			return strlen($line);
		},
		CURLOPT_WRITEFUNCTION => static function ($curl, string $bytes): int {
			echo $bytes;
			flush();
			return strlen($bytes);
		}
	]);
	// Windows tries IPv6 first for this name, and Node listens on 127.0.0.1.
	if (parse_url($url, PHP_URL_HOST) === 'localhost') curl_setopt($curl, CURLOPT_IPRESOLVE, CURL_IPRESOLVE_V4);
	if ($body !== null) {
		curl_setopt_array($curl, [CURLOPT_UPLOAD => true, CURLOPT_INFILE => $body->stream, CURLOPT_INFILESIZE => $body->size]);
	}
	if (curl_exec($curl) !== false) return null;
	$log('curl error ' . curl_errno($curl) . ', ' . curl_error($curl));
	return curl_errno($curl) === CURLE_OPERATION_TIMEDOUT ? 504 : 502;
}

/** The same without the extension. The timeout is for each wait, here too. */
function sk_proxy_with_stream(string $url, string $method, array $headers, ?SK_ProxyBody $body, int $timeout, callable $log): ?int {
	$started = microtime(true);
	$stream = @fopen($url, 'rb', false, stream_context_create(['http' => [
		'method' => $method,
		'header' => $headers,
		'follow_location' => 0,
		'ignore_errors' => true,
		'timeout' => $timeout / 1000
	] + ($body === null ? [] : ['content' => (string)stream_get_contents($body->stream)])]));
	if ($stream === false) {
		$log(error_get_last()['message'] ?? 'the request failed');
		return microtime(true) - $started >= $timeout / 1000 ? 504 : 502;
	}
	$length = null;
	foreach (stream_get_meta_data($stream)['wrapper_data'] ?? [] as $line) {
		sk_proxy_response_header($line);
		if (preg_match('~^Content-Length:\s*(\d+)\s*$~iD', $line, $match)) $length = (int)$match[1];
	}
	if ($method === 'HEAD' || in_array(http_response_code(), [204, 304], true)) return null;
	$received = 0;
	while (!feof($stream)) {
		$bytes = fread($stream, 16384);
		if ($bytes === false || $bytes === '') {
			$timedOut = stream_get_meta_data($stream)['timed_out'];
			if (!$timedOut && $bytes !== false && feof($stream)) break;
			$log($timedOut ? 'the answer timed out' : 'could not read the answer');
			return $timedOut ? 504 : 502;
		}
		$received += strlen($bytes);
		echo $bytes;
		flush();
	}
	if ($length !== null && $received < $length) {
		$log('the answer stopped before its end');
		return 502;
	}
	return null;
}

/** Answer a request with the Node server's answer. `$base` is explained at `sk_mount`. */
function sk_proxy(?string $base): never {
	sk_mount($base);
	$limit = sk_size_limit('MAX_BODY_BYTES', 'SK_BODY_SIZE_LIMIT');
	$sidecar = sk_sidecar_origin();
	$origin = sk_request_origin();
	if ($origin === null) sk_abort(400, 'Invalid request origin configuration');
	sk_check_action_origin();

	$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
	$body = in_array($method, ['GET', 'HEAD'], true) ? null : new SK_ProxyBody($limit);
	[$path, $query] = sk_request_target();
	$url = $sidecar . $path . ($query === '' ? '' : '?' . $query);
	$id = (string)($_SERVER['HTTP_X_REQUEST_ID'] ?? '');
	if (!preg_match('/^[a-zA-Z0-9_-]{1,200}$/D', $id)) $id = bin2hex(random_bytes(8));
	$log = static function (string $message) use ($id, $method, $path): void {
		error_log('[sveltekit-php] proxy ' . $id . ': ' . $method . ' ' . $path . ': ' . $message);
	};
	$headers = sk_proxy_request_headers($id, $origin, $body);
	$timeout = (int)(getenv('PROXY_TIMEOUT_MS') ?: 10000);

	// Every part of the answer goes out when it arrives.
	ini_set('zlib.output_compression', '0');
	while (ob_get_level() > 0) ob_end_clean();
	$send = function_exists('curl_init') ? 'sk_proxy_with_curl' : 'sk_proxy_with_stream';
	$failed = $send($url, $method, $headers, $body, $timeout, $log);
	if ($failed !== null && !headers_sent()) {
		header_remove();
		sk_abort($failed, $failed === 504 ? 'Gateway Timeout' : 'Bad Gateway: no answer from the app server');
	}
	exit;
}
