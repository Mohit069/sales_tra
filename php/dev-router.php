<?php
/*
 * Local preview of the PHP edition with PHP's built-in server (mimics public_html/.htaccess):
 *   php -S localhost:8080 -t dist/hostinger/public_html php/dev-router.php
 * Not uploaded to the hosting.
 */
$root = $_SERVER['DOCUMENT_ROOT'];
$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/');

// same security headers as the live site (copied from public_html/.htaccess)
$ht = @file_get_contents($root . '/.htaccess') ?: '';
if (preg_match_all('/^\s*Header always set ([\w-]+) "(.*)"\s*$/m', $ht, $m, PREG_SET_ORDER)) {
    foreach ($m as $h) header($h[1] . ': ' . $h[2]);
}

if (preg_match('#^/artizia-private(/|$)#', $path) || preg_match('/\.(db|sqlite|log)$/i', $path)) {
    http_response_code(403);
    echo 'Forbidden';
    return true;
}
if ($path === '/api' || str_starts_with($path, '/api/')) {
    $_SERVER['SCRIPT_NAME'] = '/api/index.php';
    require $root . '/api/index.php';
    return true;
}
$file = realpath($root . $path);
if ($file && str_starts_with($file, realpath($root)) && is_file($file)) {
    if (str_ends_with($file, '.webp')) header('Content-Type: image/webp');
    return false; // let the built-in server send the file
}
if (preg_match('#^/(assets|uploads|fonts|brand)/#', $path)) {
    http_response_code(404);
    echo 'Not found';
    return true;
}
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');
readfile($root . '/index.html');
return true;
