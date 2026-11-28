<?php
/* Port of server/services/documents.ts — Proforma Invoices, Final Invoices, payments, share links. */

function log_event(int $documentId, string $type, string $message, ?int $userId = null): void
{
    DB::run('INSERT INTO document_events (document_id, type, message, user_id) VALUES (?, ?, ?, ?)', [$documentId, $type, $message, $userId]);
}

function doc_label(string $type): string
{
    return $type === 'proforma' ? 'Proforma Invoice' : 'Final Invoice';
}

/** Next number in the configured format; skips any number already taken. Call inside DB::tx. */
function next_number(string $type, string $dateIso): string
{
    $n = get_settings()['numbering'];
    $key = counter_key($type, $dateIso, $n);
    $format = $type === 'proforma' ? $n['proformaFormat'] : $n['invoiceFormat'];
    for ($guard = 0; $guard < 10000; $guard++) {
        $seq = counter_next($key);
        $number = format_doc_number((string)$format, $seq, $dateIso, $n);
        if (!DB::get('SELECT 1 FROM documents WHERE number = ?', [$number])) return $number;
    }
    throw conflict('Could not allocate a document number — check the numbering settings');
}

function peek_next_number(string $type, ?string $dateIso = null): array
{
    $dateIso = $dateIso ?: today_iso();
    $n = get_settings()['numbering'];
    $key = counter_key($type, $dateIso, $n);
    $current = (int)(DB::value('SELECT value FROM counters WHERE key = ?', [$key]) ?? 0);
    return ['key' => $key, 'next' => $current + 1, 'preview' => format_doc_number((string)($type === 'proforma' ? $n['proformaFormat'] : $n['invoiceFormat']), $current + 1, $dateIso, $n)];
}

function set_next_number(string $type, int $next, ?string $dateIso = null): array
{
    $dateIso = $dateIso ?: today_iso();
    if ($next < 1) throw bad_request('Next number must be 1 or more');
    counter_set(counter_key($type, $dateIso, get_settings()['numbering']), $next - 1);
    return peek_next_number($type, $dateIso);
}

function client_snapshot(int $clientId): array
{
    $c = DB::get('SELECT * FROM clients WHERE id = ?', [$clientId]);
    if (!$c) throw bad_request('The selected client no longer exists');
    return [
        'name' => $c['name'],
        'contactPerson' => $c['contact_person'],
        'phone' => $c['phone'],
        'email' => $c['email'],
        'billingAddress' => $c['billing_address'],
        'shippingAddress' => $c['shipping_same'] ? $c['billing_address'] : $c['shipping_address'],
        'gstin' => $c['gstin'],
        'state' => $c['state'],
        'stateCode' => $c['state_code'],
        'country' => $c['country'],
    ];
}

