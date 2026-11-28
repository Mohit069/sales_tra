<?php
/* Ports of shared/format.ts, states.ts, units.ts, numbering.ts, status.ts and defaults.ts. */

/* ---------------------------------------------------------------- dates */

function today_iso(): string
{
    return date('Y-m-d');
}

function add_days_iso(string $iso, int $days): string
{
    $d = DateTime::createFromFormat('!Y-m-d', $iso, new DateTimeZone('UTC'));
    if (!$d) $d = new DateTime('today', new DateTimeZone('UTC'));
    $d->modify(($days >= 0 ? '+' : '') . $days . ' days');
    return $d->format('Y-m-d');
}

function is_iso_date($v): bool
{
    return is_string($v) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) === 1;
}

/** Financial year label for a date. startMonth 4 = April (Indian FY). */
function financial_year(string $iso, int $startMonth = 4): array
{
    [$y, $m] = array_map('intval', explode('-', $iso));
    $start = $m >= $startMonth ? $y : $y - 1;
    if ($startMonth === 1) return ['short' => (string)$start, 'long' => (string)$start, 'startYear' => $start];
    $end = $start + 1;
    return ['short' => substr((string)$start, 2) . '-' . substr((string)$end, 2), 'long' => $start . '-' . substr((string)$end, 2), 'startYear' => $start];
}

/** SQLite "YYYY-MM-DD HH:MM:SS" (UTC) → unix time */
function sqlite_time(?string $ts): ?int
{
    if (!$ts) return null;
    $t = strtotime(str_replace(' ', 'T', $ts) . 'Z');
    return $t === false ? null : $t;
}

/* ---------------------------------------------------------------- money */

/** Indian digit grouping: 1234567.5 → "12,34,567.50" */
function group_indian(string $intPart): string
{
    if (strlen($intPart) <= 3) return $intPart;
    $last3 = substr($intPart, -3);
    $rest = substr($intPart, 0, -3);
    $rest = preg_replace('/\B(?=(\d{2})+(?!\d))/', ',', $rest);
    return $rest . ',' . $last3;
}

function format_money($value, string $currency = 'INR', int $decimals = 2): string
{
    $v = is_numeric($value) ? (float)$value : 0.0;
    if (abs($v) < 0.005) $v = 0.0;
    $neg = $v < 0;
    $fixed = number_format(abs($v), $decimals, '.', '');
    [$int, $frac] = array_pad(explode('.', $fixed), 2, '');
    $grouped = $currency === 'INR' ? group_indian($int) : number_format((float)$int, 0, '.', ',');
    $num = $grouped . ($decimals > 0 ? '.' . $frac : '');
    $symbols = ['INR' => '₹', 'USD' => '$', 'EUR' => '€', 'GBP' => '£', 'AUD' => 'A$', 'CAD' => 'CA$'];
    $s = isset($symbols[$currency]) ? $symbols[$currency] . $num : $currency . ' ' . $num;
    return ($neg ? '-' : '') . $s;
}

/** Math.round(v * 10^d) / 10^d, like the browser */
function round_to($v, int $d = 2): float
{
    $f = 10 ** $d;
    return floor(((float)$v + PHP_FLOAT_EPSILON) * $f + 0.5) / $f;
}

function round2($v): float
{
    return floor((float)$v * 100 + 0.5) / 100;
}

/* ---------------------------------------------------------------- GST states */

