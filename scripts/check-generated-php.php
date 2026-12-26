<?php
/**
 * Checks the syntax of all PHP files in the given folders, by default in the outputs of `build:e2e`.
 * One process reads them all, which takes a fraction of the time `php -l` needs for each file.
 */
$folders = array_slice($argv, 1) ?: glob(__DIR__ . '/../build-e2e-*', GLOB_ONLYDIR);
$count = 0;
$broken = [];

foreach ($folders as $folder) {
	if (!is_dir($folder)) {
		fwrite(STDERR, "There is no folder $folder.\n");
		exit(1);
	}
	$files = new RecursiveIteratorIterator(
		new RecursiveDirectoryIterator($folder, FilesystemIterator::SKIP_DOTS)
	);
	foreach ($files as $file) {
		if (strtolower($file->getExtension()) !== 'php') continue;
		$count++;
		try {
			token_get_all(file_get_contents($file->getPathname()), TOKEN_PARSE);
		} catch (ParseError $error) {
			$broken[] = "{$file->getPathname()}:{$error->getLine()}: {$error->getMessage()}";
		}
	}
}

if ($count === 0) {
	fwrite(STDERR, "There are no generated PHP files. Run `pnpm run build:e2e` first.\n");
	exit(1);
}
if ($broken) {
	fwrite(STDERR, implode("\n", $broken) . "\n");
	exit(1);
}
echo "The syntax of $count generated PHP files is fine.\n";
