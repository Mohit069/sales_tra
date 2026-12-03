<?php
/**
 * Router for PHP's built-in server that mimics countertop/.htaccess, for local testing only:
 *   php -S 127.0.0.1:3203 -t <site-root> php/dev-router.php
 * where <site-root>/countertop/ is the built PHP edition (dist/php/countertop).
 * COUNTERTOP_PREFIX (default "/countertop") is the folder the form lives in.
 */
$prefix = rtrim(getenv('COUNTERTOP_PREFIX') ?: '/countertop', '/');
$root = rtrim(str_replace(chr(92), '/', $_SERVER['DOCUMENT_ROOT']), '/');
$uri = rawurldecode((string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH));

if ($uri === '/' || $uri === '') {
    header("Location: $prefix/", true, 302);
    return true;
}
if ($uri !== $prefix && !str_starts_with($uri, "$prefix/")) {
    http_response_code(404);
    echo 'Not found (outside the form folder).';
    return true;
}
$rel = ltrim(substr($uri, strlen($prefix)), '/');
$dir = $root . $prefix;

if (preg_match('#^private(/|$)#', $rel) || str_contains($rel, '..')) {
    http_response_code(403);
    echo 'Forbidden';
    return true;
}
if (preg_match('#^(api|admin)(/|$)#', $rel, $m)) {
    $script = "$dir/{$m[1]}/index.php";
    $_SERVER['SCRIPT_NAME'] = $_SERVER['PHP_SELF'] = "$prefix/{$m[1]}/index.php";
    $_SERVER['SCRIPT_FILENAME'] = $script;
    chdir(dirname($script));
    require $script;
    return true;
}
$file = "$dir/$rel";
if ($rel !== '' && is_file($file) && !preg_match('/\.(php|json|ttf|db|log)$/i', $file)) {
    return false; // the built-in server sends the file itself
}
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');
readfile("$dir/index.html");
return true;
