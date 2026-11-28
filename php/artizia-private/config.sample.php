<?php
/**
 * Artizia Sales Studio — settings for the PHP (shared hosting) edition.
 *
 * Copy this file to config.php and change what you need. Anything missing from
 * config.php falls back to the values below.
 */
return [
    // Time zone for "today", document dates and the daily backup.
    'timezone' => 'Asia/Kolkata',

    // Public address of the site, used in client share links, e.g. 'https://quote.artizia.co.in'.
    // Leave empty to use the address the visitor is on.
    'public_url' => '',

    // First administrator — only used when the database has no users yet.
    // If admin_password is empty a random one is written to data/first-admin-password.txt.
    'admin_email' => 'admin@artizia.co.in',
    'admin_name' => 'Administrator',
    'admin_password' => '',

    // Daily automatic database snapshots to keep (in data/backups).
    'backup_keep_days' => 14,

    // Website the product catalogue is synchronised from.
    'catalogue_source' => 'https://artizia.co.in',

    // Folders. data_dir holds the database and backups and must NOT be reachable from the web
    // (it is protected by .htaccess; you may also move it outside public_html and put the full path here).
    'data_dir' => __DIR__ . '/data',
    // Product photos, logo and signature — served directly to browsers.
    'uploads_dir' => dirname(__DIR__) . '/uploads',

    // Show PHP error details in API responses (only while setting up).
    'debug' => false,
];
