<?php
/* Input validation — PHP versions of the zod schemas in server/schemas.ts (same messages). */

final class V
{
    public static function fail(string $field, string $msg): HttpError
    {
        return new HttpError(400, $field !== '' ? "$field: $msg" : $msg);
    }

    /** optional string: trim, '' → null, cut to $max characters */
    public static function optStr($v, int $max = 2000): ?string
    {
        if ($v === null || is_array($v) || is_bool($v)) return null;
        $s = trim((string)$v);
        return $s === '' ? null : mb_substr($s, 0, $max);
    }

    public static function reqStr(array $o, string $k, string $field, int $min, int $max, string $minMsg = 'Required'): string
    {
        $v = $o[$k] ?? null;
        if ($v === null || is_array($v) || is_bool($v)) throw self::fail($field, $minMsg);
        $s = trim((string)$v);
        if (mb_strlen($s) < $min) throw self::fail($field, $minMsg);
        if (mb_strlen($s) > $max) throw self::fail($field, "Must be at most $max characters");
        return $s;
    }

    public static function num($v): float
    {
        if (is_int($v) || is_float($v)) return is_finite((float)$v) ? (float)$v : 0.0;
        if (is_string($v) && is_numeric(trim($v))) return (float)trim($v);
        if (is_string($v)) return calc_num($v);
        return 0.0;
    }

    public static function optNum($v): ?float
    {
        if ($v === null || $v === '' || is_array($v) || is_bool($v)) return null;
        if (is_int($v) || is_float($v)) return is_finite((float)$v) ? (float)$v : null;
        $s = trim((string)$v);
        if (!preg_match('/^\s*[+-]?(\d+\.?\d*|\.\d+)/', $s)) return null;
        return calc_num($s);
    }

    public static function bool($v): bool
    {
        return $v === true || $v === 1 || $v === '1' || $v === 'true';
    }

    public static function date($v, string $field): string
    {
        if (!is_iso_date($v)) throw self::fail($field, $v === null ? 'Required' : 'must be a date (YYYY-MM-DD)');
        return $v;
    }

    public static function optDate($v, string $field): ?string
    {
        if ($v === null || $v === '') return null;
        if (!is_iso_date($v)) throw self::fail($field, 'must be a date (YYYY-MM-DD)');
        return $v;
    }

    public static function enum($v, array $allowed, $default, string $field)
    {
        if ($v === null) return $default;
        if (!in_array($v, $allowed, true)) throw self::fail($field, "Invalid value. Expected '" . implode("' | '", $allowed) . "'");
        return $v;
    }

    /** positive integer or null */
    public static function idOrNull($v, string $field): ?int
    {
        if ($v === null) return null;
        if ((is_int($v) || (is_float($v) && floor($v) == $v)) && $v > 0) return (int)$v;
        throw self::fail($field, 'Expected a positive whole number');
    }

    public static function strList($v, string $field, int $maxItems, int $maxLen): array
    {
        if ($v === null) return [];
        if (!is_array($v)) throw self::fail($field, 'Expected a list');
        if (count($v) > $maxItems) throw self::fail($field, "At most $maxItems entries");
        $out = [];
        foreach (array_values($v) as $i => $s) {
            $t = is_scalar($s) ? trim((string)$s) : '';
            if ($t === '') throw self::fail("$field.$i", 'Must not be empty');
            if (mb_strlen($t) > $maxLen) throw self::fail("$field.$i", "Must be at most $maxLen characters");
            $out[] = $t;
        }
        return $out;
    }

    public static function obj($v): array
    {
        return is_array($v) && !array_is_list($v) ? $v : (is_array($v) && !$v ? [] : (is_array($v) ? $v : []));
    }
}

