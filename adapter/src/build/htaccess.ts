/** What `precompress` makes smaller copies of, with the type a server has to give for them. */
const COMPRESSED = {
	css: 'text/css; charset=utf-8',
	html: 'text/html; charset=utf-8',
	js: 'text/javascript; charset=utf-8',
	json: 'application/json',
	md: 'text/markdown; charset=utf-8',
	mdx: 'text/markdown; charset=utf-8',
	mjs: 'text/javascript; charset=utf-8',
	svg: 'image/svg+xml',
	txt: 'text/plain; charset=utf-8',
	wasm: 'application/wasm',
	xml: 'text/xml'
};
const ANY_COMPRESSED = `\\.(?:${Object.keys(COMPRESSED).join('|')})`;

const compressedCopies = `
	# Smaller copies of files, for browsers that can read them.
	RewriteCond %{HTTP:Accept-Encoding} \\bbr\\b
	RewriteCond %{REQUEST_FILENAME}.br -f
	RewriteRule ^[\\w./~-]+${ANY_COMPRESSED}$ %{ENV:SK_BASE}/$0.br [L]
	RewriteCond %{HTTP:Accept-Encoding} \\bgzip\\b
	RewriteCond %{REQUEST_FILENAME}.gz -f
	RewriteRule ^[\\w./~-]+${ANY_COMPRESSED}$ %{ENV:SK_BASE}/$0.gz [L]
`;

const compressedHeaders = `
<IfModule mod_mime.c>
	<FilesMatch "${ANY_COMPRESSED}\\.br$">
		AddEncoding br .br
	</FilesMatch>
	<FilesMatch "${ANY_COMPRESSED}\\.gz$">
		AddEncoding gzip .gz
	</FilesMatch>
</IfModule>
<IfModule mod_headers.c>
	<FilesMatch "${ANY_COMPRESSED}(?:\\.(?:br|gz))?$">
		Header merge Vary Accept-Encoding
	</FilesMatch>
</IfModule>
${Object.entries(COMPRESSED)
	.map(
		([extension, type]) => `<FilesMatch "\\.${extension}\\.(?:br|gz)$">
	ForceType "${type}"
</FilesMatch>
`
	)
	.join('')}`;

const data = `
	# The data of pages with PHP files. The router finds it for addresses with parameters.
	RewriteCond %{REQUEST_FILENAME} ^(.+/)__data\\.json$
	RewriteCond %1__data.php -f
	RewriteRule ^((?:[\\w./~-]+/)?)__data\\.json$ %{ENV:SK_BASE}/$1__data.php [L]
`;

/**
 * Rules for Apache, and for servers that read its files. They are the same in every folder: what
 * answers there is found by where this file is, not by a base path.
 */
export function getHtaccess({
	appDir,
	hasData,
	precompress,
	own = ''
}: {
	appDir: string;
	/** Whether PHP answers for the data of a page. */
	hasData: boolean;
	precompress: boolean;
	/** The app's own rules. They come first, because the rules here end with one for every address. */
	own?: string;
}): string {
	return `# Written by sveltekit-php, together with the site. The next build replaces it.
${own && `\n# From .htaccess in the app's folder for static files:\n${own.trim()}\n\n# From sveltekit-php:\n`}Options -MultiViews -Indexes
DirectoryIndex index.php index.html
AddDefaultCharset utf-8

<IfModule mod_rewrite.c>
	RewriteEngine On

	# Pages are in folders, and their addresses have no slash at the end. Apache would add it.
	DirectorySlash Off
	RewriteOptions AllowNoSlash

	# Only the address of the site itself always has one.
	RewriteCond %{REQUEST_FILENAME}::$0 ^(.+)::\\1$
	RewriteRule .* %{REQUEST_URI}/ [R=301,L]

	# The address of the folder with this file. It is empty at the root of a domain.
	RewriteCond %{REQUEST_URI}::$0 ^(/.+)/(.*)::\\2$
	RewriteRule .* - [E=SK_BASE:%1]

	# Files that only the server may read.
	RewriteRule ^_runtime/build-stamp\\.json$ - [L]
	RewriteRule ^(?:server|adapter|_runtime)[.\\x20]*(?:/|$) - [F,NC]
	RewriteCond %{THE_REQUEST} \\s[^\\s?]*/router\\.php(?:[/?\\s]|$) [NC]
	RewriteRule ^router\\.php[.\\x20]*(?:/|$) - [F,NC]
	RewriteRule (?:^|/)(?:_protected[.\\x20]*(?:/|$)|_page\\.php|[^/]*\\.server(?:[.\\x20]|/|$)) - [F,NC]
	RewriteRule ^\\.(?!well-known(?:/|$))|/\\. - [F]
	# Direct requests to the router itself are refused; internal rewrites still run it.
	RewriteCond %{ENV:REDIRECT_STATUS} ^$
	RewriteRule ^router\\.php[.\\x20]*(?:/|$) - [F,NC]

	# PHP does not get this header from every server.
	RewriteCond %{HTTP:Authorization} .
	RewriteRule .* - [E=HTTP_AUTHORIZATION:%{HTTP:Authorization}]
${hasData ? data : ''}${precompress ? compressedCopies : ''}
	# Files answer for themselves.
	RewriteCond %{REQUEST_FILENAME} -f
	RewriteRule .* - [L]

	# Pages and endpoints.
	RewriteCond %{REQUEST_FILENAME}/index.php -f
	RewriteRule ^([\\w./~-]*?)/?$ %{ENV:SK_BASE}/$1/index.php [L]

	# Other pages: /folder/ for its index.html, and /name for name.php or name.html.
	RewriteCond %{REQUEST_FILENAME}/index.html -f
	RewriteRule ^([\\w./~-]+)/$ %{ENV:SK_BASE}/$1/index.html [L]
	RewriteCond %{PATH_INFO} ^$
	RewriteCond %{REQUEST_FILENAME}.php -f
	RewriteRule ^(?!(?:.*/)?(?:index|__data)$)[\\w./~-]*[\\w~-]$ %{ENV:SK_BASE}/$0.php [L]
	RewriteCond %{PATH_INFO} ^$
	RewriteCond %{REQUEST_FILENAME}.html -f
	RewriteRule ^(?!(?:.*/)?index$)[\\w./~-]*[\\w~-]$ %{ENV:SK_BASE}/$0.html [L]

	# The router takes all others: it knows about parameters and special names.
	RewriteRule .* %{ENV:SK_BASE}/router.php [L]
</IfModule>

<IfModule mod_mime.c>
	# Some servers do not know these types.
	AddType application/manifest+json .webmanifest
	AddType application/wasm .wasm
	AddType font/woff2 .woff2
	AddType image/avif .avif
	AddType image/webp .webp
	AddType text/csv .csv
	AddType text/javascript .mjs
	AddType text/markdown .md
	AddCharset utf-8 .css .csv .js .md .mjs
</IfModule>

<IfModule mod_headers.c>
	Header always set X-Content-Type-Options "nosniff"

	# The names of these files change with their content.
	SetEnvIf Request_URI "/${appDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/immutable/" SK_IMMUTABLE
	Header set Cache-Control "public, max-age=31536000, immutable" env=SK_IMMUTABLE

	<FilesMatch "^__data\\.(?:json|php)$">
		Header set Cache-Control "private, no-store"
	</FilesMatch>
</IfModule>
${precompress ? compressedHeaders : ''}`;
}
