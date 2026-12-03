<?php
/** Port of shared/units.ts: reading the client's measurements and formatting lengths and areas. */
declare(strict_types=1);

namespace Countertop;

const MM_PER_INCH = 25.4;
const MM_PER_FOOT = 304.8;
const SQFT_PER_SQM = 10.763910416709722;
const DECIMAL_RE = '/^\d+(?:[.,]\d+)?$|^[.,]\d+$/';

/** @param array{main:string,inches:string}|null $m */
function is_measurement_empty(?array $m): bool
{
    return $m === null || (js_trim($m['main']) === '' && js_trim($m['inches']) === '');
}

/** Parses a plain decimal (accepts "," as decimal separator). Returns null when invalid. */
function parse_decimal(string $raw): ?float
{
    $s = js_trim($raw);
    if ($s === '' || !preg_match(DECIMAL_RE, $s)) return null;
    $n = js_number(js_replace_first($s, ',', '.'));
    return is_finite($n) ? $n : null;
}

/** Parses inches: decimals ("10.5"), fractions ("1/2") and mixed numbers ("10 1/2", "10-1/2"). */
function parse_inches(string $raw): ?float
{
    $s = js_trim(preg_replace('/["″]$/u', '', js_trim($raw)));
    if ($s === '') return null;
    $dec = parse_decimal($s);
    if ($dec !== null) return $dec;
    if (!preg_match('/^(?:(\d+)[' . WS . '-]+)?(\d+)[' . WS . ']*\/[' . WS . ']*(\d+)$/u', $s, $m)) return null;
    $whole = ($m[1] ?? '') !== '' ? js_number($m[1]) : 0.0;
    $num = js_number($m[2]);
    $den = js_number($m[3]);
    if ($den == 0.0) return null;
    return $whole + $num / $den;
}

/**
 * Converts a measurement to millimetres without changing the original entry.
 * @return array{ok:true,mm:float}|array{ok:false,reason:string}
 */
function measurement_to_mm(?array $m, string $unit): array
{
    if ($m === null || is_measurement_empty($m)) return ['ok' => false, 'reason' => 'empty'];
    if ($unit === 'mm' || $unit === 'm') {
        if (js_trim($m['main']) === '') return ['ok' => false, 'reason' => 'empty'];
        $v = parse_decimal($m['main']);
        if ($v === null) return ['ok' => false, 'reason' => 'invalid'];
        return ['ok' => true, 'mm' => $unit === 'mm' ? $v : $v * 1000];
    }
    if ($unit === 'ftin') {
        $ftRaw = js_trim($m['main']);
        $inRaw = js_trim($m['inches']);
        $ft = $ftRaw === '' ? 0.0 : parse_decimal($ftRaw);
        $inch = $inRaw === '' ? 0.0 : parse_inches($inRaw);
        if ($ft === null || $inch === null) return ['ok' => false, 'reason' => 'invalid'];
        return ['ok' => true, 'mm' => $ft * MM_PER_FOOT + $inch * MM_PER_INCH];
    }
    return ['ok' => false, 'reason' => 'invalid'];
}

function mm_or_null(?array $m, string $unit): ?float
{
    $r = measurement_to_mm($m, $unit);
    return $r['ok'] ? $r['mm'] : null;
}

function group_thousands(float $n, int $dp): string
{
    $fixed = js_to_fixed(js_round($n, $dp), $dp);
    $parts = explode('.', $fixed, 2);
    $grouped = preg_replace('/\B(?=(\d{3})+(?!\d))/', ',', $parts[0]);
    $frac = $parts[1] ?? '';
    if ($frac === '') return $grouped;
    $trimmed = rtrim($frac, '0');
    return $trimmed !== '' ? "$grouped.$trimmed" : $grouped;
}

/** "2,997.4 mm" — millimetres rounded to 0.1 mm. */
function format_mm(float $mm): string
{
    return group_thousands($mm, 1) . ' mm';
}

/** @return array{feet:float,inches:float} mm as feet + inches, rounded to the nearest 1/16". */
function mm_to_feet_inches(float $mm): array
{
    $totalSixteenths = js_math_round(($mm / MM_PER_INCH) * 16);
    $feet = floor($totalSixteenths / (12 * 16));
    $inches = ($totalSixteenths - $feet * 12 * 16) / 16;
    return ['feet' => $feet, 'inches' => $inches];
}

const FRACTIONS = [
    1 => '1/16', 2 => '1/8', 3 => '3/16', 4 => '1/4', 5 => '5/16', 6 => '3/8', 7 => '7/16', 8 => '1/2',
    9 => '9/16', 10 => '5/8', 11 => '11/16', 12 => '3/4', 13 => '13/16', 14 => '7/8', 15 => '15/16',
];

/** 10.125 → "10 1/8". */
function format_inches_fraction(float $inches): string
{
    $whole = floor($inches + 1e-9);
    $sixteenths = (int) js_math_round(($inches - $whole) * 16);
    if ($sixteenths === 0) return js_num_str($whole);
    if ($sixteenths === 16) return js_num_str($whole + 1);
    return $whole == 0.0 ? FRACTIONS[$sixteenths] : js_num_str($whole) . ' ' . FRACTIONS[$sixteenths];
}

/** "9 ft 10 1/8 in" (nearest 1/16"). */
function format_feet_inches(float $mm): string
{
    $fi = mm_to_feet_inches($mm);
    if ($fi['feet'] == 0.0) return format_inches_fraction($fi['inches']) . ' in';
    return js_num_str($fi['feet']) . ' ft ' . format_inches_fraction($fi['inches']) . ' in';
}

/** The client's entry exactly as typed, with its unit. */
function format_entered(?array $m, string $unit): string
{
    if ($m === null || is_measurement_empty($m)) return '';
    if ($unit === 'mm') return js_trim($m['main']) . ' mm';
    if ($unit === 'm') return js_trim($m['main']) . ' m';
    if ($unit === 'ftin') {
        $ft = js_trim($m['main']);
        $inch = js_trim($m['inches']);
        return ($ft !== '' ? $ft : '0') . ' ft ' . ($inch !== '' ? $inch : '0') . ' in';
    }
    return js_trim($m['main']);
}

/** Entered value plus a canonical mm value for the team, e.g. "9 ft 10 in (2,997.4 mm)". */
function format_for_team(?array $m, string $unit): string
{
    if ($m === null || is_measurement_empty($m)) return '—';
    $entered = format_entered($m, $unit);
    $mm = mm_or_null($m, $unit);
    if ($mm === null) return "$entered (could not be read)";
    if ($unit === 'mm') return format_mm($mm);
    return "$entered (" . format_mm($mm) . ')';
}

/** Area in m² (null if either side is missing or invalid). */
function area_sqm(?float $lengthMm, ?float $widthMm, float $qty = 1): ?float
{
    if ($lengthMm === null || $widthMm === null || $lengthMm <= 0 || $widthMm <= 0) return null;
    return ($lengthMm / 1000) * ($widthMm / 1000) * $qty;
}

function format_area(float $sqm): string
{
    return group_thousands($sqm, 2) . ' m² (' . group_thousands($sqm * SQFT_PER_SQM, 1) . ' sq ft)';
}