function parse_item(array $it, string $p): array
{
    $quantity = V::num($it['quantity'] ?? null);
    if (!($quantity >= 0 && $quantity < 1e9)) throw V::fail("$p.quantity", 'Quantity must be zero or more');
    $rate = V::num($it['rate'] ?? null);
    if (!($rate >= 0 && $rate < 1e10)) throw V::fail("$p.rate", 'Rate must be zero or more');
    $dval = V::num($it['discountValue'] ?? null);
    if ($dval < 0) throw V::fail("$p.discountValue", 'Discount cannot be negative');
    $tax = V::num($it['taxRate'] ?? null);
    if (!($tax >= 0 && $tax <= 100)) throw V::fail("$p.taxRate", 'Tax rate must be between 0 and 100');
    $unit = array_key_exists('unit', $it) && $it['unit'] !== null ? V::reqStr($it, 'unit', "$p.unit", 1, 30) : 'sqft';
    return [
        'productId' => V::idOrNull($it['productId'] ?? null, "$p.productId"),
        'isCustom' => V::bool($it['isCustom'] ?? null),
        'name' => V::reqStr($it, 'name', "$p.name", 1, 200, 'Product name is required'),
        'code' => V::optStr($it['code'] ?? null, 60),
        'collection' => V::optStr($it['collection'] ?? null, 80),
        'imageId' => V::idOrNull($it['imageId'] ?? null, "$p.imageId"),
        'size' => V::optStr($it['size'] ?? null, 80),
        'thickness' => V::optStr($it['thickness'] ?? null, 40),
        'finish' => V::optStr($it['finish'] ?? null, 60),
        'hsnCode' => V::optStr($it['hsnCode'] ?? null, 20),
        'quantity' => $quantity,
        'unit' => $unit,
        'slabs' => V::optNum($it['slabs'] ?? null),
        'rate' => $rate,
        'discountType' => V::enum($it['discountType'] ?? null, ['percent', 'amount'], 'percent', "$p.discountType"),
        'discountValue' => $dval,
        'taxRate' => $tax,
        'note' => V::optStr($it['note'] ?? null, 500),
    ];
}

function parse_doc_payload(array $b): array
{
    $cid = $b['clientId'] ?? null;
    if (!((is_int($cid) || (is_float($cid) && floor($cid) == $cid)) && $cid > 0)) throw V::fail('clientId', 'Please select a client');
    if (!array_key_exists('items', $b) || !is_array($b['items'])) throw V::fail('items', 'Required');
    if (count($b['items']) > 300) throw V::fail('items', 'Too many line items');
    $charges = $b['charges'] ?? [];
    if (!is_array($charges)) throw V::fail('charges', 'Expected a list');
    if (count($charges) > 20) throw V::fail('charges', 'At most 20 entries');
    $outCharges = [];
    foreach (array_values($charges) as $i => $c) {
        $c = is_array($c) ? $c : [];
        $amount = V::num($c['amount'] ?? null);
        if ($amount < 0) throw V::fail("charges.$i.amount", 'Charge cannot be negative');
        $label = $c['label'] ?? null;
        $outCharges[] = [
            'label' => $label === null ? 'Charges' : mb_substr(trim((string)$label), 0, 80),
            'amount' => $amount,
            'taxRate' => V::optNum($c['taxRate'] ?? null),
        ];
    }
    $adv = V::num($b['advanceAmount'] ?? null);
    if ($adv < 0) throw V::fail('advanceAmount', 'Advance cannot be negative');
    $adValue = V::num($b['additionalDiscountValue'] ?? null);
    if ($adValue < 0) throw V::fail('additionalDiscountValue', 'Discount cannot be negative');
    $currency = array_key_exists('currency', $b) && $b['currency'] !== null ? trim((string)$b['currency']) : 'INR';
    if (strlen($currency) !== 3) throw V::fail('currency', 'Must be exactly 3 characters');
    $items = [];
    foreach (array_values($b['items']) as $i => $it) $items[] = parse_item(is_array($it) ? $it : [], "items.$i");
    return [
        'clientId' => (int)$cid,
        'issueDate' => V::date($b['issueDate'] ?? null, 'issueDate'),
        'validUntil' => V::optDate($b['validUntil'] ?? null, 'validUntil'),
        'dueDate' => V::optDate($b['dueDate'] ?? null, 'dueDate'),
        'reference' => V::optStr($b['reference'] ?? null, 200),
        'placeOfSupply' => V::optStr($b['placeOfSupply'] ?? null, 80),
        'placeOfSupplyCode' => V::optStr($b['placeOfSupplyCode'] ?? null, 4),
        'taxMode' => V::enum($b['taxMode'] ?? null, ['auto', 'intra', 'inter', 'none'], 'auto', 'taxMode'),
        'currency' => $currency,
        'additionalDiscountType' => V::enum($b['additionalDiscountType'] ?? null, ['percent', 'amount'], 'percent', 'additionalDiscountType'),
        'additionalDiscountValue' => $adValue,
        'charges' => $outCharges,
        'advanceAmount' => $adv,
        'roundOff' => V::bool($b['roundOff'] ?? null),
        'paymentTerms' => V::optStr($b['paymentTerms'] ?? null, 2000),
        'deliveryTerms' => V::optStr($b['deliveryTerms'] ?? null, 2000),
        'notes' => V::optStr($b['notes'] ?? null, 4000),
        'terms' => V::optStr($b['terms'] ?? null, 8000),
        'internalNotes' => V::optStr($b['internalNotes'] ?? null, 4000),
        'showShowcase' => V::bool($b['showShowcase'] ?? null),
        'showBank' => V::bool($b['showBank'] ?? null),
        'salespersonId' => V::idOrNull($b['salespersonId'] ?? null, 'salespersonId'),
        'items' => $items,
    ];
}