const INDIAN_STATES = [
    ['code' => '01', 'name' => 'Jammu and Kashmir'], ['code' => '02', 'name' => 'Himachal Pradesh'], ['code' => '03', 'name' => 'Punjab'],
    ['code' => '04', 'name' => 'Chandigarh'], ['code' => '05', 'name' => 'Uttarakhand'], ['code' => '06', 'name' => 'Haryana'],
    ['code' => '07', 'name' => 'Delhi'], ['code' => '08', 'name' => 'Rajasthan'], ['code' => '09', 'name' => 'Uttar Pradesh'],
    ['code' => '10', 'name' => 'Bihar'], ['code' => '11', 'name' => 'Sikkim'], ['code' => '12', 'name' => 'Arunachal Pradesh'],
    ['code' => '13', 'name' => 'Nagaland'], ['code' => '14', 'name' => 'Manipur'], ['code' => '15', 'name' => 'Mizoram'],
    ['code' => '16', 'name' => 'Tripura'], ['code' => '17', 'name' => 'Meghalaya'], ['code' => '18', 'name' => 'Assam'],
    ['code' => '19', 'name' => 'West Bengal'], ['code' => '20', 'name' => 'Jharkhand'], ['code' => '21', 'name' => 'Odisha'],
    ['code' => '22', 'name' => 'Chhattisgarh'], ['code' => '23', 'name' => 'Madhya Pradesh'], ['code' => '24', 'name' => 'Gujarat'],
    ['code' => '26', 'name' => 'Dadra and Nagar Haveli and Daman and Diu'], ['code' => '27', 'name' => 'Maharashtra'],
    ['code' => '29', 'name' => 'Karnataka'], ['code' => '30', 'name' => 'Goa'], ['code' => '31', 'name' => 'Lakshadweep'],
    ['code' => '32', 'name' => 'Kerala'], ['code' => '33', 'name' => 'Tamil Nadu'], ['code' => '34', 'name' => 'Puducherry'],
    ['code' => '35', 'name' => 'Andaman and Nicobar Islands'], ['code' => '36', 'name' => 'Telangana'], ['code' => '37', 'name' => 'Andhra Pradesh'],
    ['code' => '38', 'name' => 'Ladakh'], ['code' => '97', 'name' => 'Other Territory'],
];

function state_by_code(?string $code): ?array
{
    $c = trim((string)$code);
    foreach (INDIAN_STATES as $s) if ($s['code'] === $c) return $s;
    return null;
}

function state_by_name(?string $name): ?array
{
    $n = mb_strtolower(trim((string)$name));
    foreach (INDIAN_STATES as $s) if (mb_strtolower($s['name']) === $n) return $s;
    return null;
}

function gstin_checksum(string $first14): string
{
    $chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    $sum = 0;
    for ($i = 0; $i < 14; $i++) {
        $v = strpos($chars, $first14[$i]);
        $p = $v * ($i % 2 === 0 ? 1 : 2);
        $sum += intdiv($p, 36) + ($p % 36);
    }
    return $chars[(36 - ($sum % 36)) % 36];
}

function validate_gstin(?string $raw): array
{
    $g = strtoupper(trim((string)$raw));
    if ($g === '') return ['ok' => true];
    if (!preg_match('/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/', $g)) {
        return ['ok' => false, 'message' => 'GSTIN format looks wrong (15 characters, e.g. 08ABCDE1234F1Z5)'];
    }
    if (gstin_checksum(substr($g, 0, 14)) !== $g[14]) {
        return ['ok' => false, 'message' => 'GSTIN check digit does not match — please re-check the number', 'stateCode' => substr($g, 0, 2)];
    }
    return ['ok' => true, 'stateCode' => substr($g, 0, 2)];
}

/* ---------------------------------------------------------------- units */

const DEFAULT_UNITS = [
    ['key' => 'sqft', 'label' => 'Sq Ft'], ['key' => 'sqm', 'label' => 'Sq M'], ['key' => 'slab', 'label' => 'Slab'],
    ['key' => 'nos', 'label' => 'Nos'], ['key' => 'rft', 'label' => 'Running Ft'],
];