/** Image paths come from the database only — never from the browser. */
function resolve_item_images(array $item): array
{
    $main = null;
    if ($item['imageId']) $main = DB::get('SELECT * FROM product_images WHERE id = ?', [$item['imageId']]);
    if ($main && $item['productId'] && (int)$main['product_id'] !== (int)$item['productId']) $main = null;
    if (!$main && $item['productId']) {
        $main = DB::get("SELECT * FROM product_images WHERE product_id = ? AND deleted = 0
            ORDER BY CASE role WHEN 'closeup' THEN 0 WHEN 'slab' THEN 1 ELSE 2 END, sort_order, id LIMIT 1", [$item['productId']]);
    }
    $slab = null;
    if ($item['productId']) {
        $slab = DB::get("SELECT * FROM product_images WHERE product_id = ? AND deleted = 0
            ORDER BY CASE role WHEN 'slab' THEN 0 WHEN 'closeup' THEN 1 ELSE 2 END, sort_order, id LIMIT 1", [$item['productId']]);
    }
    return [
        'imageId' => $main['id'] ?? null,
        'imageThumb' => $main['thumb'] ?? null,
        'imageSwatch' => $main['swatch'] ?? null,
        'imagePrint' => ($slab ?? $main)['print'] ?? null,
    ];
}

function write_items(int $documentId, array $payload, array $totals): void
{
    $s = get_settings();
    DB::run('DELETE FROM document_items WHERE document_id = ?', [$documentId]);
    foreach ($payload['items'] as $i => $it) {
        $img = resolve_item_images($it);
        $t = $totals['lines'][$i];
        DB::run(
            'INSERT INTO document_items (document_id, position, product_id, is_custom, name, code, collection, image_id, image_thumb, image_swatch,
               image_print, size, thickness, finish, hsn_code, quantity, unit, slabs, rate, discount_type, discount_value, tax_rate, note,
               gross, discount, net, taxable, tax, total)
             VALUES (:doc, :pos, :pid, :custom, :name, :code, :coll, :imgId, :thumb, :swatch, :print, :size, :thick, :finish, :hsn, :qty, :unit,
               :slabs, :rate, :dtype, :dval, :tax, :note, :gross, :discount, :net, :taxable, :taxAmt, :total)',
            [
                'doc' => $documentId, 'pos' => $i, 'pid' => $it['productId'], 'custom' => $it['isCustom'] || !$it['productId'], 'name' => $it['name'],
                'code' => $it['code'], 'coll' => $it['collection'], 'imgId' => $img['imageId'], 'thumb' => $img['imageThumb'], 'swatch' => $img['imageSwatch'],
                'print' => $img['imagePrint'], 'size' => $it['size'], 'thick' => $it['thickness'], 'finish' => $it['finish'],
                'hsn' => $it['hsnCode'] ?? ($s['tax']['defaultHsn'] ?? null), 'qty' => $it['quantity'], 'unit' => $it['unit'], 'slabs' => $it['slabs'],
                'rate' => $it['rate'], 'dtype' => $it['discountType'], 'dval' => $it['discountValue'], 'tax' => $it['taxRate'], 'note' => $it['note'],
                'gross' => $t['gross'], 'discount' => $t['discount'], 'net' => $t['net'], 'taxable' => $t['taxable'], 'taxAmt' => $t['tax'], 'total' => $t['total'],
            ],
        );
    }
}

function write_document_fields(int $documentId, array $input, array $snapshot): void
{
    $s = get_settings();
    // place of supply defaults to the client's state — resolve it BEFORE calculating tax
    $payload = $input;
    $payload['placeOfSupply'] = $input['placeOfSupply'] ?? $snapshot['state'] ?? null;
    $payload['placeOfSupplyCode'] = $input['placeOfSupplyCode'] ?? $snapshot['stateCode'] ?? null;
    $c = compute_document($payload + ['client' => $snapshot], $s);
    $totals = $c['totals'];
    DB::run(
        "UPDATE documents SET client_id=:clientId, client=:client, issue_date=:issueDate, valid_until=:validUntil, due_date=:dueDate,
           reference=:reference, place_of_supply=:pos, place_of_supply_code=:posCode, tax_mode=:taxMode, treatment=:treatment,
           currency=:currency, additional_discount_type=:adType, additional_discount_value=:adValue, charges=:charges,
           advance_amount=:advance, round_off=:roundOff, payment_terms=:paymentTerms, delivery_terms=:deliveryTerms, notes=:notes,
           terms=:terms, internal_notes=:internalNotes, show_showcase=:showShowcase, show_bank=:showBank, salesperson_id=COALESCE(:salesperson, salesperson_id),
           totals=:totals, subtotal=:subtotal, taxable_total=:taxable, tax_total=:taxTotal, grand_total=:grand, updated_at=datetime('now')
         WHERE id=:id",
        [
            'id' => $documentId, 'clientId' => $payload['clientId'], 'client' => json_encode_app($snapshot), 'issueDate' => $payload['issueDate'],
            'validUntil' => $payload['validUntil'], 'dueDate' => $payload['dueDate'], 'reference' => $payload['reference'],
            'pos' => $payload['placeOfSupply'], 'posCode' => $payload['placeOfSupplyCode'], 'taxMode' => $payload['taxMode'], 'treatment' => $c['treatment'],
            'currency' => $payload['currency'], 'adType' => $payload['additionalDiscountType'], 'adValue' => $payload['additionalDiscountValue'],
            'charges' => json_encode_app($payload['charges']), 'advance' => $payload['advanceAmount'], 'roundOff' => $payload['roundOff'],
            'paymentTerms' => $payload['paymentTerms'], 'deliveryTerms' => $payload['deliveryTerms'], 'notes' => $payload['notes'], 'terms' => $payload['terms'],
            'internalNotes' => $payload['internalNotes'], 'showShowcase' => $payload['showShowcase'], 'showBank' => $payload['showBank'],
            'salesperson' => $payload['salespersonId'], 'totals' => json_encode_app($totals), 'subtotal' => $totals['subtotal'],
            'taxable' => $totals['taxableTotal'], 'taxTotal' => $totals['taxTotal'], 'grand' => $totals['grandTotal'],
        ],
    );
    write_items($documentId, $payload, $totals);
    refresh_amount_paid($documentId);
}

/** amount_paid = advance + recorded payments; invoice status follows it. */
function refresh_amount_paid(int $documentId): void
{
    $d = DB::get('SELECT id, type, status, grand_total, advance_amount FROM documents WHERE id = ?', [$documentId]);
    if (!$d) return;
    $paid = (float)DB::value('SELECT COALESCE(SUM(amount), 0) FROM payments WHERE document_id = ?', [$documentId]);
    $amountPaid = round2((float)($d['advance_amount'] ?: 0) + $paid);
    $status = $d['status'];
    if ($d['type'] === 'invoice' && in_array($d['status'], ['issued', 'partially_paid', 'paid'], true)) {
        if ($d['grand_total'] > 0 && $amountPaid >= $d['grand_total'] - 0.005) $status = 'paid';
        elseif ($amountPaid > 0) $status = 'partially_paid';
        else $status = 'issued';
    }
    DB::run(
        "UPDATE documents SET amount_paid = :paid, status = :status,
           paid_at = CASE WHEN :status = 'paid' THEN COALESCE(paid_at, datetime('now')) ELSE NULL END
         WHERE id = :id",
        ['id' => $documentId, 'paid' => $amountPaid, 'status' => $status],
    );
}

function is_editable(array $d, ?array $user): bool
{
    if ($d['type'] === 'proforma') return $d['status'] !== 'converted';
    if ($d['status'] === 'draft') return true;
    return ($user['role'] ?? null) === 'admin' && $d['status'] !== 'cancelled';
}

/* ---------------------------------------------------------------- read */

const SUMMARY_SELECT = "SELECT d.*, u.name AS salesperson_name,
    (SELECT COUNT(*) FROM document_items i WHERE i.document_id = d.id) AS item_count,
    src.number AS source_number
  FROM documents d
  LEFT JOIN users u ON u.id = d.salesperson_id
  LEFT JOIN documents src ON src.id = d.source_document_id";

function client_snap($json): array
{
    $c = json_col($json, []);
    return (is_array($c) ? $c : []) + ['name' => ''];
}

function row_to_summary(array $r, ?string $today = null): array
{
    $today = $today ?: today_iso();
    $client = client_snap($r['client']);
    $convertedTo = null;
    if ($r['type'] === 'proforma' && $r['status'] === 'converted') {
        $inv = DB::get("SELECT id, number, status FROM documents WHERE source_document_id = ? ORDER BY (status = 'cancelled'), id DESC LIMIT 1", [$r['id']]);
        if ($inv) $convertedTo = ['id' => (int)$inv['id'], 'number' => $inv['number'], 'status' => $inv['status']];
    }
    return [
        'id' => (int)$r['id'],
        'type' => $r['type'],
        'number' => $r['number'],
        'status' => $r['status'],
        'displayStatus' => display_status($r['type'], $r['status'], $r['valid_until'], $r['due_date'], $today),
        'clientId' => $r['client_id'],
        'clientName' => ($client['name'] ?? '') !== '' ? $client['name'] : '—',
        'clientPhone' => $client['phone'] ?? null,
        'reference' => $r['reference'],
        'issueDate' => $r['issue_date'],
        'validUntil' => $r['valid_until'],
        'dueDate' => $r['due_date'],
        'currency' => $r['currency'],
        'grandTotal' => $r['grand_total'],
        'amountPaid' => $r['amount_paid'],
        'balance' => round2($r['grand_total'] - $r['amount_paid']),
        'itemCount' => (int)($r['item_count'] ?? 0),
        'salesperson' => $r['salesperson_name'] ?? null,
        'salespersonId' => $r['salesperson_id'],
        'sourceDocumentId' => $r['source_document_id'],
        'sourceNumber' => $r['source_number'] ?? null,
        'convertedTo' => $convertedTo,
        'convertedAt' => $r['converted_at'],
        'createdAt' => $r['created_at'],
        'updatedAt' => $r['updated_at'],
    ];
}

function list_documents(array $f): array
{
    $today = today_iso();
    $where = ['1=1'];
    $p = ['today' => $today];
    if (!empty($f['type'])) { $where[] = 'd.type = :type'; $p['type'] = $f['type']; }
    if (!empty($f['clientId'])) { $where[] = 'd.client_id = :clientId'; $p['clientId'] = (int)$f['clientId']; }
    if (!empty($f['salespersonId'])) { $where[] = 'd.salesperson_id = :sp'; $p['sp'] = (int)$f['salespersonId']; }
    if (!empty($f['from'])) { $where[] = 'd.issue_date >= :from'; $p['from'] = $f['from']; }
    if (!empty($f['to'])) { $where[] = 'd.issue_date <= :to'; $p['to'] = $f['to']; }
    $expired = "(d.type = 'proforma' AND d.status IN ('draft','sent','viewed') AND d.valid_until IS NOT NULL AND d.valid_until < :today)";
    $overdue = "(d.type = 'invoice' AND d.status IN ('issued','partially_paid') AND d.due_date IS NOT NULL AND d.due_date < :today)";
    $status = $f['status'] ?? '';
    switch ($status) {
        case '': case 'all': break;
        case 'expired': $where[] = $expired; break;
        case 'overdue': $where[] = $overdue; break;
        case 'unpaid': $where[] = "d.type = 'invoice' AND d.status IN ('issued','partially_paid')"; break;
        case 'pending': $where[] = "d.type = 'proforma' AND d.status IN ('sent','viewed') AND NOT $expired"; break;
        case 'draft': case 'sent': case 'viewed': $where[] = "d.status = :status AND NOT $expired"; $p['status'] = $status; break;
        default: $where[] = 'd.status = :status'; $p['status'] = $status;
    }
    if (!empty($f['q'])) {
        $where[] = '(d.number LIKE :q OR ' . client_json_like('d.client', ['name', 'phone', 'contactPerson']) . ' OR d.reference LIKE :q
          OR EXISTS (SELECT 1 FROM document_items i WHERE i.document_id = d.id AND (i.name LIKE :q OR i.code LIKE :q)))';
        $p['q'] = '%' . trim((string)$f['q']) . '%';
    }
    $sqlWhere = implode(' AND ', $where);
    $total = (int)DB::value("SELECT COUNT(*) FROM documents d WHERE $sqlWhere", $p);
    $rows = DB::all(SUMMARY_SELECT . " WHERE $sqlWhere ORDER BY d.created_at DESC, d.id DESC LIMIT :limit OFFSET :offset",
        $p + ['limit' => min((int)($f['limit'] ?? 50), 500), 'offset' => max(0, (int)($f['offset'] ?? 0))]);
    return ['rows' => array_map(fn ($r) => row_to_summary($r, $today), $rows), 'total' => $total];
}

