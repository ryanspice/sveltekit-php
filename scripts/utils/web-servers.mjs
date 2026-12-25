/**
 * The web servers that hosts use, set up the way they usually are. PHP runs as FastCGI. They need
 * `apache2` or `httpd`, `nginx` and `php-cgi`, which Linux has as packages.
 */
import { existsSync } from 'node:fs';

/** @param {string[]} paths */
function find(...paths) {
	const path = paths.find((path) => existsSync(path));
	if (!path) throw new Error(`None of these is installed: ${paths.join(', ')}`);
	return path;
}

/**
 * @typedef {{
 *   dir: string,
 *   root: string,
 *   base: string,
 *   port: number,
 *   phpPort: number
 * }} Host `dir` is for the server's own files, and `root` is what it serves.
 */

/** The site brings its own `.htaccess`, so this only has what a host sets. @param {Host} host */
function apache({ dir, root, port, phpPort }) {
	const modules = find(
		'/usr/lib/apache2/modules',
		'/usr/lib/apache2',
		'/usr/lib64/httpd/modules',
		'/usr/lib/httpd/modules'
	);
	const names =
		'mpm_event unixd log_config authz_core alias autoindex deflate dir env expires filter headers mime negotiation proxy proxy_fcgi rewrite setenvif';
	const load = names
		.split(' ')
		.map((name) => [name, `${modules}/mod_${name}.so`])
		// Some are part of the program.
		.filter(([, file]) => existsSync(file))
		.map(([name, file]) => `LoadModule ${name}_module ${file}`);
	return {
		command: find('/usr/sbin/apache2', '/usr/sbin/httpd'),
		args: ['-DFOREGROUND', '-d', dir, '-f', `${dir}/server.conf`],
		config: `${load.join('\n')}
ServerName 127.0.0.1
Listen 127.0.0.1:${port}
PidFile "${dir}/server.pid"
DefaultRuntimeDir "${dir}"
ErrorLog "${dir}/error.log"
TypesConfig ${find('/etc/mime.types', '/etc/apache2/mime.types')}
DocumentRoot "${root}"
<Directory "${root}">
	AllowOverride All
	Options +Indexes +MultiViews +FollowSymLinks
	Require all granted
</Directory>
AddOutputFilterByType DEFLATE text/html application/json
ProxyFCGIBackendType GENERIC
<FilesMatch "\\.php$">
	SetHandler "proxy:fcgi://127.0.0.1:${phpPort}"
</FilesMatch>
`
	};
}

/**
 * What nginx has to know about a site. docs/HOSTING-CONTRACT.md has this text for the site of a
 * whole domain, and a test compares the two.
 * @param {string} base The address of the folder that has the site, or an empty text.
 * @param {string} php Where PHP listens.
 */
export const nginxRules = (base, php) => `charset utf-8;
include /etc/nginx/mime.types;
types {
	application/manifest+json webmanifest;
	text/javascript mjs;
	text/markdown md;
}

location ${base}/ {
	try_files $uri ${base}/router.php$is_args$args;

	# The router knows which PHP files are pages, and refuses private ones.
	location ~* \\.php$|/\\.|/_(?:protected|runtime)(?:/|$) {
		rewrite ^ ${base}/router.php last;
	}
}
location ${base}/_app/immutable/ {
	add_header Cache-Control "public, max-age=31536000, immutable";
	try_files $uri =404;
}
location = ${base}/router.php {
	include /etc/nginx/fastcgi_params;
	fastcgi_param SCRIPT_FILENAME $document_root${base}/router.php;
	fastcgi_buffering off;
	fastcgi_pass ${php};
}`;

/** @param {Host} host */
function nginx({ dir, root, base, port, phpPort }) {
	const temporary = ['client_body', 'proxy', 'fastcgi', 'uwsgi', 'scgi'];
	return {
		command: find('/usr/sbin/nginx', '/usr/bin/nginx'),
		args: ['-p', dir, '-c', `${dir}/server.conf`, '-e', `${dir}/error.log`],
		config: `daemon off;
pid ${dir}/server.pid;
error_log ${dir}/error.log;
events {}
http {
	access_log off;
	${temporary.map((name) => `${name}_temp_path ${dir}/${name};`).join('\n\t')}
	server {
		listen 127.0.0.1:${port};
		root ${root};
		${nginxRules(base, `127.0.0.1:${phpPort}`).replaceAll('\n', '\n\t\t')}
	}
}
`
	};
}

export const webServers = { apache, nginx };
