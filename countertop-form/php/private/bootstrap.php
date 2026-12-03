<?php
/**
 * Artizia Countertop Studio — PHP edition (for shared hosting without Node.js).
 * Loaded by api/index.php and admin/index.php. Everything in this "private" folder is blocked
 * from the web by .htaccess; only the two front controllers and the built web form are public.
 */
declare(strict_types=1);

namespace Countertop;

const PRIVATE_DIR = __DIR__;
const VERSION = '1.0.0';

require_once __DIR__ . '/lib/load.php';
require_once __DIR__ . '/lib/db.php';
require_once __DIR__ . '/lib/uploads.php';
require_once __DIR__ . '/lib/pdf.php';
require_once __DIR__ . '/lib/spec_pdf.php';
require_once __DIR__ . '/lib/spec_html.php';
require_once __DIR__ . '/lib/mailer.php';
require_once __DIR__ . '/lib/notify.php';
require_once __DIR__ . '/lib/api.php';
require_once __DIR__ . '/lib/admin.php';

mb_internal_encoding('UTF-8');

final class App
{
    private static ?array $config = null;
    private static ?Store $store = null;

    /** Settings the team can change on the admin "Settings" page (stored in data/settings.json). */
    public const EDITABLE = ['time_zone', 'public_url', 'team_email', 'mail_from', 'smtp_host', 'smtp_port', 'smtp_secure',
        'smtp_user', 'smtp_pass', 'webhook_url', 'webhook_secret'];

    public static function defaults(): array
    {
        return [
            'time_zone' => 'Asia/Kolkata',
            'public_url' => '',
            'data_dir' => PRIVATE_DIR . '/data',
            'catalogue_path' => PRIVATE_DIR . '/config/catalogue.json',
            'edge_profiles_path' => PRIVATE_DIR . '/config/edge-profiles.json',
            'pdf_font_regular' => PRIVATE_DIR . '/assets/fonts/OpenSans-Regular.ttf',
            'pdf_font_bold' => PRIVATE_DIR . '/assets/fonts/OpenSans-Bold.ttf',
            'pdf_logo' => PRIVATE_DIR . '/assets/artizia-logo.png',
            'max_file_mb' => 10,
            'max_files' => 12,
            'min_fill_seconds' => 8,
            'rate_limit_window_minutes' => 15,
            'rate_limit_max' => 10,
            'team_email' => '',
            'mail_from' => '',
            'smtp_host' => '',
            'smtp_port' => 587,
            'smtp_secure' => 'auto',
            'smtp_user' => '',
            'smtp_pass' => '',
            // Only for a mail server with a broken certificate (and for tests). Keep false.
            'smtp_allow_invalid_cert' => false,
            'email_attach_uploads_max_mb' => 15,
            'webhook_url' => '',
            'webhook_secret' => '',
        ];
    }

    /** defaults ← private/config.php (or the file named by COUNTERTOP_CONFIG) ← data/settings.json */
    public static function config(): array
    {
        if (self::$config !== null) return self::$config;
        $config = self::defaults();
        $file = getenv('COUNTERTOP_CONFIG') ?: PRIVATE_DIR . '/config.php';
        if (is_file($file)) {
            // Loaded in its own scope, so the file's variables cannot clash with ours.
            $custom = (static fn (string $f): mixed => require $f)($file);
            if (is_array($custom)) $config = array_merge($config, $custom);
        }
        $settings = self::readSettings($config['data_dir']);
        foreach (self::EDITABLE as $key) {
            if (array_key_exists($key, $settings)) $config[$key] = $settings[$key];
        }
        return self::$config = $config;
    }

    public static function readSettings(?string $dataDir = null): array
    {
        $file = ($dataDir ?? self::config()['data_dir']) . '/settings.json';
        if (!is_file($file)) return [];
        $data = json_decode((string) file_get_contents($file), true);
        return is_array($data) ? $data : [];
    }

    public static function saveSettings(array $values): void
    {
        $dir = self::config()['data_dir'];
        $current = self::readSettings($dir);
        foreach (self::EDITABLE as $key) {
            if (array_key_exists($key, $values)) $current[$key] = $values[$key];
        }
        write_private_file("$dir/settings.json", json_out($current, true));
        self::$config = null;
    }

    public static function store(): Store
    {
        return self::$store ??= new Store(self::config()['data_dir']);
    }

    public static function uploadLimits(): array
    {
        $c = self::config();
        $d = shared_data()['defaultUploadLimits'];
        return ['maxFileMb' => (int) $c['max_file_mb'], 'maxFiles' => (int) $c['max_files'], 'extensions' => $d['extensions'], 'mimeTypes' => $d['mimeTypes']];
    }

    public static function catalogue(): array
    {
        return assert_catalogue(read_json_file(self::config()['catalogue_path']));
    }

    public static function edgeProfiles(): array
    {
        return assert_edge_profiles(read_json_file(self::config()['edge_profiles_path']));
    }

