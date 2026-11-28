<?php

function row_to_client(array $r): array
{
    return [
        'id' => (int)$r['id'],
        'name' => $r['name'],
        'contactPerson' => $r['contact_person'],
        'phone' => $r['phone'],
        'email' => $r['email'],
        'billingAddress' => $r['billing_address'],
        'shippingAddress' => $r['shipping_address'],
        'shippingSame' => (bool)$r['shipping_same'],
        'gstin' => $r['gstin'],
        'state' => $r['state'],
        'stateCode' => $r['state_code'],
        'country' => $r['country'],
        'clientType' => $r['client_type'],
        'notes' => $r['notes'],
        'archived' => (bool)$r['archived'],
        'createdAt' => $r['created_at'],
        'updatedAt' => $r['updated_at'],
    ];
}

function normalise_client(array $c): array
{
    $g = validate_gstin($c['gstin']);
    if ($c['gstin'] && !$g['ok'] && empty($g['stateCode'])) throw bad_request($g['message'] ?? 'GSTIN looks wrong');
    // fill state ↔ code from each other (or from the GSTIN prefix)
    $state = $c['state'];
    $code = $c['stateCode'];
    if ($state && !$code) $code = state_by_name($state)['code'] ?? null;
    if ($code && !$state) $state = state_by_code($code)['name'] ?? null;
    if (!$state && !$code && !empty($g['stateCode'])) { $code = $g['stateCode']; $state = state_by_code($code)['name'] ?? null; }
    $c['state'] = $state;
    $c['stateCode'] = $code;
    if ($c['shippingSame']) $c['shippingAddress'] = null;
    return $c;
}

function client_params(array $c): array
{
    return [
        'name' => $c['name'], 'contact' => $c['contactPerson'], 'phone' => $c['phone'], 'email' => $c['email'], 'billing' => $c['billingAddress'],
        'shipping' => $c['shippingAddress'], 'same' => $c['shippingSame'], 'gstin' => $c['gstin'], 'state' => $c['state'], 'code' => $c['stateCode'],
        'country' => $c['country'], 'type' => $c['clientType'], 'notes' => $c['notes'],
    ];
}

route('GET', '/clients', function (Request $req) {
    require_auth($req);
    $q = trim((string)$req->q('q', ''));
    $type = trim((string)$req->q('type', ''));
    $where = ['c.archived = 0'];
    $p = [];
    if ($q !== '') { $where[] = '(c.name LIKE :q OR c.contact_person LIKE :q OR c.phone LIKE :q OR c.email LIKE :q OR c.gstin LIKE :q)'; $p['q'] = "%$q%"; }
    if ($type !== '') { $where[] = 'c.client_type = :type'; $p['type'] = $type; }
    $limit = min((int)$req->q('limit', 200) ?: 200, 1000);
    $rows = DB::all(
        "SELECT c.*,
           (SELECT COUNT(*) FROM documents d WHERE d.client_id = c.id) AS doc_count,
           (SELECT COALESCE(SUM(grand_total),0) FROM documents d WHERE d.client_id = c.id AND d.type = 'invoice' AND d.status NOT IN ('draft','cancelled')) AS invoiced,
           (SELECT COALESCE(SUM(grand_total - amount_paid),0) FROM documents d WHERE d.client_id = c.id AND d.type = 'invoice' AND d.status IN ('issued','partially_paid')) AS outstanding,
           (SELECT MAX(created_at) FROM documents d WHERE d.client_id = c.id) AS last_activity
         FROM clients c WHERE " . implode(' AND ', $where) . "
         ORDER BY COALESCE((SELECT MAX(created_at) FROM documents d WHERE d.client_id = c.id), c.updated_at) DESC
         LIMIT :limit",
        $p + ['limit' => $limit],
    );
    json_out(array_map(fn ($r) => row_to_client($r) + ['docCount' => (int)$r['doc_count'], 'invoiced' => $r['invoiced'], 'outstanding' => $r['outstanding'], 'lastActivity' => $r['last_activity']], $rows));
});

route('POST', '/clients', function (Request $req) {
    $user = require_auth($req);
    $c = normalise_client(parse_client($req->body));
    $id = DB::run(
        'INSERT INTO clients (name, contact_person, phone, email, billing_address, shipping_address, shipping_same, gstin, state, state_code, country, client_type, notes, created_by)
         VALUES (:name, :contact, :phone, :email, :billing, :shipping, :same, :gstin, :state, :code, :country, :type, :notes, :uid)',
        client_params($c) + ['uid' => $user['id']],
    )['id'];
    json_out(row_to_client(DB::get('SELECT * FROM clients WHERE id = ?', [$id])), 201);
});