/** "3300 × 1650 mm" / "3200x1600" / "126 x 63 in" → millimetres */
function parse_slab_size(?string $size): ?array
{
    if (!$size) return null;
    if (!preg_match('/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(mm|cm|m|in|inch|ft)?/iu', $size, $m)) return null;
    $factors = ['mm' => 1, 'cm' => 10, 'm' => 1000, 'in' => 25.4, 'inch' => 25.4, 'ft' => 304.8];
    $f = $factors[strtolower($m[3] ?? 'mm') ?: 'mm'] ?? 1;
    $a = (float)$m[1] * $f;
    $b = (float)$m[2] * $f;
    if (!$a || !$b) return null;
    return ['lengthMm' => max($a, $b), 'widthMm' => min($a, $b)];
}

/** Area of one slab in the given unit, or null when the unit is not an area. */
function slab_area(?string $size, string $unit): ?float
{
    $s = parse_slab_size($size);
    if (!$s) return null;
    $mm2 = $s['lengthMm'] * $s['widthMm'];
    if ($unit === 'sqft') return $mm2 / 92903.04;
    if ($unit === 'sqm') return $mm2 / 1e6;
    return null;
}

/* ---------------------------------------------------------------- numbering */

function format_doc_number(string $format, int $seq, string $dateIso, array $n): string
{
    $fy = financial_year($dateIso, (int)($n['fyStartMonth'] ?? 4) ?: 4);
    [$y, $m] = explode('-', $dateIso);
    $pad = max(1, min(10, (int)($n['padding'] ?? 1) ?: 1));
    $out = $format ?: '{SEQ}';
    $out = preg_replace('/\{SEQ\}/i', str_pad((string)$seq, $pad, '0', STR_PAD_LEFT), $out);
    $out = preg_replace('/\{FYYY\}/i', $fy['long'], $out);
    $out = preg_replace('/\{FY\}/i', $fy['short'], $out);
    $out = preg_replace('/\{YYYY\}/i', $y, $out);
    $out = preg_replace('/\{YY\}/i', substr($y, 2), $out);
    return preg_replace('/\{MM\}/i', $m, $out);
}

/** Counter bucket — the running number restarts whenever this key changes. */
function counter_key(string $type, string $dateIso, array $n): string
{
    $reset = $n['reset'] ?? 'fy';
    if ($reset === 'never') return $type;
    if ($reset === 'year') return $type . ':' . substr($dateIso, 0, 4);
    return $type . ':fy' . financial_year($dateIso, (int)($n['fyStartMonth'] ?? 4) ?: 4)['startYear'];
}

/* ---------------------------------------------------------------- status */

/** Adds the time-based states (Expired / Overdue) to the stored status. */
function display_status(string $type, string $status, ?string $validUntil, ?string $dueDate, string $today): string
{
    if ($type === 'proforma') {
        if (in_array($status, ['draft', 'sent', 'viewed'], true) && $validUntil && $validUntil < $today) return 'expired';
        return $status;
    }
    if (in_array($status, ['issued', 'partially_paid'], true) && $dueDate && $dueDate < $today) return 'overdue';
    return $status;
}

/* ---------------------------------------------------------------- default settings */

