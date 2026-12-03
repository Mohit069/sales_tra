<?php
/**
 * Small helpers that reproduce JavaScript behaviour exactly, so the PHP edition gives the same
 * answers as the TypeScript code it mirrors (shared/*.ts): trimming, string length, Number(),
 * Math.round and number formatting.
 */
declare(strict_types=1);

namespace Countertop;

/** The characters JavaScript's String.prototype.trim() and the regex \s treat as white space. */
const WS = '\x{0009}-\x{000D}\x{0020}\x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}';

/** JavaScript trim(). */
function js_trim(string $s): string
{
    $out = preg_replace('/^[' . WS . ']+|[' . WS . ']+$/u', '', $s);
    return $out ?? trim($s);
}

/** JavaScript string length (UTF-16 code units). */
function js_len(string $s): int
{
    if ($s === '') return 0;
    return intdiv(strlen(mb_convert_encoding($s, 'UTF-16LE', 'UTF-8')), 2);
}

/** JavaScript Number(string). Returns NAN when JavaScript would. */
function js_number(string $s): float
{
    $t = js_trim($s);
    if ($t === '') return 0.0;
    if (preg_match('/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/', $t)) return (float) $t;
    if (preg_match('/^0[xX][0-9a-fA-F]+$/', $t)) return (float) hexdec(substr($t, 2));
    if (preg_match('/^0[oO][0-7]+$/', $t)) return (float) octdec(substr($t, 2));
    if (preg_match('/^0[bB][01]+$/', $t)) return (float) bindec(substr($t, 2));
    if (preg_match('/^([+-]?)Infinity$/', $t, $m)) return $m[1] === '-' ? -INF : INF;
    return NAN;
}

/** JavaScript truthiness of a number (0 and NaN are false). */
function js_truthy_num(float $n): bool
{
    return !is_nan($n) && $n != 0.0;
}

/** JavaScript Math.round (halves round towards +Infinity). */
function js_math_round(float $x): float
{
    if (is_nan($x) || is_infinite($x)) return $x;
    $f = floor($x);
    return ($x - $f >= 0.5) ? $f + 1.0 : $f;
}

/** round() from shared/units.ts: Math.round(n * 10^dp) / 10^dp. */
function js_round(float $n, int $dp): float
{
    $f = 10 ** $dp;
    return js_math_round($n * $f) / $f;
}

/** Number.prototype.toFixed for the small, already-rounded values used here. */
function js_to_fixed(float $n, int $dp): string
{
    $s = number_format($n, $dp, '.', '');
    // number_format gives "-0" for tiny negatives; JavaScript gives "0" / "-0.0"… keep it simple.
    return $s === '-0' ? '0' : $s;
}

/** JavaScript String(number) for finite numbers (integers without ".0"). */
function js_num_str(float|int $n): string
{
    if (is_int($n)) return (string) $n;
    if (is_nan($n)) return 'NaN';
    if (is_infinite($n)) return $n > 0 ? 'Infinity' : '-Infinity';
    if ($n == floor($n) && abs($n) < 1e21) return number_format($n, 0, '.', '');
    $s = json_encode($n);
    return $s === false ? (string) $n : $s;
}

/** A number as JSON would carry it from JavaScript: integral floats become ints. */
function num_out(float|int|null $n): float|int|null
{
    if ($n === null || is_int($n)) return $n;
    if (is_finite($n) && $n == floor($n) && abs($n) <= 9007199254740991) return (int) $n;
    return $n;
}

/** HTML escaping (same characters as server/services/specHtml.ts esc()). */
function esc(mixed $value): string
{
    if ($value === null) return '';
    if (is_bool($value)) $value = $value ? 'true' : 'false';
    return str_replace(['&', '<', '>', '"', "'"], ['&amp;', '&lt;', '&gt;', '&quot;', '&#39;'], (string) $value);
}

/** JSON in the same style as JSON.stringify (no escaped slashes or Unicode). */
function json_out(mixed $value, bool $pretty = false): string
{
    $flags = JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR;
    if ($pretty) $flags |= JSON_PRETTY_PRINT;
    $json = json_encode(normalise_numbers($value), $flags);
    return $pretty ? preg_replace_callback('/^(?: {4})+/m', fn ($m) => str_repeat('  ', intdiv(strlen($m[0]), 4)), $json) : $json;
}

/** Converts integral floats to ints recursively, so 20.0 is written as 20 (as JavaScript does). */
function normalise_numbers(mixed $value): mixed
{
    if (is_float($value)) return num_out($value);
    if (is_array($value)) {
        foreach ($value as $k => $v) $value[$k] = normalise_numbers($v);
    }
    return $value;
}

/** Array helpers. */
function array_find_first(array $list, callable $fn): mixed
{
    foreach ($list as $item) if ($fn($item)) return $item;
    return null;
}

function array_find_index(array $list, callable $fn): int
{
    foreach (array_values($list) as $i => $item) if ($fn($item)) return $i;
    return -1;
}

/** JavaScript toUpperCase / toLowerCase. */
function js_upper(string $s): string
{
    return mb_strtoupper($s, 'UTF-8');
}

function js_lower(string $s): string
{
    return mb_strtolower($s, 'UTF-8');
}

/** str.replace(search, repl) — replaces the first occurrence only, like JavaScript. */
function js_replace_first(string $s, string $search, string $repl): string
{
    $i = strpos($s, $search);
    return $i === false ? $s : substr($s, 0, $i) . $repl . substr($s, $i + strlen($search));
}

/** Random string from an alphabet, using a cryptographic source. */
function random_from(string $alphabet, int $length): string
{
    $out = '';
    $max = strlen($alphabet) - 1;
    for ($i = 0; $i < $length; $i++) $out .= $alphabet[random_int(0, $max)];
    return $out;
}

/** base64url without padding (Node's Buffer#toString('base64url')). */
function base64url(string $bytes): string
{
    return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
}

/** ISO 8601 timestamp with milliseconds in UTC, as JavaScript's toISOString(). */
function iso_now(): string
{
    $now = \DateTimeImmutable::createFromFormat('U.u', sprintf('%.6F', microtime(true)), new \DateTimeZone('UTC'));
    return $now->format('Y-m-d\TH:i:s.v\Z');
}
