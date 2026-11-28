<?php
/**
 * Port of shared/calc.ts — the invoice calculation engine. MUST give the same
 * results as the browser (tests/php-calc-parity.ts checks this on random input).
 * All arithmetic in integer paise; results in currency units.
 */

function calc_num($v): float
{
    if (is_int($v) || is_float($v)) return is_finite((float)$v) ? (float)$v : 0.0;
    if (is_string($v) && preg_match('/^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/', $v, $m)) {
        $f = (float)trim($m[0]);
        return is_finite($f) ? $f : 0.0;
    }
    return 0.0;
}

/** Round a (possibly fractional) paise value half-up, tolerating float noise. */
function round_p(float $p): int
{
    $fixed = round($p, 6);
    return $fixed < 0 ? -(int)floor(-$fixed + 0.5) : (int)floor($fixed + 0.5);
}

function to_paise($v): int { return round_p(calc_num($v) * 100); }
function to_units(int $p) { return $p / 100; }
function pct_of(int $basePaise, $percent): int { return round_p(($basePaise * calc_num($percent)) / 100); }

function split_tax(int $taxable, float $rate, string $treatment): array
{
    if ($treatment === 'none' || $rate <= 0 || $taxable === 0) return ['cgst' => 0, 'sgst' => 0, 'igst' => 0, 'tax' => 0];
    if ($treatment === 'intra') {
        $half = round_p(($taxable * $rate) / 200);
        return ['cgst' => $half, 'sgst' => $half, 'igst' => 0, 'tax' => $half * 2];
    }
    $igst = round_p(($taxable * $rate) / 100);
    return ['cgst' => 0, 'sgst' => 0, 'igst' => $igst, 'tax' => $igst];
}

/** Distribute $total paise across $weights pro-rata; parts always sum to $total. */
function allocate(int $total, array $weights): array
{
    $sum = array_sum($weights);
    if ($total === 0 || $sum <= 0) return array_fill(0, count($weights), 0);
    $raw = array_map(fn ($w) => ($total * $w) / $sum, $weights);
    $parts = array_map(fn ($r) => (int)floor($r), $raw);
    $rest = $total - array_sum($parts);
    $order = [];
    foreach ($raw as $i => $r) $order[] = ['i' => $i, 'frac' => $r - floor($r)];
    usort($order, fn ($a, $b) => ($b['frac'] <=> $a['frac']) ?: ($a['i'] <=> $b['i']));
    for ($k = 0; $rest > 0 && $k < count($order); $k++, $rest--) $parts[$order[$k]['i']] += 1;
    return $parts;
}

