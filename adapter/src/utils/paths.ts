import path from 'node:path';

export const posixify = (p: string) => p.split(path.sep).join(path.posix.sep);

export function toPhpIdentifier(s: string) {
	// conservative: only [A-Za-z0-9_], never start with a digit
	const t = s.replace(/[^A-Za-z0-9_]/g, '_');
	return /^\d/.test(t) ? `_${t}` : t;
}

/** What the functions of a route file start with in the build, such as `sk_blog_page_server`. */
export function fnPrefixForServerFile(serverRelPosix: string) {
	const base = serverRelPosix
		.replace(/^\//, '')
		.replace(/\.php$/i, '')
		.replace(/\//g, '_')
		.replace(/\+/g, '')
		.replace(/\./g, '_');
	return `sk_${toPhpIdentifier(base)}`;
}

/** A value as PHP source. */
export function phpValue(value: unknown): string {
	if (typeof value === 'string') return `'${value.replace(/[\\']/g, '\\$&')}'`;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	if (Array.isArray(value)) return `[${value.map(phpValue).join(', ')}]`;
	if (value && typeof value === 'object') {
		const entries = Object.entries(value).map(
			([key, item]) => `${phpValue(key)} => ${phpValue(item)}`
		);
		return `[${entries.join(', ')}]`;
	}
	return 'null';
}
