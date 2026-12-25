import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import {
	fnPrefixForServerFile,
	phpValue,
	posixify,
	toPhpIdentifier
} from '../../adapter/src/utils/paths.ts';
import { compilePhpRouteMatcher } from '../../adapter/src/utils/routing.ts';

describe('paths utils', () => {
	it('posixify normalizes separators', () => {
		const input = ['a', 'b', 'c'].join(path.sep);
		expect(posixify(input)).toBe('a/b/c');
	});

	it('toPhpIdentifier normalizes names safely', () => {
		expect(toPhpIdentifier('a-b.c')).toBe('a_b_c');
		expect(toPhpIdentifier('1abc')).toBe('_1abc');
	});

	it('fnPrefixForServerFile produces stable prefixes', () => {
		expect(fnPrefixForServerFile('(app)/blog/+page.server.php')).toBe('sk__app__blog_page_server');
		expect(fnPrefixForServerFile('api/ping/+server.php')).toBe('sk_api_ping_server');
	});

	it('matches a route in the form that browsers send its name in', () => {
		// macOS may store the accent as a character of its own.
		const { source } = compilePhpRouteMatcher('/cafe\u0301');
		expect(source).toBe('^/caf\u00e9/?$');
	});

	it('writes values that PHP reads back as they are', () => {
		const value = {
			text: "it's \\ $a {$b} \n é </script> ?>",
			"key's": [1, 2.5, -1, true, false, null],
			nested: { empty: [], list: [['a']] }
		};
		const source = `echo json_encode(${phpValue(value)}, JSON_UNESCAPED_UNICODE);`;
		const read = execFileSync('php', ['-n'], { input: `<?php ${source}`, encoding: 'utf8' });
		expect(JSON.parse(read)).toEqual(value);
	});
});
