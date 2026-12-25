import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';

const RUNTIME = "require 'adapter/src/runtime/php/page.php';";

function runSecurityProbe(source: string, env: NodeJS.ProcessEnv = {}) {
	const result = spawnSync(
		'php',
		['-n', '-d', 'disable_functions=ctype_digit', '-r', RUNTIME + source],
		{
			encoding: 'utf8',
			env: { ...process.env, SK_BODY_SIZE_LIMIT: '', ...env }
		}
	);
	expect(result.error).toBeUndefined();
	expect(result.status, result.stderr || result.stdout).toBe(0);
	return result.stdout;
}

describe('PHP request security without the optional ctype extension', () => {
	it('accepts the default body limit when ctype_digit is unavailable', () => {
		const result = runSecurityProbe(`
echo json_encode(['ctypeAvailable' => function_exists('ctype_digit'), 'body' => sk_read_limited_body()]);
`);
		expect(JSON.parse(result)).toEqual({ ctypeAvailable: false, body: '' });
	});

	it.each([
		['1', '203.0.113.2'],
		['2', '203.0.113.1'],
		['02', '203.0.113.1'],
		['3', '127.0.0.1'],
		['-1', '127.0.0.1'],
		['+1', '127.0.0.1'],
		[' 1', '127.0.0.1'],
		['1\n', '127.0.0.1'],
		['1.0', '127.0.0.1'],
		['1e0', '127.0.0.1'],
		['١', '127.0.0.1']
	])(
		'validates trusted forwarded depth %j before selecting a client address',
		(depth, expected) => {
			const result = runSecurityProbe(
				`
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
$_SERVER['HTTP_X_FORWARDED_FOR'] = '203.0.113.1, 203.0.113.2';
echo sk_client_address();
`,
				{
					SK_TRUSTED_PROXY_HEADERS: 'true',
					SK_TRUSTED_PROXY_IPS: '127.0.0.1',
					SK_XFF_DEPTH: depth
				}
			);
			expect(result).toBe(expected);
		}
	);

	it('only takes an address of a web server as an origin', () => {
		const origins = {
			'https://App.Example': 'https://app.example',
			'https://app.example/': 'https://app.example',
			'http://app.example:80': 'http://app.example',
			'https://app.example:80': 'https://app.example:80',
			'http://[::1]:3000': 'http://[::1]:3000',
			'': null,
			null: null,
			'app.example': null,
			'//app.example': null,
			'ftp://app.example': null,
			'javascript://app.example': null,
			'https://app.example/path': null,
			'https://app.example?x': null,
			'https://app.example#x': null,
			'https://user@app.example': null,
			'https://app.example:0': null,
			'https://app.example\n': null,
			'https://a.example, https://b.example': null,
			'https://a.example\\@b.example': null
		};
		const result = runSecurityProbe(
			"echo json_encode(array_map('sk_normalize_origin', json_decode(getenv('ORIGINS'))));",
			{ ORIGINS: JSON.stringify(Object.keys(origins)) }
		);
		expect(JSON.parse(result)).toEqual(Object.values(origins));
	});

	it.each([
		['true', '127.0.0.1', 'https://app.example', '203.0.113.1'],
		['true', '::ffff:127.0.0.1', 'https://app.example', '203.0.113.1'],
		['true', '198.51.100.7', 'http://direct.example', '198.51.100.7'],
		['', '127.0.0.1', 'http://direct.example', '127.0.0.1']
	])(
		'with SK_TRUSTED_PROXY_HEADERS "%s" believes what %s forwards, or not',
		(trust, address, origin, client) => {
			const result = runSecurityProbe(
				`
$_SERVER['REMOTE_ADDR'] = '${address}';
$_SERVER['HTTP_HOST'] = 'direct.example';
$_SERVER['HTTP_X_FORWARDED_HOST'] = 'app.example';
$_SERVER['HTTP_X_FORWARDED_PROTO'] = 'https';
$_SERVER['HTTP_X_FORWARDED_FOR'] = '203.0.113.1';
echo json_encode([sk_request_origin(), sk_client_address()]);
`,
				{
					SK_ORIGIN: '',
					SK_XFF_DEPTH: '',
					SK_TRUSTED_PROXY_IPS: '',
					SK_TRUSTED_PROXY_HEADERS: trust
				}
			);
			expect(JSON.parse(result)).toEqual([origin, client]);
		}
	);

	it('takes an empty content length, which nginx sends when there is none, as no length', () => {
		const result = runSecurityProbe(`
$_SERVER['CONTENT_LENGTH'] = '';
echo json_encode(sk_read_limited_body());
`);
		expect(result).toBe('""');
	});

	it.each(['-1', '+1', ' 1', '1\n', '1.0', '1e0', '١'])(
		'rejects malformed content length %j before reading a body',
		(length) => {
			const result = runSecurityProbe(
				`
register_shutdown_function(function () { echo ':' . http_response_code(); });
$_SERVER['CONTENT_LENGTH'] = getenv('FIXTURE_CONTENT_LENGTH');
sk_read_limited_body();
echo 'body read';
`,
				{ FIXTURE_CONTENT_LENGTH: length }
			);
			expect(result).toBe('Payload Too Large:413');
		}
	);

	it('leaves safe-method action requests unaffected by the body limit', () => {
		const safe = runSecurityProbe(
			`
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['CONTENT_LENGTH'] = '999999999';
sk_page(['base' => '', 'depth' => 0, 'slash' => false]);
exit('passed');
`,
			{ SK_ORIGIN: 'https://app.example' }
		);
		expect(safe).toBe('passed');
	});

	it('bounds endpoint request bodies by SK_BODY_SIZE_LIMIT before dispatch', () => {
		const oversized = runSecurityProbe(
			`
register_shutdown_function(function () { echo ':' . http_response_code(); });
$_SERVER['CONTENT_LENGTH'] = '999999999';
sk_read_limited_body();
echo 'body read';
`,
			{ SK_BODY_SIZE_LIMIT: '4' }
		);
		expect(oversized).toBe('Payload Too Large:413');
	});

	it('still enforces the body limit on state-changing methods', () => {
		const unsafe = runSecurityProbe(
			`
$_SERVER['REQUEST_METHOD'] = 'POST';
$_SERVER['HTTP_ORIGIN'] = 'https://app.example';
$_SERVER['CONTENT_LENGTH'] = '999999999';
sk_page(['base' => '', 'depth' => 0, 'slash' => false]);
exit('passed');
`,
			{ SK_ORIGIN: 'https://app.example' }
		);
		expect(unsafe).toBe('Payload Too Large');
	});
});