function row_to_item(array $r): array
{
    return [
        'id' => (int)$r['id'],
        'productId' => $r['product_id'],
        'isCustom' => (bool)$r['is_custom'],
        'name' => $r['name'],
        'code' => $r['code'],
        'collection' => $r['collection'],
        'imageId' => $r['image_id'],
        'imageThumb' => $r['image_thumb'],
        'imageSwatch' => $r['image_swatch'],
        'imagePrint' => $r['image_print'],
        'size' => $r['size'],
        'thickness' => $r['thickness'],
        'finish' => $r['finish'],
        'hsnCode' => $r['hsn_code'],
        'quantity' => $r['quantity'],
        'unit' => $r['unit'],
        'slabs' => $r['slabs'],
        'rate' => $r['rate'],
        'discountType' => $r['discount_type'],
        'discountValue' => $r['discount_value'],
        'taxRate' => $r['tax_rate'],
        'note' => $r['note'],
    ];
}

function share_url(string $token, string $origin): string
{
    return $origin . '/p/' . $token;
}

function load_document(int $id, ?array $user = null, string $origin = ''): array
{
    $r = DB::get('SELECT d.*, sp.name AS salesperson_name, cb.name AS created_by_name FROM documents d
        LEFT JOIN users sp ON sp.id = d.salesperson_id LEFT JOIN users cb ON cb.id = d.created_by WHERE d.id = ?', [$id]);
    if (!$r) throw not_found('Document not found');
    $today = today_iso();
    $items = array_map('row_to_item', DB::all('SELECT * FROM document_items WHERE document_id = ? ORDER BY position, id', [$id]));
    $client = client_snap($r['client']);
    $charges = json_col($r['charges'], []);
    $c = compute_document([
        'items' => $items, 'additionalDiscountType' => $r['additional_discount_type'], 'additionalDiscountValue' => $r['additional_discount_value'],
        'charges' => $charges, 'taxMode' => $r['tax_mode'], 'advanceAmount' => $r['advance_amount'], 'roundOff' => (bool)$r['round_off'],
        'placeOfSupplyCode' => $r['place_of_supply_code'], 'client' => $client,
    ], get_settings());
    $totals = $c['totals'];
    $payments = array_map(fn ($p) => [
        'id' => (int)$p['id'], 'date' => $p['date'], 'amount' => $p['amount'], 'method' => $p['method'], 'reference' => $p['reference'],
        'note' => $p['note'], 'createdBy' => $p['user_name'], 'createdAt' => $p['created_at'],
    ], DB::all('SELECT p.*, u.name AS user_name FROM payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.document_id = ? ORDER BY p.date, p.id', [$id]));
    $paymentsTotal = round2(array_sum(array_map(fn ($p) => (float)$p['amount'], $payments)));
    $src = $r['source_document_id'] ? DB::get('SELECT id, number, issue_date, status FROM documents WHERE id = ?', [$r['source_document_id']]) : null;
    $derived = array_map(fn ($d) => [
        'id' => (int)$d['id'], 'number' => $d['number'], 'status' => $d['status'],
        'displayStatus' => display_status($d['type'], $d['status'], $d['valid_until'], $d['due_date'], $today), 'createdAt' => $d['created_at'],
    ], DB::all('SELECT id, number, status, type, valid_until, due_date, created_at FROM documents WHERE source_document_id = ? ORDER BY id', [$id]));
    $events = array_map(fn ($e) => ['id' => (int)$e['id'], 'type' => $e['type'], 'message' => $e['message'], 'user' => $e['user_name'], 'createdAt' => $e['created_at']],
        DB::all('SELECT e.*, u.name AS user_name FROM document_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.document_id = ? ORDER BY e.id DESC', [$id]));
    $shareLinks = array_map(fn ($s) => [
        'id' => (int)$s['id'], 'token' => $s['token'], 'url' => share_url($s['token'], $origin), 'createdAt' => $s['created_at'], 'expiresAt' => $s['expires_at'],
        'revokedAt' => $s['revoked_at'], 'viewCount' => (int)$s['view_count'], 'lastViewedAt' => $s['last_viewed_at'], 'createdBy' => $s['user_name'],
    ], DB::all('SELECT s.*, u.name AS user_name FROM share_links s LEFT JOIN users u ON u.id = s.created_by WHERE s.document_id = ? ORDER BY s.id DESC', [$id]));

    return [
        'id' => (int)$r['id'],
        'type' => $r['type'],
        'number' => $r['number'],
        'status' => $r['status'],
        'displayStatus' => display_status($r['type'], $r['status'], $r['valid_until'], $r['due_date'], $today),
        'clientId' => $r['client_id'],
        'client' => $client,
        'issueDate' => $r['issue_date'],
        'validUntil' => $r['valid_until'],
        'dueDate' => $r['due_date'],
        'reference' => $r['reference'],
        'placeOfSupply' => $r['place_of_supply'],
        'placeOfSupplyCode' => $r['place_of_supply_code'],
        'taxMode' => $r['tax_mode'],
        'currency' => $r['currency'],
        'additionalDiscountType' => $r['additional_discount_type'],
        'additionalDiscountValue' => $r['additional_discount_value'],
        'charges' => $charges,
        'advanceAmount' => $r['advance_amount'],
        'roundOff' => (bool)$r['round_off'],
        'paymentTerms' => $r['payment_terms'],
        'deliveryTerms' => $r['delivery_terms'],
        'notes' => $r['notes'],
        'terms' => $r['terms'],
        'internalNotes' => $r['internal_notes'],
        'showShowcase' => (bool)$r['show_showcase'],
        'showBank' => (bool)$r['show_bank'],
        'salespersonId' => $r['salesperson_id'],
        'items' => $items,
        'totals' => $totals,
        'treatment' => $c['treatment'],
        'amountPaid' => $r['amount_paid'],
        'paymentsTotal' => $paymentsTotal,
        'balanceDue' => round2($totals['grandTotal'] - $r['advance_amount'] - $paymentsTotal),
        'salesperson' => $r['salesperson_name'],
        'createdBy' => $r['created_by_name'],
        'sourceDocument' => $src ? ['id' => (int)$src['id'], 'number' => $src['number'], 'issueDate' => $src['issue_date'], 'status' => $src['status']] : null,
        'derivedDocuments' => $derived,
        'payments' => $payments,
        'events' => $events,
        'shareLinks' => $shareLinks,
        'sentAt' => $r['sent_at'],
        'approvedAt' => $r['approved_at'],
        'convertedAt' => $r['converted_at'],
        'issuedAt' => $r['issued_at'],
        'cancelledAt' => $r['cancelled_at'],
        'createdAt' => $r['created_at'],
        'updatedAt' => $r['updated_at'],
        'editable' => is_editable($r, $user),
    ];
}

/* ---------------------------------------------------------------- write */

function create_document(string $type, array $payload, array $user): int
{
    if (!$payload['items']) throw bad_request('Add at least one product before saving');
    return DB::tx(function () use ($type, $payload, $user) {
        $snapshot = client_snapshot($payload['clientId']);
        $number = $type === 'proforma' ? next_number('proforma', $payload['issueDate']) : null;
        $sp = $payload['salespersonId'] ?? $user['id'];
        $id = DB::run("INSERT INTO documents (type, number, status, client_id, issue_date, salesperson_id, created_by) VALUES (?, ?, 'draft', ?, ?, ?, ?)",
            [$type, $number, $payload['clientId'], $payload['issueDate'], $sp, $user['id']])['id'];
        write_document_fields($id, ['salespersonId' => $sp] + $payload, $snapshot);
        log_event($id, 'created', doc_label($type) . ($number ? ' ' . $number : '') . ' created', $user['id']);
        return $id;
    });
}

function update_document(int $id, array $payload, array $user): void
{
    if (!$payload['items']) throw bad_request('A document needs at least one product');
    DB::tx(function () use ($id, $payload, $user) {
        $d = DB::get('SELECT id, type, status, number FROM documents WHERE id = ?', [$id]);
        if (!$d) throw not_found('Document not found');
        if (!is_editable($d, $user)) {
            throw forbidden($d['type'] === 'proforma'
                ? 'This Proforma Invoice has been converted and is locked. Duplicate it to make a revised quotation.'
                : 'Issued invoices are locked. Ask an administrator to make changes.');
        }
        write_document_fields($id, $payload, client_snapshot($payload['clientId']));
        log_event($id, 'edited', $d['type'] === 'invoice' && $d['status'] !== 'draft' ? 'Issued invoice edited by administrator' : 'Document updated', $user['id']);
    });
}

function set_document_status(int $id, string $status, array $user, ?string $note = null): void
{
    DB::tx(function () use ($id, $status, $user, $note) {
        $d = DB::get('SELECT * FROM documents WHERE id = ?', [$id]);
        if (!$d) throw not_found('Document not found');
        if ($d['type'] === 'proforma') {
            if ($d['status'] === 'converted') throw conflict('This Proforma Invoice is already converted to a Final Invoice');
            if (!in_array($status, ['draft', 'sent', 'approved', 'rejected'], true)) throw bad_request('That status cannot be set by hand');
            $stamp = ['sent' => 'sent_at', 'approved' => 'approved_at', 'rejected' => 'rejected_at'][$status] ?? null;
            DB::run('UPDATE documents SET status = ?, ' . ($stamp ? "$stamp = datetime('now'), " : '') . "updated_at = datetime('now') WHERE id = ?", [$status, $id]);
        } else {
            if ($status === 'cancelled') {
                if ($d['status'] === 'draft') throw bad_request('Delete a draft invoice instead of cancelling it');
                DB::run("UPDATE documents SET status = 'cancelled', cancelled_at = datetime('now'), updated_at = datetime('now') WHERE id = ?", [$id]);
            } elseif ($status === 'reinstate') {
                if ($user['role'] !== 'admin') throw forbidden('Only an administrator can reinstate a cancelled invoice');
                if ($d['status'] !== 'cancelled') throw bad_request('Only cancelled invoices can be reinstated');
                DB::run("UPDATE documents SET status = 'issued', cancelled_at = NULL, updated_at = datetime('now') WHERE id = ?", [$id]);
                refresh_amount_paid($id);
            } else {
                throw bad_request('Invoice status follows payments automatically');
            }
        }
        $label = $status === 'reinstate' ? 'Reinstated' : ucfirst($status);
        log_event($id, 'status', "Marked as $label" . ($note ? " — $note" : ''), $user['id']);
    });
}

/** One-click conversion: copies EVERYTHING from the PI into a new Final Invoice draft; the PI only changes status → Converted. */
function convert_to_invoice(int $id, array $user, bool $markApproved = false): int
{
    return DB::tx(function () use ($id, $user, $markApproved) {
        $pi = DB::get('SELECT * FROM documents WHERE id = ?', [$id]);
        if (!$pi) throw not_found('Proforma Invoice not found');
        if ($pi['type'] !== 'proforma') throw bad_request('Only a Proforma Invoice can be converted');
        $existing = DB::get("SELECT id, number FROM documents WHERE source_document_id = ? AND status <> 'cancelled' ORDER BY id DESC LIMIT 1", [$id]);
        if ($existing) throw conflict('Already converted' . ($existing['number'] ? ' to ' . $existing['number'] : ''), ['invoiceId' => (int)$existing['id']]);
        if ($pi['status'] !== 'approved' && $pi['status'] !== 'converted') {
            if (!$markApproved) throw conflict('This Proforma Invoice is not marked as approved yet', ['needsApproval' => true]);
            DB::run("UPDATE documents SET status = 'approved', approved_at = datetime('now') WHERE id = ?", [$id]);
            log_event($id, 'status', 'Marked as Approved', $user['id']);
        }
        $s = get_settings();
        $today = today_iso();
        $dueDays = (int)$s['defaults']['invoiceDueDays'];
        $cols = 'client_id, client, reference, place_of_supply, place_of_supply_code, tax_mode, treatment, currency,
          additional_discount_type, additional_discount_value, charges, advance_amount, round_off, payment_terms, delivery_terms,
          notes, terms, internal_notes, show_bank, totals, subtotal, taxable_total, tax_total, grand_total, salesperson_id';
        $invId = DB::run(
            "INSERT INTO documents (type, number, status, issue_date, due_date, show_showcase, source_document_id, created_by, $cols)
             SELECT 'invoice', NULL, 'draft', :today, :due, 0, id, :uid, $cols FROM documents WHERE id = :id",
            ['id' => $id, 'today' => $today, 'due' => $dueDays > 0 ? add_days_iso($today, $dueDays) : null, 'uid' => $user['id']],
        )['id'];
        // invoice-specific terms/notes replace the PI's only when the PI had none and defaults exist
        if (!$pi['terms'] && $s['defaults']['invoiceTerms']) DB::run('UPDATE documents SET terms = ? WHERE id = ?', [$s['defaults']['invoiceTerms'], $invId]);
        if (!$pi['notes'] && $s['defaults']['invoiceNotes']) DB::run('UPDATE documents SET notes = ? WHERE id = ?', [$s['defaults']['invoiceNotes'], $invId]);
        DB::run(
            'INSERT INTO document_items (document_id, position, product_id, is_custom, name, code, collection, image_id, image_thumb, image_swatch,
               image_print, size, thickness, finish, hsn_code, quantity, unit, slabs, rate, discount_type, discount_value, tax_rate, note,
               gross, discount, net, taxable, tax, total)
             SELECT :inv, position, product_id, is_custom, name, code, collection, image_id, image_thumb, image_swatch, image_print, size,
               thickness, finish, hsn_code, quantity, unit, slabs, rate, discount_type, discount_value, tax_rate, note, gross, discount, net,
               taxable, tax, total
             FROM document_items WHERE document_id = :id ORDER BY position, id',
            ['inv' => $invId, 'id' => $id],
        );
        refresh_amount_paid($invId);
        DB::run("UPDATE documents SET status = 'converted', converted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?", [$id]);
        log_event($id, 'converted', 'Converted to Final Invoice (draft created)', $user['id']);
        log_event($invId, 'created', 'Final Invoice created from Proforma Invoice ' . $pi['number'], $user['id']);
        return $invId;
    });
}

