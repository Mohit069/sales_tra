<?php
// Settings for the browser tests against the PHP edition (E2E_TARGET=php, see playwright.config.ts).
$config = ['data_dir' => getenv('CT_DATA_DIR'), 'min_fill_seconds' => 1, 'rate_limit_max' => 1000, 'time_zone' => 'Asia/Kolkata'];
if (getenv('CT_CATALOGUE')) $config['catalogue_path'] = getenv('CT_CATALOGUE');
return $config;
