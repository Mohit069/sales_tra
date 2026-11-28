<?php

route('GET', '/settings', function (Request $req) {
    require_auth($req);
    json_out(['settings' => get_settings(), 'numbering' => ['proforma' => peek_next_number('proforma'), 'invoice' => peek_next_number('invoice')]]);
});

route('PUT', '/settings', function (Request $req) {
    require_admin($req);
    $b = $req->body;
    $cur = get_settings();
    $sec = fn ($k) => isset($b[$k]) && is_array($b[$k]) ? $b[$k] : [];
    $next = merge_settings([
        'company' => array_merge($cur['company'], $sec('company'), ['logo' => $cur['company']['logo'], 'signature' => $cur['company']['signature']]),
        'bank' => array_merge($cur['bank'], $sec('bank')),
        'numbering' => array_merge($cur['numbering'], $sec('numbering')),
        'tax' => array_merge($cur['tax'], $sec('tax')),
        'defaults' => array_merge($cur['defaults'], $sec('defaults')),
        'units' => isset($b['units']) && is_array($b['units']) ? $b['units'] : $cur['units'],
    ]);
    // tax rates and units
    if (!is_array($next['tax']['rates']) || !count($next['tax']['rates'])) throw bad_request('Keep at least one tax rate');
    foreach ($next['tax']['rates'] as $i => $r) {
        $label = trim((string)($r['label'] ?? ''));
        $rate = $r['rate'] ?? null;
        if ($label === '' || mb_strlen($label) > 40) throw V::fail("$i.label", 'Enter a label (up to 40 characters)');
        if (!is_numeric($rate) || $rate < 0 || $rate > 100) throw V::fail("$i.rate", 'Rate must be between 0 and 100');
        $next['tax']['rates'][$i] = ['label' => $label, 'rate' => $rate + 0];
    }
    if (!is_array($next['units']) || !count($next['units'])) throw bad_request('Keep at least one unit');
    foreach ($next['units'] as $i => $u) {
        $key = trim((string)($u['key'] ?? ''));
        $label = trim((string)($u['label'] ?? ''));
        if ($key === '' || mb_strlen($key) > 20 || $label === '' || mb_strlen($label) > 30) throw V::fail((string)$i, 'Each unit needs a key and a label');
        $next['units'][$i] = ['key' => $key, 'label' => $label];
    }
    if (!preg_match('/\{SEQ\}/i', (string)$next['numbering']['proformaFormat']) || !preg_match('/\{SEQ\}/i', (string)$next['numbering']['invoiceFormat'])) {
        throw bad_request('Number formats must contain {SEQ}');
    }
    if (!in_array($next['numbering']['reset'], ['fy', 'year', 'never'], true)) throw bad_request('Invalid numbering reset option');
    $next['numbering']['padding'] = max(1, min(8, (int)round((float)($next['numbering']['padding'] ?: 4)) ?: 4));
    foreach (['proformaValidityDays', 'invoiceDueDays', 'shareLinkDays'] as $k) $next['defaults'][$k] = max(0, (int)round((float)($next['defaults'][$k] ?: 0)));
    $next['tax']['defaultRate'] = is_numeric($next['tax']['defaultRate']) ? $next['tax']['defaultRate'] + 0 : 0;
    $next['company']['gstin'] = preg_replace('/\s/', '', strtoupper((string)($next['company']['gstin'] ?? '')));
    json_out(['settings' => save_settings($next)]);
});

route('POST', '/settings/numbering', function (Request $req) {
    require_admin($req);
    $type = V::enum($req->b('type'), ['proforma', 'invoice'], null, 'type');
    $next = $req->b('next');
    if (!is_numeric($next) || (int)$next != $next || (int)$next < 1) throw V::fail('next', 'Must be a whole number of 1 or more');
    json_out(set_next_number($type, (int)$next));
});

route('POST', '/settings/brand/:kind', function (Request $req) {
    require_admin($req);
    $kind = $req->params['kind'];
    if ($kind !== 'logo' && $kind !== 'signature') throw bad_request('Unknown image type');
    $s = get_settings();
    if (($req->b('remove')) === '1') {
        $s['company'][$kind] = null;
    } else {
        $files = uploaded_files('file');
        if (!$files) throw bad_request('Choose an image file');
        if (!preg_match('#^image/(png|jpe?g|webp)$#', $files[0]['mime'])) throw bad_request('Use a PNG, JPG or WebP image');
        $s['company'][$kind] = process_brand_image($files[0]['data'], $kind);
    }
    json_out(['settings' => save_settings($s)]);
});