function issue_invoice(int $id, array $user, ?string $issueDate = null): string
{
    return DB::tx(function () use ($id, $user, $issueDate) {
        $d = DB::get('SELECT * FROM documents WHERE id = ?', [$id]);
        if (!$d) throw not_found('Invoice not found');
        if ($d['type'] !== 'invoice') throw bad_request('Only Final Invoices are issued');
        if ($d['status'] !== 'draft') throw conflict('This invoice has already been issued');
        if (!(int)DB::value('SELECT COUNT(*) FROM document_items WHERE document_id = ?', [$id])) throw bad_request('Add at least one product before issuing');
        $date = $issueDate ?: ($d['issue_date'] ?: today_iso());
        $number = next_number('invoice', $date);
        $due = $d['due_date'];
        $dueDays = (int)get_settings()['defaults']['invoiceDueDays'];
        if (!$due && $dueDays > 0) $due = add_days_iso($date, $dueDays);
        DB::run("UPDATE documents SET number = ?, status = 'issued', issue_date = ?, due_date = ?, issued_at = datetime('now'), updated_at = datetime('now') WHERE id = ?",
            [$number, $date, $due, $id]);
        refresh_amount_paid($id);
        log_event($id, 'issued', "Final Invoice $number issued", $user['id']);
        if ($d['source_document_id']) log_event((int)$d['source_document_id'], 'converted', "Final Invoice $number issued", $user['id']);
        return $number;
    });
}

