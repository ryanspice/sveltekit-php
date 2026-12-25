<?php
// A PHP file that is not part of the SvelteKit app. It answers at /legacy/hello.php and /legacy/hello.
header('Content-Type: application/json');
echo json_encode([
	'folder' => basename(getcwd()),
	'authorized' => ($_SERVER['HTTP_AUTHORIZATION'] ?? '') === 'Bearer demo',
]);