    public static function emailMissing(): array
    {
        $c = self::config();
        $missing = [];
        if (trim((string) $c['smtp_host']) === '') $missing[] = 'SMTP server';
        if (trim((string) $c['mail_from']) === '') $missing[] = 'sender address';
        if (!self::teamEmails()) $missing[] = 'team email';
        return $missing;
    }

    public static function teamEmails(): array
    {
        return array_values(array_filter(array_map('trim', explode(',', (string) self::config()['team_email']))));
    }

    public static function timeZone(): string
    {
        return (string) (self::config()['time_zone'] ?: 'UTC');
    }

    /** Web path of the form folder, e.g. "/countertop/" (from the front controller's own address). */
    public static function basePath(): string
    {
        $script = str_replace('\\', '/', $_SERVER['SCRIPT_NAME'] ?? '/api/index.php');
        $base = rtrim(dirname($script, 2), '/');
        return $base . '/';
    }

    /** Absolute address of the form folder, e.g. "https://example.com/countertop" (no trailing slash). */
    public static function publicUrl(): string
    {
        $configured = rtrim((string) self::config()['public_url'], '/');
        if ($configured !== '') return $configured;
        if (empty($_SERVER['HTTP_HOST'])) return '';
        $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https'
            || ($_SERVER['REQUEST_SCHEME'] ?? '') === 'https';
        return ($https ? 'https' : 'http') . '://' . $_SERVER['HTTP_HOST'] . rtrim(self::basePath(), '/');
    }

    public static function clientIp(): string
    {
        return (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    }

    public static function ipHash(): ?string
    {
        $ip = self::clientIp();
        if ($ip === '') return null;
        $file = self::config()['data_dir'] . '/.ip-salt';
        if (!is_file($file)) write_private_file($file, bin2hex(random_bytes(16)));
        $salt = trim((string) file_get_contents($file));
        return substr(hash('sha256', $salt . $ip), 0, 32);
    }

    public static function log(string $message): void
    {
        $dir = self::config()['data_dir'] . '/logs';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        $file = "$dir/app.log";
        if (is_file($file) && filesize($file) > 2 * 1024 * 1024) @rename($file, "$file.1");
        @file_put_contents($file, gmdate('Y-m-d\TH:i:s\Z') . " $message\n", FILE_APPEND | LOCK_EX);
    }
}

function read_json_file(string $file): mixed
{
    if (!is_file($file)) throw new \RuntimeException("Could not load $file: file not found.");
    $raw = preg_replace('/^\xEF\xBB\xBF/', '', (string) file_get_contents($file));
    try {
        return json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
    } catch (\JsonException $e) {
        throw new \RuntimeException("Could not load $file: {$e->getMessage()}");
    }
}

/** Writes a file readable only by the hosting account. */
function write_private_file(string $file, string $content): void
{
    $dir = dirname($file);
    if (!is_dir($dir)) mkdir($dir, 0755, true);
    $tmp = $file . '.tmp' . bin2hex(random_bytes(4));
    file_put_contents($tmp, $content, LOCK_EX);
    @chmod($tmp, 0600);
    rename($tmp, $file);
}

// ------------------------------------------------------------------ Responses

function send_json(int $status, array $data, array $headers = []): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    foreach ($headers as $name => $value) header("$name: $value");
    echo json_out($data);
}

function send_text(int $status, string $text, string $type = 'text/plain; charset=utf-8'): void
{
    http_response_code($status);
    header("Content-Type: $type");
    echo $text;
}

function redirect(string $location, int $status = 303): void
{
    http_response_code($status);
    header("Location: $location");
}

/** Sends a stored file as a download. */
function send_download(string $path, string $downloadName, string $mime, array $headers = []): void
{
    $fallback = preg_replace('/[^\x20-\x7E]|["\\\\]/', '_', $downloadName);
    header("Content-Type: $mime");
    header('Content-Length: ' . filesize($path));
    header("Content-Disposition: attachment; filename=\"$fallback\"; filename*=UTF-8''" . rawurlencode($downloadName));
    foreach ($headers as $name => $value) header("$name: $value");
    readfile($path);
}

/** Path of the request inside the form folder, e.g. "api/submissions" or "admin/submissions/ART-…". */
function request_path(): string
{
    $uri = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
    $uri = rawurldecode($uri);
    $base = App::basePath();
    if (str_starts_with($uri, $base)) $uri = substr($uri, strlen($base));
    return trim($uri, '/');
}

/** Finishes the HTTP response so the client stops waiting, then lets the script continue. */
function finish_response(): void
{
    ignore_user_abort(true);
    if (function_exists('fastcgi_finish_request')) {
        fastcgi_finish_request();
        return;
    }
    if (function_exists('litespeed_finish_request')) {
        litespeed_finish_request();
        return;
    }
    while (ob_get_level() > 0) @ob_end_flush();
    flush();
}