function duplicate_document(int $id, array $user): int
{
    $src = load_document($id, $user);
    $s = get_settings();
    $today = today_iso();
    $payload = parse_doc_payload(array_merge($src, [
        'clientId' => $src['clientId'],
        'issueDate' => $today,
        'validUntil' => add_days_iso($today, (int)$s['defaults']['proformaValidityDays']),
        'dueDate' => null,
        'showShowcase' => $src['type'] === 'proforma' ? $src['showShowcase'] : $s['defaults']['showShowcase'],
        'salespersonId' => $user['id'],
    ]));
    return create_document('proforma', $payload, $user);
}

function delete_document(int $id, array $user): void
{
    DB::tx(function () use ($id, $user) {
        $d = DB::get('SELECT * FROM documents WHERE id = ?', [$id]);
        if (!$d) throw not_found('Document not found');
        $allowed = $d['status'] === 'draft' || ($user['role'] === 'admin' && $d['type'] === 'proforma' && $d['status'] !== 'converted');
        if (!$allowed) throw forbidden($d['type'] === 'invoice' ? 'Issued invoices cannot be deleted — cancel the invoice instead' : 'Only draft Proforma Invoices can be deleted');
        DB::run('DELETE FROM documents WHERE id = ?', [$id]);
        if ($d['source_document_id']) {
            $others = (int)DB::value("SELECT COUNT(*) FROM documents WHERE source_document_id = ? AND status <> 'cancelled'", [$d['source_document_id']]);
            if (!$others) {
                DB::run("UPDATE documents SET status = 'approved', converted_at = NULL WHERE id = ? AND status = 'converted'", [$d['source_document_id']]);
                log_event((int)$d['source_document_id'], 'status', 'Draft Final Invoice deleted — Proforma Invoice back to Approved', $user['id']);
            }
        }
    });
}

