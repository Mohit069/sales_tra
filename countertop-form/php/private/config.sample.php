<?php
/**
 * Optional settings for the Artizia Countertop Studio (PHP edition).
 * Copy this file to config.php (in the same "private" folder) and change what you need.
 * Most settings can also be changed on the admin "Settings" page; values saved there win.
 * Never share this file: it can hold the SMTP password.
 */
return [
    // Where orders, uploads, PDFs, logs and the admin account are kept. The default
    // (private/data) is fine; a folder outside public_html is even better if you have one.
    // 'data_dir' => '/home/u000000000/countertop-data',

    // Upload limits shown to clients and enforced on the server.
    // 'max_file_mb' => 10,
    // 'max_files' => 12,

    // Spam protection: minimum seconds a person takes to fill the form.
    // 'min_fill_seconds' => 8,

    // At most this many submissions per connection in the window below.
    // 'rate_limit_max' => 10,
    // 'rate_limit_window_minutes' => 15,

    // Uploaded files are attached to the team email when they total no more than this.
    // 'email_attach_uploads_max_mb' => 15,

    // These can be set here or on the admin Settings page:
    // 'time_zone' => 'Asia/Kolkata',
    // 'team_email' => 'orders@example.com',
    // 'mail_from' => 'Artizia Countertop Studio <orders@example.com>',
    // 'smtp_host' => 'smtp.hostinger.com',
    // 'smtp_port' => 465,
    // 'smtp_secure' => 'auto',
    // 'smtp_user' => 'orders@example.com',
    // 'smtp_pass' => '',
    // 'webhook_url' => '',
    // 'webhook_secret' => '',
];