function parse_client(array $b): array
{
    $email = V::optStr($b['email'] ?? null, 160);
    if ($email && !preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/', $email)) throw V::fail('email', 'E-mail address looks wrong');
    $gstin = V::optStr($b['gstin'] ?? null, 15);
    return [
        'name' => V::reqStr($b, 'name', 'name', 1, 200, 'Client / company name is required'),
        'contactPerson' => V::optStr($b['contactPerson'] ?? null, 120),
        'phone' => V::optStr($b['phone'] ?? null, 40),
        'email' => $email,
        'billingAddress' => V::optStr($b['billingAddress'] ?? null, 1000),
        'shippingAddress' => V::optStr($b['shippingAddress'] ?? null, 1000),
        'shippingSame' => V::bool($b['shippingSame'] ?? null),
        'gstin' => $gstin ? preg_replace('/\s/', '', strtoupper($gstin)) : null,
        'state' => V::optStr($b['state'] ?? null, 80),
        'stateCode' => V::optStr($b['stateCode'] ?? null, 4),
        'country' => V::optStr($b['country'] ?? null, 80) ?: 'India',
        'clientType' => V::optStr($b['clientType'] ?? null, 60),
        'notes' => V::optStr($b['notes'] ?? null, 4000),
    ];
}

function parse_payment(array $b): array
{
    $amount = V::num($b['amount'] ?? null);
    if (!($amount > 0)) throw V::fail('amount', 'Amount must be more than zero');
    return [
        'date' => V::date($b['date'] ?? null, 'date'),
        'amount' => $amount,
        'method' => V::optStr($b['method'] ?? null, 60),
        'reference' => V::optStr($b['reference'] ?? null, 120),
        'note' => V::optStr($b['note'] ?? null, 500),
    ];
}

function parse_product(array $b): array
{
    foreach (['visualizerUrl', 'view360Url'] as $k) {
        $u = V::optStr($b[$k] ?? null, 500);
        if ($u && !preg_match('#^https?://#i', $u)) throw V::fail($k, 'Link must start with http:// or https://');
    }
    return [
        'name' => V::reqStr($b, 'name', 'name', 1, 120, 'Product name is required'),
        'code' => V::optStr($b['code'] ?? null, 40),
        'collectionId' => V::idOrNull($b['collectionId'] ?? null, 'collectionId'),
        'description' => V::optStr($b['description'] ?? null, 2000),
        'vein' => V::optStr($b['vein'] ?? null, 80),
        'grain' => V::optStr($b['grain'] ?? null, 80),
        'finishes' => V::strList($b['finishes'] ?? null, 'finishes', 10, 40),
        'thicknesses' => V::strList($b['thicknesses'] ?? null, 'thicknesses', 10, 20),
        'slabSize' => V::optStr($b['slabSize'] ?? null, 60),
        'colourFamily' => V::optStr($b['colourFamily'] ?? null, 40),
        'applications' => V::strList($b['applications'] ?? null, 'applications', 20, 60),
        'hsnCode' => V::optStr($b['hsnCode'] ?? null, 20),
        'defaultPrice' => V::optNum($b['defaultPrice'] ?? null),
        'defaultUnit' => V::optStr($b['defaultUnit'] ?? null, 30),
        'availability' => V::enum($b['availability'] ?? null, ['available', 'limited', 'on_order', 'out_of_stock', 'discontinued'], 'available', 'availability'),
        'active' => V::bool($b['active'] ?? null),
        'visualizerUrl' => V::optStr($b['visualizerUrl'] ?? null, 500),
        'view360Url' => V::optStr($b['view360Url'] ?? null, 500),
        'syncEnabled' => V::bool($b['syncEnabled'] ?? null),
        'sortOrder' => V::num($b['sortOrder'] ?? null),
    ];
}