function add_payment(int $id, array $p, array $user): void
{
    DB::tx(function () use ($id, $p, $user) {
        $d = DB::get('SELECT * FROM documents WHERE id = ?', [$id]);
        if (!$d) throw not_found('Document not found');
        if ($d['type'] !== 'invoice') throw bad_request('Payments are recorded against Final Invoices. Use "Advance received" on a Proforma Invoice.');
        if ($d['status'] === 'draft') throw bad_request('Issue the invoice before recording payments');
        if ($d['status'] === 'cancelled') throw bad_request('This invoice is cancelled');
        DB::run('INSERT INTO payments (document_id, date, amount, method, reference, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$id, $p['date'], $p['amount'], $p['method'], $p['reference'], $p['note'], $user['id']]);
        refresh_amount_paid($id);
        log_event($id, 'payment', 'Payment of ' . format_money($p['amount'], $d['currency']) . ' recorded' . ($p['method'] ? ' (' . $p['method'] . ')' : ''), $user['id']);
    });
}

function delete_payment(int $id, int $paymentId, array $user): void
{
    DB::tx(function () use ($id, $paymentId, $user) {
        $p = DB::get('SELECT p.*, d.currency FROM payments p JOIN documents d ON d.id = p.document_id WHERE p.id = ? AND p.document_id = ?', [$paymentId, $id]);
        if (!$p) throw not_found('Payment not found');
        DB::run('DELETE FROM payments WHERE id = ?', [$paymentId]);
        refresh_amount_paid($id);
        log_event($id, 'payment', 'Payment of ' . format_money($p['amount'], $p['currency']) . ' dated ' . $p['date'] . ' removed', $user['id']);
    });
}

/* ---------------------------------------------------------------- sharing */

function create_share_link(int $id, array $user, ?int $days): array
{
    if (!DB::get('SELECT id FROM documents WHERE id = ?', [$id])) throw not_found('Document not found');
    $token = random_token(24);
    $exp = $days ? "datetime('now', '+" . min(365, max(1, $days)) . " days')" : 'NULL';
    $r = DB::run("INSERT INTO share_links (document_id, token, created_by, expires_at) VALUES (?, ?, ?, $exp)", [$id, $token, $user['id']]);
    log_event($id, 'shared', 'Client link created' . ($days ? " (valid $days days)" : ''), $user['id']);
    $s = DB::get('SELECT * FROM share_links WHERE id = ?', [$r['id']]);
    return ['id' => (int)$s['id'], 'token' => $token, 'url' => '', 'createdAt' => $s['created_at'], 'expiresAt' => $s['expires_at'], 'revokedAt' => null, 'viewCount' => 0, 'lastViewedAt' => null];
}

function revoke_share_link(int $id, int $linkId, array $user): void
{
    $r = DB::run("UPDATE share_links SET revoked_at = datetime('now') WHERE id = ? AND document_id = ? AND revoked_at IS NULL", [$linkId, $id]);
    if (!$r['changes']) throw not_found('Link not found or already revoked');
    log_event($id, 'shared', 'Client link revoked', $user['id']);
}

/** Resolves a public token; records the view and moves Sent → Viewed. */
function document_id_for_token(string $token, bool $countView): int
{
    if (!preg_match('/^[A-Za-z0-9_-]{20,64}$/', $token)) throw not_found('This link is not valid');
    $s = DB::get('SELECT * FROM share_links WHERE token = ?', [$token]);
    if (!$s || $s['revoked_at']) throw not_found('This link is no longer active. Please ask Artizia for a new one.');
    if ($s['expires_at'] && (sqlite_time($s['expires_at']) ?? 0) < time()) throw not_found('This link has expired. Please ask Artizia for a new one.');
    if ($countView) {
        DB::run("UPDATE share_links SET view_count = view_count + 1, last_viewed_at = datetime('now') WHERE id = ?", [$s['id']]);
        $d = DB::get('SELECT id, status, type FROM documents WHERE id = ?', [$s['document_id']]);
        if ($d && $d['type'] === 'proforma' && $d['status'] === 'sent') {
            DB::run("UPDATE documents SET status = 'viewed' WHERE id = ?", [$d['id']]);
            log_event((int)$d['id'], 'viewed', 'Opened by the client (share link)', null);
        } elseif ($d && (int)$s['view_count'] === 0) {
            log_event((int)$d['id'], 'viewed', 'Opened by the client (share link)', null);
        }
    }
    return (int)$s['document_id'];
}

/** Client-safe model for the HTML preview, PDF and public page (no internal notes, events, payments). */
function build_render_model(array $doc): array
{
    $s = get_settings();
    $safe = $doc;
    unset($safe['internalNotes'], $safe['events'], $safe['shareLinks'], $safe['payments'], $safe['createdBy']);
    $seen = [];
    $showcase = [];
    foreach ($doc['items'] as $it) {
        if (!$it['productId'] || isset($seen[$it['productId']])) continue;
        $seen[$it['productId']] = true;
        $p = DB::get('SELECT description, visualizer_url, view360_url FROM products WHERE id = ?', [$it['productId']]);
        $showcase[] = [
            'productId' => $it['productId'], 'name' => $it['name'], 'code' => $it['code'], 'collection' => $it['collection'], 'finish' => $it['finish'],
            'thickness' => $it['thickness'], 'slab' => $it['imagePrint'], 'closeup' => $it['imageSwatch'], 'description' => $p['description'] ?? null,
            'tileUrl' => tile_link($p['visualizer_url'] ?? null, $p['view360_url'] ?? null),
        ];
    }
    return ['doc' => $safe, 'company' => $s['company'], 'bank' => $s['bank'], 'units' => $s['units'], 'showcase' => $showcase];
}
