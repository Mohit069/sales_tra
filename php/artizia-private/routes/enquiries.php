<?php
/* Public client page (no sign-in) and the staff "Client requests" inbox. */

route('GET', '/portal/catalogue', function (Request $req) {
    $s = get_settings();
    $products = array_map(fn ($p) => [
        'id' => $p['id'], 'name' => $p['name'], 'code' => $p['code'], 'collection' => $p['collection'], 'colourFamily' => $p['colourFamily'],
        'description' => $p['description'], 'vein' => $p['vein'], 'finishes' => $p['finishes'], 'thicknesses' => $p['thicknesses'], 'slabSize' => $p['slabSize'],
        'availability' => $p['availability'], 'applications' => $p['applications'], 'visualizerUrl' => $p['visualizerUrl'], 'view360Url' => $p['view360Url'],
        'images' => array_map(fn ($i) => ['id' => $i['id'], 'role' => $i['role'], 'large' => $i['large'], 'thumb' => $i['thumb'], 'swatch' => $i['swatch'], 'original' => $i['original']], $p['images']),
    ], load_products('p.archived = 0 AND p.active = 1'));
    $collections = DB::all('SELECT c.name, c.description FROM collections c
        WHERE EXISTS (SELECT 1 FROM products p WHERE p.collection_id = c.id AND p.archived = 0 AND p.active = 1) ORDER BY c.sort_order, c.name');
    header('Cache-Control: public, max-age=300');
    $c = $s['company'];
    json_out([
        'company' => [
            'displayName' => $c['displayName'], 'tagline' => $c['tagline'], 'legalName' => $c['legalName'], 'address' => $c['address'],
            'phone' => $c['phone'], 'whatsapp' => $c['whatsapp'], 'email' => $c['email'], 'website' => $c['website'], 'logo' => $c['logo'],
        ],
        'collections' => $collections,
        'products' => $products,
    ]);
});

route('POST', '/portal/enquiries', function (Request $req) {
    $b = $req->body;
    $name = V::reqStr($b, 'name', 'name', 2, 120, 'Please enter your name');
    $phone = trim((string)($b['phone'] ?? ''));
    if (mb_strlen($phone) > 30 || strlen(preg_replace('/\D/', '', $phone)) < 10) throw V::fail('phone', 'Please enter a valid mobile number');
    $email = V::optStr($b['email'] ?? null, 160);
    if ($email && !preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/', $email)) throw V::fail('email', 'E-mail address looks wrong');
    $reference = V::optStr($b['reference'] ?? null, 160);
    $spName = V::optStr($b['salespersonName'] ?? null, 120);
    $spPhone = V::optStr($b['salespersonPhone'] ?? null, 30);
    if ($spPhone && strlen(preg_replace('/\D/', '', $spPhone)) < 10) throw V::fail('salespersonPhone', 'Salesperson contact number looks incomplete');
    // a salesperson needs both a name and a number, so the client's follow-ups can go to them
    if ($spName && !$spPhone) throw V::fail('salespersonPhone', 'Please enter the salesperson’s contact number');
    if ($spPhone && mb_strlen((string)$spName) < 2) throw V::fail('salespersonName', 'Please enter the salesperson’s name');
    $rawItems = $b['items'] ?? [];
    if (!is_array($rawItems)) throw V::fail('items', 'Expected a list');
    if (count($rawItems) > 40) throw V::fail('items', 'At most 40 surfaces');
    if (!empty($b['website'])) { json_out(['ref' => 'ENQ-0000'], 201); return; } // honeypot: silently drop bots

    $key = 'enquiry:' . $req->ip();
    if (throttle_wait($key, 6, 15 * 60)) throw new HttpError(429, 'Too many requests from this device. Please call or WhatsApp us instead.');
    throttle_hit($key);

    $items = [];
    foreach (array_values($rawItems) as $i => $it) {
        $pid = is_array($it) ? ($it['productId'] ?? null) : null;
        if (!is_int($pid) || $pid <= 0) throw V::fail("items.$i.productId", 'Expected a product');
        $p = load_products('p.id = :id AND p.archived = 0', ['id' => $pid])[0] ?? null;
        if (!$p) throw bad_request('One of the selected surfaces is no longer available — please refresh the page');
        $img = null;
        foreach ($p['images'] as $im) if ($im['role'] === 'closeup') { $img = $im; break; }
        $img = $img ?? ($p['images'][0] ?? null);
        $thickness = is_string($it['thickness'] ?? null) ? trim($it['thickness']) : null;
        $slabs = V::optNum($it['slabs'] ?? null);
        $items[] = [
            'productId' => $p['id'], 'name' => $p['name'], 'code' => $p['code'], 'collection' => $p['collection'],
            'thickness' => $thickness && in_array($thickness, $p['thicknesses'], true) ? $thickness : ($p['thicknesses'][0] ?? null),
            'finish' => $p['finishes'][0] ?? null, 'slabs' => $slabs && $slabs > 0 ? round_to(min($slabs, 10000), 2) : null, 'image' => $img['swatch'] ?? null,
        ];
    }
    $stateName = V::optStr($b['state'] ?? null, 80);
    $st = state_by_name($stateName);
    $ref = DB::tx(function () use ($req, $b, $name, $phone, $email, $items, $stateName, $st, $reference, $spName, $spPhone) {
        $seq = counter_next('enquiry');
        $ref = 'ENQ-' . str_pad((string)$seq, 4, '0', STR_PAD_LEFT);
        DB::run(
            'INSERT INTO enquiries (ref, name, phone, email, company, city, state, state_code, client_type, message, reference, salesperson_name, salesperson_phone, items, user_agent)
             VALUES (:ref, :name, :phone, :email, :company, :city, :state, :code, :type, :message, :reference, :spName, :spPhone, :items, :ua)',
            [
                'ref' => $ref, 'name' => $name, 'phone' => $phone, 'email' => $email, 'company' => V::optStr($b['company'] ?? null, 160),
                'city' => V::optStr($b['city'] ?? null, 80), 'state' => $st['name'] ?? $stateName, 'code' => $st['code'] ?? null,
                'type' => V::optStr($b['clientType'] ?? null, 60), 'message' => V::optStr($b['message'] ?? null, 2000),
                'reference' => $reference, 'spName' => $spName, 'spPhone' => $spPhone,
                'items' => json_encode_app($items), 'ua' => mb_substr((string)$req->header('user-agent'), 0, 250),
            ],
        );
        return $ref;
    });
    json_out(['ref' => $ref], 201);
});

/* ---------------- staff side ---------------- */

/** Slab size and live tile-view link of every product, to complete request lines (they keep only what the client chose). */
function product_extras(): array
{
    $out = [];
    foreach (DB::all('SELECT id, slab_size, visualizer_url, view360_url FROM products') as $p) {
        $out[(int)$p['id']] = ['size' => $p['slab_size'], 'tileUrl' => tile_link($p['visualizer_url'], $p['view360_url'])];
    }
    return $out;
}

function row_to_enquiry(array $r, ?array $extras = null): array
{
    $extras = $extras ?? product_extras();
    $items = array_map(function ($it) use ($extras) {
        $x = $extras[(int)($it['productId'] ?? 0)] ?? null;
        return ['size' => $x['size'] ?? null, 'tileUrl' => $x['tileUrl'] ?? null] + $it;
    }, json_col($r['items'], []));
    return [
        'id' => (int)$r['id'], 'ref' => $r['ref'], 'name' => $r['name'], 'phone' => $r['phone'], 'email' => $r['email'], 'company' => $r['company'],
        'city' => $r['city'], 'state' => $r['state'], 'clientType' => $r['client_type'], 'message' => $r['message'],
        'reference' => $r['reference'] ?? null, 'salespersonName' => $r['salesperson_name'] ?? null, 'salespersonPhone' => $r['salesperson_phone'] ?? null,
        'items' => $items,
        'status' => $r['status'], 'clientId' => $r['client_id'], 'documentId' => $r['document_id'], 'documentNumber' => $r['document_number'] ?? null,
        'handledBy' => $r['handled_by_name'] ?? null, 'staffNote' => $r['staff_note'], 'createdAt' => $r['created_at'], 'updatedAt' => $r['updated_at'],
    ];
}

const ENQUIRY_SELECT = 'SELECT e.*, d.number AS document_number, u.name AS handled_by_name FROM enquiries e
  LEFT JOIN documents d ON d.id = e.document_id LEFT JOIN users u ON u.id = e.handled_by';

route('GET', '/enquiries/count', function (Request $req) {
    require_auth($req);
    json_out(['new' => (int)DB::value("SELECT COUNT(*) FROM enquiries WHERE status = 'new'")]);
});

route('GET', '/enquiries', function (Request $req) {
    require_auth($req);
    $status = (string)$req->q('status', '');
    $q = trim((string)$req->q('q', ''));
    $where = ['1=1'];
    $p = [];
    if ($status !== '' && $status !== 'all') { $where[] = 'e.status = :status'; $p['status'] = $status; }
    if ($q !== '') {
        $where[] = '(e.name LIKE :q OR e.phone LIKE :q OR e.company LIKE :q OR e.ref LIKE :q OR e.city LIKE :q OR e.items LIKE :q OR e.reference LIKE :q OR e.salesperson_name LIKE :q)';
        $p['q'] = "%$q%";
    }
    $extras = product_extras();
    json_out(array_map(fn ($r) => row_to_enquiry($r, $extras), DB::all(ENQUIRY_SELECT . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY e.id DESC LIMIT 500', $p)));
});

route('POST', '/enquiries/:id/status', function (Request $req) {
    $user = require_auth($req);
    $id = $req->id();
    $status = V::enum($req->b('status'), ['new', 'contacted', 'quoted', 'closed'], null, 'status');
    $note = $req->b('note');
    $r = DB::run("UPDATE enquiries SET status = ?, staff_note = COALESCE(?, staff_note), handled_by = ?, updated_at = datetime('now') WHERE id = ?",
        [$status, is_string($note) ? mb_substr($note, 0, 1000) : null, $user['id'], $id]);
    if (!$r['changes']) throw not_found('Enquiry not found');
    json_out(row_to_enquiry(DB::get(ENQUIRY_SELECT . ' WHERE e.id = ?', [$id])));
});

/** Turn a client's request into a client record + Proforma Invoice draft in one click. */
route('POST', '/enquiries/:id/convert', function (Request $req) {
    $user = require_auth($req);
    $id = $req->id();
    $docId = DB::tx(function () use ($id, $user) {
        $e = DB::get('SELECT * FROM enquiries WHERE id = ?', [$id]);
        if (!$e) throw not_found('Enquiry not found');
        if ($e['document_id'] && DB::get('SELECT 1 FROM documents WHERE id = ?', [$e['document_id']])) {
            throw conflict('A Proforma Invoice already exists for this request', ['documentId' => (int)$e['document_id']]);
        }
        // find the client by mobile number, or create them
        $clientId = $e['client_id'] ? (int)$e['client_id'] : null;
        if (!$clientId) {
            $digits = substr(preg_replace('/\D/', '', (string)$e['phone']), -10);
            foreach (DB::all('SELECT id, phone FROM clients WHERE archived = 0 AND phone IS NOT NULL') as $c) {
                if (substr(preg_replace('/\D/', '', (string)$c['phone']), -10) === $digits) { $clientId = (int)$c['id']; break; }
            }
            if (!$clientId) {
                $clientId = DB::run(
                    "INSERT INTO clients (name, contact_person, phone, email, billing_address, shipping_same, state, state_code, country, client_type, notes, created_by)
                     VALUES (:name, :contact, :phone, :email, :addr, 1, :state, :code, 'India', :type, :notes, :uid)",
                    [
                        'name' => $e['company'] ?: $e['name'], 'contact' => $e['company'] ? $e['name'] : null, 'phone' => $e['phone'], 'email' => $e['email'],
                        'addr' => $e['city'], 'state' => $e['state'], 'code' => $e['state_code'] ?? ($e['state'] ? (state_by_name($e['state'])['code'] ?? null) : null),
                        'type' => $e['client_type'], 'uid' => $user['id'],
                        'notes' => 'From online request ' . $e['ref'] . ($e['message'] ? ': ' . $e['message'] : '') . ($e['reference'] ? "\nReference: " . $e['reference'] : ''),
                    ],
                )['id'];
            }
        }
        $s = get_settings();
        $items = [];
        foreach (json_col($e['items'], []) as $it) {
            $p = load_products('p.id = :id', ['id' => (int)$it['productId']])[0] ?? null;
            $unit = ($p['defaultUnit'] ?? null) ?: ($s['defaults']['unit'] ?: 'sqft');
            $area = slab_area($p['slabSize'] ?? null, $unit);
            $slabs = $it['slabs'] ?: 1;
            $items[] = [
                'productId' => $p ? $p['id'] : null, 'isCustom' => !$p, 'name' => $it['name'], 'code' => $it['code'] ?? null, 'collection' => $it['collection'] ?? null,
                'imageId' => null, 'size' => $p['slabSize'] ?? null, 'thickness' => $it['thickness'] ?? null, 'finish' => $it['finish'] ?? null,
                'hsnCode' => ($p['hsnCode'] ?? null) ?: ($s['tax']['defaultHsn'] ?: null),
                'quantity' => $area ? round_to($slabs * $area, 2) : $slabs, 'unit' => $area ? $unit : 'slab', 'slabs' => $area ? $slabs : null,
                'rate' => $p['defaultPrice'] ?? 0, 'discountType' => 'percent', 'discountValue' => 0, 'taxRate' => $s['tax']['defaultRate'], 'note' => null,
            ];
        }
        $today = today_iso();
        // the salesperson on the request, if they have a staff account (same mobile, else same name); otherwise whoever converts it
        $spName = mb_strtolower(trim((string)($e['salesperson_name'] ?? '')));
        $spDigits = substr(preg_replace('/\D/', '', (string)($e['salesperson_phone'] ?? '')), -10);
        $byPhone = null;
        $byName = null;
        foreach (DB::all('SELECT id, name, phone FROM users WHERE active = 1') as $u) {
            if (!$byPhone && strlen($spDigits) === 10 && substr(preg_replace('/\D/', '', (string)$u['phone']), -10) === $spDigits) $byPhone = (int)$u['id'];
            if (!$byName && $spName !== '' && mb_strtolower(trim($u['name'])) === $spName) $byName = (int)$u['id'];
        }
        $spId = $byPhone ?? $byName ?? $user['id'];
        $internal = implode("\n", array_filter([
            $e['message'] ? 'Client’s message: ' . $e['message'] : null,
            ($e['salesperson_name'] || $e['salesperson_phone']) ? 'Salesperson on the request: ' . implode(' · ', array_filter([$e['salesperson_name'], $e['salesperson_phone']])) : null,
        ]));
        $payload = parse_doc_payload([
            'clientId' => $clientId, 'issueDate' => $today, 'validUntil' => add_days_iso($today, (int)($s['defaults']['proformaValidityDays'] ?: 15)), 'dueDate' => null,
            'reference' => mb_substr(implode(' · ', array_filter([$e['reference'], 'Online request ' . $e['ref'], $e['city']])), 0, 200),
            'placeOfSupply' => null, 'placeOfSupplyCode' => null, 'taxMode' => 'auto', 'currency' => $s['defaults']['currency'] ?: 'INR',
            'additionalDiscountType' => 'percent', 'additionalDiscountValue' => 0, 'charges' => [], 'advanceAmount' => 0, 'roundOff' => $s['tax']['roundOff'],
            'paymentTerms' => $s['defaults']['paymentTerms'] ?: null, 'deliveryTerms' => $s['defaults']['deliveryTerms'] ?: null, 'notes' => $s['defaults']['proformaNotes'] ?: null,
            'terms' => $s['defaults']['proformaTerms'] ?: null, 'internalNotes' => $internal !== '' ? $internal : null,
            'showShowcase' => $s['defaults']['showShowcase'], 'showBank' => $s['defaults']['showBank'], 'salespersonId' => $spId, 'items' => $items,
        ]);
        if (!$payload['items']) {
            // no surfaces chosen: start the PI with one editable line so it can be saved
            $payload['items'][] = parse_item(['name' => 'Surface to be selected', 'isCustom' => true, 'quantity' => 0, 'unit' => $s['defaults']['unit'] ?: 'sqft', 'rate' => 0, 'taxRate' => $s['tax']['defaultRate']], 'items.0');
        }
        $newId = create_document('proforma', $payload, $user);
        log_event($newId, 'created', 'Created from online request ' . $e['ref'], $user['id']);
        DB::run("UPDATE enquiries SET status = 'quoted', client_id = ?, document_id = ?, handled_by = ?, updated_at = datetime('now') WHERE id = ?", [$clientId, $newId, $user['id'], $id]);
        return $newId;
    });
    json_out(['documentId' => $docId], 201);
});
