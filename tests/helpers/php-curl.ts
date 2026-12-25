import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const code =
	"echo json_encode([PHP_BINARY, ini_get('extension_dir'), function_exists('curl_init')]);";
const [php, extensionDir, hasCurl] = JSON.parse(
	execFileSync('php', ['-n', '-r', code], { encoding: 'utf8' })
) as [string, string, boolean];
/** The extension on Windows and on Linux, unless it is a part of PHP itself. */
const curlFile = [
	path.join(path.dirname(php), 'ext', 'php_curl.dll'),
	path.join(extensionDir, 'curl.so')
].find((file) => existsSync(file));

/** The ways in which PHP can send a request on this machine, and the arguments it needs for them. */
export const transports: Record<string, string[]> = {
	stream: ['-d', 'disable_functions=ctype_digit,curl_init'],
	...((hasCurl || curlFile) && { curl: hasCurl ? [] : ['-d', `extension=${curlFile}`] })
};
