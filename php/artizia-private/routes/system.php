<?php
/* /api/health — quick check of the hosting set-up (no secrets in the answer). */

function system_health(bool $full): array
{
    $checks = [];
    $add = function (string $name, bool $ok, string $help = '', bool $required = true) use (&$checks) {
        $checks[] = ['name' => $name, 'ok' => $ok, 'required' => $required, 'help' => $ok ? '' : $help];
    };
    $add('PHP 8.1 or newer', version_compare(PHP_VERSION, '8.1.0', '>='), 'Choose PHP 8.1+ in hPanel → Advanced → PHP Configuration');
    $sqlite = in_array('sqlite', class_exists('PDO') ? PDO::getAvailableDrivers() : [], true);
    $add('SQLite (pdo_sqlite)', $sqlite, 'Enable "pdo_sqlite" in hPanel → PHP Configuration → Extensions');
    $add('GD images', function_exists('imagecreatefromstring'), 'Enable "gd" in PHP Configuration → Extensions');
    $add('WebP support in GD', function_exists('imagewebp'), 'Optional — photos are saved as JPG instead', false);
    $add('ZIP (full backups)', class_exists('ZipArchive'), 'Optional — enable "zip" for the full backup download', false);
    $add('cURL (website sync)', function_exists('curl_init'), 'Optional — enable "curl" for "Sync from website"', false);
    $add('EXIF (photo rotation)', function_exists('exif_read_data'), 'Optional — enable "exif" so phone photos are turned upright', false);
    $add('mbstring', function_exists('mb_substr'), 'Enable "mbstring" in PHP Configuration → Extensions');
    $add('Data folder writable', is_dir(data_dir()) && is_writable(data_dir()), 'Set artizia-private/data to 755 in File Manager');
    $add('Uploads folder writable', is_dir(uploads_dir()) && is_writable(uploads_dir()), 'Set public_html/uploads to 755 in File Manager');
    $version = null;
    if ($sqlite) {
        try {
            $version = DB::sqliteVersion();
            $add('SQLite 3.24 or newer', version_compare($version, '3.24.0', '>='), "This hosting has SQLite $version");
        } catch (Throwable $e) {
            $add('Database opens', false, $e->getMessage());
        }
    }
    $ok = !array_filter($checks, fn ($c) => $c['required'] && !$c['ok']);
    return ['ok' => $ok, 'php' => PHP_VERSION, 'sqlite' => $version, 'checks' => $checks];
}