function calculate(array $input): array
{
    $treatment = $input['treatment'];

    // 1. line gross, line discount, net
    $base = [];
    foreach ($input['items'] as $it) {
        $qty = max(0, calc_num($it['quantity'] ?? 0));
        $rate = max(0, calc_num($it['rate'] ?? 0));
        $gross = round_p($qty * $rate * 100);
        if (($it['discountType'] ?? 'percent') === 'amount') $discount = min(max(0, to_paise($it['discountValue'] ?? 0)), $gross);
        else $discount = min(pct_of($gross, min(100, max(0, calc_num($it['discountValue'] ?? 0)))), $gross);
        $base[] = ['gross' => $gross, 'discount' => $discount, 'net' => $gross - $discount, 'taxRate' => max(0, calc_num($it['taxRate'] ?? 0))];
    }
    $grossTotal = array_sum(array_column($base, 'gross'));
    $lineDiscountTotal = array_sum(array_column($base, 'discount'));
    $subtotal = array_sum(array_column($base, 'net'));

    // 2. additional (document-level) discount, allocated pro-rata so GST is right per rate
    if (($input['additionalDiscountType'] ?? 'percent') === 'amount') $additional = min(max(0, to_paise($input['additionalDiscountValue'] ?? 0)), $subtotal);
    else $additional = min(pct_of($subtotal, min(100, max(0, calc_num($input['additionalDiscountValue'] ?? 0)))), $subtotal);
    $shares = allocate($additional, array_column($base, 'net'));

    // 3. taxable value and GST per line
    $lines = [];
    $lineP = [];
    foreach ($base as $i => $l) {
        $taxable = $l['net'] - $shares[$i];
        $t = split_tax($taxable, $l['taxRate'], $treatment);
        $lineP[] = ['rate' => $l['taxRate'], 'taxable' => $taxable] + $t;
        $lines[] = [
            'gross' => to_units($l['gross']),
            'discount' => to_units($l['discount']),
            'net' => to_units($l['net']),
            'extraDiscount' => to_units($shares[$i]),
            'taxable' => to_units($taxable),
            'taxRate' => $l['taxRate'],
            'cgst' => to_units($t['cgst']),
            'sgst' => to_units($t['sgst']),
            'igst' => to_units($t['igst']),
            'tax' => to_units($t['tax']),
            'total' => to_units($taxable + $t['tax']),
        ];
    }

    // 4. charges (freight, handling …)
    $chargeP = [];
    foreach (($input['charges'] ?? []) as $c) {
        $label = trim((string)($c['label'] ?? ''));
        if (calc_num($c['amount'] ?? 0) == 0 && $label === '') continue;
        $amount = max(0, to_paise($c['amount'] ?? 0));
        $taxableC = array_key_exists('taxRate', $c) && $c['taxRate'] !== null;
        $rate = $taxableC ? max(0, calc_num($c['taxRate'])) : 0.0;
        $t = $taxableC ? split_tax($amount, $rate, $treatment) : ['cgst' => 0, 'sgst' => 0, 'igst' => 0, 'tax' => 0];
        $chargeP[] = ['label' => ($c['label'] ?? '') ?: 'Charges', 'amount' => $amount, 'taxable' => $taxableC, 'rate' => $rate] + $t;
    }

    // 5. tax groups by rate
    $groups = [];
    $add = function (float $rate, int $taxable, array $t) use (&$groups) {
        $k = (string)$rate;
        if (!isset($groups[$k])) $groups[$k] = ['rate' => $rate, 'taxable' => 0, 'cgst' => 0, 'sgst' => 0, 'igst' => 0, 'tax' => 0];
        $groups[$k]['taxable'] += $taxable;
        $groups[$k]['cgst'] += $t['cgst'];
        $groups[$k]['sgst'] += $t['sgst'];
        $groups[$k]['igst'] += $t['igst'];
        $groups[$k]['tax'] += $t['tax'];
    };
    foreach ($lineP as $l) $add($l['rate'], $l['taxable'], $l);
    foreach ($chargeP as $c) if ($c['taxable']) $add($c['rate'], $c['amount'], $c);

    $itemsTaxable = $subtotal - $additional;
    $chargesTaxable = 0;
    $chargesUntaxed = 0;
    foreach ($chargeP as $c) { if ($c['taxable']) $chargesTaxable += $c['amount']; else $chargesUntaxed += $c['amount']; }
    $taxableTotal = $itemsTaxable + $chargesTaxable;
    $cgst = $sgst = $igst = 0;
    foreach ($groups as $g) { $cgst += $g['cgst']; $sgst += $g['sgst']; $igst += $g['igst']; }
    $taxTotal = $cgst + $sgst + $igst;

    $before = $taxableTotal + $taxTotal + $chargesUntaxed;
    $grand = !empty($input['roundOff']) ? round_p($before / 100) * 100 : $before;
    $advance = max(0, to_paise($input['advance'] ?? 0));

    $taxGroups = array_values(array_filter($groups, fn ($g) => $g['taxable'] !== 0 || $g['tax'] !== 0));
    usort($taxGroups, fn ($a, $b) => $a['rate'] <=> $b['rate']);

    return [
        'lines' => $lines,
        'charges' => array_map(fn ($c) => [
            'label' => $c['label'], 'amount' => to_units($c['amount']), 'taxable' => $c['taxable'], 'taxRate' => $c['rate'],
            'cgst' => to_units($c['cgst']), 'sgst' => to_units($c['sgst']), 'igst' => to_units($c['igst']), 'tax' => to_units($c['tax']),
        ], $chargeP),
        'grossTotal' => to_units($grossTotal),
        'lineDiscountTotal' => to_units($lineDiscountTotal),
        'subtotal' => to_units($subtotal),
        'additionalDiscount' => to_units($additional),
        'itemsTaxable' => to_units($itemsTaxable),
        'chargesTaxable' => to_units($chargesTaxable),
        'chargesUntaxed' => to_units($chargesUntaxed),
        'taxableTotal' => to_units($taxableTotal),
        'taxGroups' => array_map(fn ($g) => [
            'rate' => $g['rate'], 'taxable' => to_units($g['taxable']), 'cgst' => to_units($g['cgst']), 'sgst' => to_units($g['sgst']),
            'igst' => to_units($g['igst']), 'tax' => to_units($g['tax']),
        ], $taxGroups),
        'cgstTotal' => to_units($cgst),
        'sgstTotal' => to_units($sgst),
        'igstTotal' => to_units($igst),
        'taxTotal' => to_units($taxTotal),
        'totalBeforeRoundOff' => to_units($before),
        'roundOff' => to_units($grand - $before),
        'grandTotal' => to_units($grand),
        'advance' => to_units($advance),
        'balance' => to_units($grand - $advance),
    ];
}

/** Indian GST place-of-supply rule: same state as supplier → CGST+SGST, else IGST. */
function resolve_treatment(string $mode, ?string $companyStateCode, ?string $placeOfSupplyCode, ?string $country = null): string
{
    if (in_array($mode, ['intra', 'inter', 'none'], true)) return $mode;
    if ($country !== null && trim($country) !== '' && strtolower(trim($country)) !== 'india') return 'inter';
    $a = trim((string)$companyStateCode);
    $b = trim((string)$placeOfSupplyCode);
    if ($a === '' || $b === '') return 'intra';
    return $a === $b ? 'intra' : 'inter';
}

/** Totals for a document exactly as saved and printed (port of shared/docmodel.ts). */
function compute_document(array $doc, array $settings): array
{
    $client = $doc['client'] ?? [];
    $treatment = resolve_treatment((string)($doc['taxMode'] ?? 'auto'), $settings['company']['stateCode'] ?? null, $doc['placeOfSupplyCode'] ?? null, is_array($client) ? ($client['country'] ?? null) : null);
    $totals = calculate([
        'items' => array_map(fn ($i) => [
            'quantity' => $i['quantity'] ?? 0, 'rate' => $i['rate'] ?? 0, 'discountType' => $i['discountType'] ?? 'percent',
            'discountValue' => $i['discountValue'] ?? 0, 'taxRate' => $i['taxRate'] ?? 0,
        ], $doc['items'] ?? []),
        'additionalDiscountType' => $doc['additionalDiscountType'] ?? 'percent',
        'additionalDiscountValue' => $doc['additionalDiscountValue'] ?? 0,
        'charges' => $doc['charges'] ?? [],
        'treatment' => $treatment,
        'advance' => $doc['advanceAmount'] ?? 0,
        'roundOff' => !empty($doc['roundOff']),
    ]);
    return ['treatment' => $treatment, 'totals' => $totals];
}