function default_settings(): array
{
    return [
        'company' => [
            'displayName' => 'ARTIZIA',
            'tagline' => 'Quartz Masterpieces',
            'legalName' => '',
            'address' => "Plot No. PA-008-020-023, Mahindra World City Jaipur,\nBhambhoriya, Sanganer, Jaipur — 302037, Rajasthan, India",
            'phone' => '+91 89528 15800',
            'whatsapp' => '+91 92160 57565',
            'email' => 'sales@artizia.co.in',
            'website' => 'artizia.co.in',
            'gstin' => '',
            'pan' => '',
            'state' => 'Rajasthan',
            'stateCode' => '08',
            'country' => 'India',
            'logo' => null,
            'signature' => null,
            'signatoryName' => '',
            'signatoryTitle' => 'Authorised Signatory',
            'proformaTitle' => 'Proforma Invoice',
            'invoiceTitle' => 'Tax Invoice',
        ],
        'bank' => ['accountName' => '', 'bankName' => '', 'accountNumber' => '', 'ifsc' => '', 'branch' => '', 'upi' => '', 'swift' => ''],
        'numbering' => ['proformaFormat' => 'PI/{FY}/{SEQ}', 'invoiceFormat' => 'INV/{FY}/{SEQ}', 'padding' => 4, 'reset' => 'fy', 'fyStartMonth' => 4],
        'tax' => [
            'rates' => [
                ['label' => 'GST 18%', 'rate' => 18], ['label' => 'GST 5%', 'rate' => 5],
                ['label' => 'GST 40%', 'rate' => 40], ['label' => 'Nil / Exempt', 'rate' => 0],
            ],
            'defaultRate' => 18,
            'defaultHsn' => '',
            'roundOff' => true,
        ],
        'defaults' => [
            'currency' => 'INR', 'unit' => 'sqft', 'proformaValidityDays' => 15, 'invoiceDueDays' => 0,
            'paymentTerms' => '', 'deliveryTerms' => '', 'proformaNotes' => '', 'invoiceNotes' => '',
            'proformaTerms' => '', 'invoiceTerms' => '', 'showShowcase' => true, 'showBank' => true, 'shareLinkDays' => 30,
        ],
        'units' => DEFAULT_UNITS,
    ];
}

/** Merge stored settings over defaults so new keys always exist. */
function merge_settings($stored): array
{
    $s = is_array($stored) ? $stored : [];
    $d = default_settings();
    $sec = fn ($k) => isset($s[$k]) && is_array($s[$k]) ? $s[$k] : [];
    $tax = array_merge($d['tax'], $sec('tax'));
    $tax['rates'] = !empty($s['tax']['rates']) && is_array($s['tax']['rates']) ? array_values($s['tax']['rates']) : $d['tax']['rates'];
    return [
        'company' => array_merge($d['company'], $sec('company')),
        'bank' => array_merge($d['bank'], $sec('bank')),
        'numbering' => array_merge($d['numbering'], $sec('numbering')),
        'tax' => $tax,
        'defaults' => array_merge($d['defaults'], $sec('defaults')),
        'units' => !empty($s['units']) && is_array($s['units']) ? array_values($s['units']) : $d['units'],
    ];
}

/* ---------------------------------------------------------------- CSV */

function js_string($v): string
{
    if ($v === null) return '';
    if (is_bool($v)) return $v ? 'true' : 'false';
    if (is_float($v)) return json_encode($v);
    return (string)$v;
}

function to_csv(array $rows): string
{
    $bom = "\xEF\xBB\xBF";
    if (!$rows) return $bom . "(no data)\r\n";
    $headers = array_keys($rows[0]);
    $esc = function ($v) {
        if ($v === null) return '';
        $s = js_string($v);
        if (preg_match('/^[=+\-@\t\r]/', $s) && !preg_match('/^-?\d+(\.\d+)?$/', $s)) $s = "'" . $s; // formula-injection guard
        return preg_match('/[",\r\n]/', $s) ? '"' . str_replace('"', '""', $s) . '"' : $s;
    };
    $head = implode(',', array_map(fn ($h) => $esc(preg_replace_callback('/\b\w/', fn ($m) => strtoupper($m[0]), str_replace('_', ' ', $h))), $headers));
    $lines = [$head];
    foreach ($rows as $r) $lines[] = implode(',', array_map(fn ($h) => $esc($r[$h] ?? null), $headers));
    return $bom . implode("\r\n", $lines) . "\r\n";
}

function send_csv(string $filename, array $rows): void
{
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    echo to_csv($rows);
}

function random_token(int $bytes): string
{
    return rtrim(strtr(base64_encode(random_bytes($bytes)), '+/', '-_'), '=');
}

/** The live tile-view link of a product: the room visualiser, else the 360° view (same as shared/qr.ts tileLink). */
function tile_link(?string $visualizer, ?string $view360): ?string
{
    $url = $visualizer ?: ($view360 ?: null);
    return $url && preg_match('#^https?://#i', $url) ? $url : null;
}
