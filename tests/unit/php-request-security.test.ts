import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { getPhpRequestSecurity } from '../../adapter/src/runtime/php-templates';

function runSecurityProbe(source: string, env: NodeJS.ProcessEnv = {}) {
	const result = spawnSync(
		'php',
		['-n', '-d', 'disable_functions=ctype_digit', '-r', getPhpRequestSecurity() + source],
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

	it.each(['', '-1', '+1', ' 1', '1\n', '1.0', '1e0', '١'])(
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

	it('defines each helper independently when one is pre-defined', () => {
		const result = spawnSync(
			'php',
			[
				'-n',
				'-r',
				'function sk_is_ascii_digits(string $value): bool { return true; }' +
					getPhpRequestSecurity() +
					`echo json_encode([
  'predefined' => sk_is_ascii_digits('abc'),
  'normalize' => function_exists('sk_normalize_origin'),
  'trusted' => function_exists('sk_trust_proxy_headers'),
  'request_origin' => function_exists('sk_request_origin'),
  'client_address' => function_exists('sk_client_address'),
  'read_body' => function_exists('sk_read_limited_body'),
  'validate' => function_exists('sk_validate_action_origin'),
]);`
			],
			{
				encoding: 'utf8',
				env: { ...process.env, SK_BODY_SIZE_LIMIT: '' }
			}
		);
		expect(result.error).toBeUndefined();
		expect(result.status, result.stderr || result.stdout).toBe(0);
		expect(JSON.parse(result.stdout)).toEqual({
			predefined: true,
			normalize: true,
			trusted: true,
			request_origin: true,
			client_address: true,
			read_body: true,
			validate: true
		});
	});

	it('leaves safe-method action requests unaffected by the body limit', () => {
		const safe = runSecurityProbe(
			`
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['CONTENT_LENGTH'] = '999999999';
sk_validate_action_origin();
echo 'passed';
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
sk_validate_action_origin();
echo 'passed';
`,
			{ SK_ORIGIN: 'https://app.example' }
		);
		expect(unsafe).toBe('Payload Too Large');
	});
});
