<?php
/**
 * Artizia Sales Studio — PHP edition (for shared hosting without Node.js).
 * Same API as the Node server, so the same web app runs on top of it.
 *
 *   public_html/
 *     index.html, assets/   the web app (static files)
 *     api/index.php         front controller → this file
 *     uploads/              product photos (public)
 *     artizia-private/      PHP code, config.php, data/ (database, backups) — blocked from the web
 */

define('APP_DIR', __DIR__);
define('PUBLIC_DIR', dirname(__DIR__));
define('APP_STARTED', microtime(true));

ini_set('serialize_precision', '-1');
ini_set('display_errors', '0');
mb_internal_encoding('UTF-8');

$GLOBALS['APP_CFG'] = (function () {
    $defaults = require APP_DIR . '/config.sample.php';
    $file = APP_DIR . '/config.php';
    $custom = is_file($file) ? require $file : [];
    return array_merge($defaults, is_array($custom) ? $custom : []);
})();

function cfg(string $key, $default = null)
{
    return $GLOBALS['APP_CFG'][$key] ?? $default;
}

date_default_timezone_set(cfg('timezone') ?: 'Asia/Kolkata');

require APP_DIR . '/lib/http.php';
require APP_DIR . '/lib/db.php';
require APP_DIR . '/lib/util.php';
require APP_DIR . '/lib/calc.php';
require APP_DIR . '/lib/validate.php';
require APP_DIR . '/lib/auth.php';
require APP_DIR . '/lib/settings.php';
require APP_DIR . '/lib/images.php';
require APP_DIR . '/lib/catalogue.php';
require APP_DIR . '/lib/documents.php';
require APP_DIR . '/lib/backup.php';

foreach (['auth', 'settings', 'catalogue', 'clients', 'documents', 'insights', 'backup', 'enquiries', 'system'] as $r) {
    require APP_DIR . "/routes/$r.php";
}

function data_dir(): string { return rtrim(cfg('data_dir'), '/\\'); }
function uploads_dir(): string { return rtrim(cfg('uploads_dir'), '/\\'); }
function backups_dir(): string { return data_dir() . '/backups'; }

/** Handle one API request (called from public_html/api/index.php). */
function app_handle(): void
{
    $req = Request::fromGlobals();
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('X-Frame-Options: SAMEORIGIN');
    header('Cache-Control: no-store');

    try {
        foreach ([data_dir(), backups_dir(), uploads_dir()] as $dir) {
            if (!is_dir($dir) && !@mkdir($dir, 0755, true)) throw new HttpError(500, "Cannot create folder $dir — check permissions");
        }

        // CSRF guard: state-changing calls must come from our own pages (custom header → cross-site needs a preflight)
        if (in_array($req->method, ['POST', 'PUT', 'PATCH', 'DELETE'], true) && $req->header('x-requested-with') !== 'artizia') {
            throw new HttpError(403, 'Request blocked');
        }

        if ($req->path === '/health') {
            json_out(system_health(false));
            return;
        }

        DB::migrate();
        ensure_admin();
        $req->user = user_from_token($req->cookie(SESSION_COOKIE));

        // a temporary password must be replaced before anything else can be done
        if ($req->user && $req->user['mustChangePassword']
            && !in_array($req->path, ['/auth/me', '/auth/password', '/auth/logout'], true)
            && !str_starts_with($req->path, '/public/') && !str_starts_with($req->path, '/portal/')) {
            throw new HttpError(403, 'Please change your temporary password first');
        }

        Router::dispatch($req);
    } catch (HttpError $e) {
        json_out(array_filter(['error' => $e->getMessage(), 'details' => $e->details], fn ($v) => $v !== null), $e->status);
    } catch (PDOException $e) {
        if (str_contains($e->getMessage(), 'UNIQUE constraint failed')) {
            json_out(['error' => 'That value is already in use'], 409);
        } else {
            log_error($e);
            json_out(['error' => cfg('debug') ? $e->getMessage() : 'Something went wrong on the server. Please try again.'], 500);
        }
    } catch (Throwable $e) {
        log_error($e);
        json_out(['error' => cfg('debug') ? $e->getMessage() . ' @ ' . basename($e->getFile()) . ':' . $e->getLine() : 'Something went wrong on the server. Please try again.'], 500);
    }

    // housekeeping after the response: daily database snapshot
    if (function_exists('fastcgi_finish_request')) @fastcgi_finish_request();
    elseif (function_exists('litespeed_finish_request')) @litespeed_finish_request();
    try { if (DB::isOpen()) daily_backup(); } catch (Throwable $e) { log_error($e); }
}

function log_error(Throwable $e): void
{
    $line = sprintf("[%s] %s: %s in %s:%d\n%s\n\n", date('c'), get_class($e), $e->getMessage(), $e->getFile(), $e->getLine(), $e->getTraceAsString());
    @file_put_contents(data_dir() . '/error.log', $line, FILE_APPEND);
}
