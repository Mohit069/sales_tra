<?php

function get_settings(): array
{
    static $cache = null;
    if (isset($GLOBALS['__settings_cache'])) return $GLOBALS['__settings_cache'];
    $row = DB::get("SELECT value FROM settings WHERE key = 'app'");
    $GLOBALS['__settings_cache'] = merge_settings(json_col($row['value'] ?? null, []));
    return $GLOBALS['__settings_cache'];
}

function save_settings(array $s): array
{
    $merged = merge_settings($s);
    settings_row_set('app', json_encode_app($merged));
    $GLOBALS['__settings_cache'] = $merged;
    return $merged;
}
