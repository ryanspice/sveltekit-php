import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { deploymentFiles, isProtectedName } from '../../tools/deploy-files.ts';
import { build, put } from '../helpers/php-site.ts';
import { fixture } from '../helpers/runtime-security.ts';

// Run the real CLI against a temporary checkout. Capture the files handed to
// OpenSSH without running any transport or interpreting remote shell commands.
function localDeploy(root: string, out: string, ...options: string[]) {
	put(
		root,
		'offline.mjs',
		`
		import child from 'node:child_process';
		import { syncBuiltinESMExports } from 'node:module';
		import { EventEmitter } from 'node:events';
		import { appendFileSync, copyFileSync } from 'node:fs';
		const spawn = child.spawn;
		child.spawn = (command, args, options) => {
			if (command === 'tar') return spawn(command, args, options);
			if (!['ssh', 'scp', 'sftp'].includes(command)) throw Error(command);
			appendFileSync('transfers', command + '\\n');
			if (command === 'sftp') copyFileSync(args[args.indexOf('-b') + 1], 'batch');
			if (command === 'scp') {
				const source = args.at(-2);
				if (source.endsWith('.tgz')) copyFileSync(source, 'archive.tgz');
				if (source.endsWith('.txt')) copyFileSync(source, 'keep');
			}
			const process = new EventEmitter();
			setImmediate(() => process.emit('close', 0));
			return process;
		};
		syncBuiltinESMExports();
	`
	);
	return execFileSync(
		process.execPath,
		[
			'--import',
			pathToFileURL(path.join(root, 'offline.mjs')).href,
			path.resolve('tools/deploy-build.ts'),
			'--host',
			'offline.invalid',
			'--user',
			'test',
			'--remote',
			'/site',
			'--local',
			out,
			'--list-limit=0',
			'--progress=false',
			...options
		],
		{
			cwd: root,
			env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, DEPLOY_YES: '1' },
			encoding: 'utf8',
			stdio: 'pipe'
		}
	);
}

it('exits after a dry run even when the flag or environment would skip confirmation', () => {
	const { root } = fixture();
	const out = path.join(root, 'build');
	put(out, 'robots.txt', 'ok');
	for (const flags of [[], ['--archive', '--yes']]) {
		const plan = localDeploy(root, out, '--dry-run', ...flags);
		expect(plan).toContain('robots.txt');
		expect(existsSync(path.join(root, 'transfers'))).toBe(false);
		expect(existsSync(path.join(root, '.deploy-cache'))).toBe(false);
	}
});

it('recognizes private directory aliases on any filesystem', async () => {
	for (const name of ['_protected', '_PrOtEcTeD', '_protected. ', '_protected ...']) {
		expect(isProtectedName(name)).toBe(true);
	}
	expect(isProtectedName('_protected-area')).toBe(false);
	const { root } = fixture();
	put(root, '_protected/secret.php', 'private');
	put(root, '_protected-area/file.js', 'public');
	expect(await deploymentFiles(root)).toEqual([path.join(root, '_protected-area/file.js')]);
	put(root, 'server/.sveltekit-php-server', 'private');
	await expect(deploymentFiles(root)).rejects.toThrow('private Node server');
});

it('refuses incomplete builds, changed access rules and unexpected handler names', async () => {
	const { root } = fixture();
	put(root, '_runtime/build-stamp.json', '{}');
	await expect(deploymentFiles(root)).rejects.toThrow('protected directory');
	put(root, '_protected/.htaccess', 'Require all denied\n');
	await expect(deploymentFiles(root)).rejects.toThrow('protected file list');
	put(root, '_protected/.sveltekit-php.json', '["_page.php"]');
	await expect(deploymentFiles(root)).rejects.toThrow('handler');
	put(root, '_protected/_page.php', '<?php');
	put(root, '_protected/.htaccess', 'Require all granted\n');
	await expect(deploymentFiles(root)).rejects.toThrow('deny rule');
	put(root, '_protected/.htaccess', 'Require all denied\n');
	for (const name of ['../secret.php', '../_page.php', 'secret.php']) {
		put(root, '_protected/.sveltekit-php.json', JSON.stringify([name]));
		put(root, '_protected/secret.php', 'private');
		await expect(deploymentFiles(root)).rejects.toThrow('handler');
	}
});

it('keeps generated PHP and its access rule in plans, archives, cleanup, full copies and patches', async () => {
	const { root } = fixture();
	const { out } = await build(
		{ 'api/+server.php': "<?php function GET() {return ['body' => 'hi'];}" },
		{}
	);
	const handler = '_protected/api___server.php';
	expect(existsSync(path.join(out, handler))).toBe(true);
	put(out, '_protected/extra.php', 'private');
	put(out, '_protected/notes.txt', 'private');
	put(out, 'deep/_PrOtEcTeD/notes.txt', 'private');
	put(out, '_protected-area/index.html', 'public');
	put(out, '.well-known/site.txt', 'public');
	put(out, 'assets/space here.css', 'public');
	put(out, '-asset.js', 'public');
	symlinkSync(path.join(out, '_protected'), path.join(out, 'alias'), 'junction');
	const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
	const lines = (text: string) => text.trim().split(/\r?\n/).sort();
	const plan = localDeploy(root, out, '--full', '--archive', '--hash');
	const listed = [...plan.matchAll(/^COPY {2}(.+?) {2}-> {2}/gm)].map((m) => m[1]).sort();
	const keep = lines(read('keep'));
	const archive = lines(
		execFileSync('tar', ['-tzf', path.join(root, 'archive.tgz')], { encoding: 'utf8' })
	)
		.map((name) => name.replace(/^\.\//, ''))
		.sort();
	const manifest = () =>
		Object.keys(JSON.parse(read('.deploy-cache/default/manifest.json')).files).sort();
	expect(listed.filter((name) => name.startsWith('_protected/'))).toEqual([
		'_protected/.htaccess',
		handler
	]);
	expect(listed).toEqual(
		expect.arrayContaining([
			'.htaccess',
			'_protected-area/index.html',
			'.well-known/site.txt',
			'assets/space here.css',
			'-asset.js'
		])
	);
	expect(listed.some((name) => /^(deep|alias)\//.test(name))).toBe(false);
	expect(keep).toEqual(listed);
	expect(archive).toEqual(listed);
	expect(manifest()).toEqual(listed);
	expect(localDeploy(root, out, '--full', '--dry-run')).toContain(handler);
	const uploads = () => [...read('batch').matchAll(/^put -p .+ "(.+)"$/gm)].map((m) => m[1]).sort();
	localDeploy(root, out, '--full', '--hash');
	expect(uploads()).toEqual(listed);
	put(out, handler, "<?php function GET() {return ['body' => 'ok'];}");
	localDeploy(root, out, '--hash', '--threshold-files=1', '--threshold-bytes=1');
	expect(uploads()).toEqual([handler]);
	expect(manifest()).toEqual(listed);
});