route('PUT', '/clients/:id', function (Request $req) {
    require_auth($req);
    $id = $req->id();
    $c = normalise_client(parse_client($req->body));
    $r = DB::run(
        "UPDATE clients SET name=:name, contact_person=:contact, phone=:phone, email=:email, billing_address=:billing, shipping_address=:shipping,
           shipping_same=:same, gstin=:gstin, state=:state, state_code=:code, country=:country, client_type=:type, notes=:notes, updated_at=datetime('now')
         WHERE id=:id", client_params($c) + ['id' => $id]);
    if (!$r['changes']) throw not_found('Client not found');
    json_out(row_to_client(DB::get('SELECT * FROM clients WHERE id = ?', [$id])));
});

route('DELETE', '/clients/:id', function (Request $req) {
    require_admin($req);
    $id = $req->id();
    $n = (int)DB::value('SELECT COUNT(*) FROM documents WHERE client_id = ?', [$id]);
    if ($n) DB::run("UPDATE clients SET archived = 1, updated_at = datetime('now') WHERE id = ?", [$id]);
    else DB::run('DELETE FROM clients WHERE id = ?', [$id]);
    json_out(['ok' => true, 'archived' => $n > 0]);
});

/** Client profile: details, documents, products bought/quoted with last prices, totals. */
route('GET', '/clients/:id', function (Request $req) {
    require_auth($req);
    $id = $req->id();
    $row = DB::get('SELECT * FROM clients WHERE id = ?', [$id]);
    if (!$row) throw not_found('Client not found');
    $docs = list_documents(['clientId' => $id, 'limit' => 500])['rows'];
    $stats = DB::get(
        "SELECT
           COALESCE(SUM(CASE WHEN type='proforma' THEN grand_total END),0) AS quoted,
           COUNT(CASE WHEN type='proforma' THEN 1 END) AS proformas,
           COUNT(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN 1 END) AS invoices,
           COALESCE(SUM(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN grand_total END),0) AS invoiced,
           COALESCE(SUM(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN amount_paid END),0) AS received,
           COALESCE(SUM(CASE WHEN type='invoice' AND status IN ('issued','partially_paid') THEN grand_total - amount_paid END),0) AS outstanding,
           COUNT(CASE WHEN type='proforma' AND status = 'converted' THEN 1 END) AS converted
         FROM documents WHERE client_id = ?", [$id]);
    $products = DB::all(
        "SELECT i.product_id, i.name, i.code, i.collection, i.image_thumb, i.unit,
           COUNT(*) AS times, SUM(i.quantity) AS total_qty,
           SUM(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN i.quantity ELSE 0 END) AS ordered_qty,
           (SELECT i2.rate FROM document_items i2 JOIN documents d2 ON d2.id = i2.document_id
             WHERE d2.client_id = :id AND (i2.product_id = i.product_id OR (i.product_id IS NULL AND i2.name = i.name))
             ORDER BY d2.issue_date DESC, d2.id DESC LIMIT 1) AS last_rate,
           (SELECT i2.unit FROM document_items i2 JOIN documents d2 ON d2.id = i2.document_id
             WHERE d2.client_id = :id AND (i2.product_id = i.product_id OR (i.product_id IS NULL AND i2.name = i.name))
             ORDER BY d2.issue_date DESC, d2.id DESC LIMIT 1) AS last_unit,
           MAX(d.issue_date) AS last_date
         FROM document_items i JOIN documents d ON d.id = i.document_id
         WHERE d.client_id = :id
         GROUP BY COALESCE(i.product_id, 'c:' || i.name)
         ORDER BY last_date DESC", ['id' => $id]);
    json_out([
        'client' => row_to_client($row),
        'stats' => $stats,
        'documents' => $docs,
        'products' => array_map(fn ($p) => [
            'productId' => $p['product_id'], 'name' => $p['name'], 'code' => $p['code'], 'collection' => $p['collection'], 'imageThumb' => $p['image_thumb'],
            'times' => $p['times'], 'totalQty' => $p['total_qty'], 'orderedQty' => $p['ordered_qty'], 'lastRate' => $p['last_rate'], 'lastUnit' => $p['last_unit'], 'lastDate' => $p['last_date'],
        ], $products),
    ]);
});
