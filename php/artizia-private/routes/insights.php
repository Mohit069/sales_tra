<?php
/* Dashboard, reports (+ CSV) and global search. */

function period_range(string $period, string $today): array
{
    if ($period === 'month') return [substr($today, 0, 7) . '-01', $today];
    if ($period === 'fy') {
        $fy = financial_year($today);
        return [$fy['startYear'] . '-04-01', ($fy['startYear'] + 1) . '-03-31'];
    }
    return [null, null];
}

function range_sql(string $alias = 'd'): string
{
    return "(:from IS NULL OR $alias.issue_date >= :from) AND (:to IS NULL OR $alias.issue_date <= :to)";
}

route('GET', '/dashboard', function (Request $req) {
    require_auth($req);
    $today = today_iso();
    $period = (string)$req->q('period', 'fy');
    [$from, $to] = period_range($period, $today);
    $p = ['from' => $from, 'to' => $to, 'today' => $today];
    $k = DB::get("
        SELECT
          COUNT(CASE WHEN type='proforma' THEN 1 END) AS proformas,
          COALESCE(SUM(CASE WHEN type='proforma' AND status <> 'rejected' THEN grand_total END),0) AS quotation_value,
          COUNT(CASE WHEN type='proforma' AND status IN ('approved','converted') THEN 1 END) AS confirmed,
          COALESCE(SUM(CASE WHEN type='proforma' AND status IN ('approved','converted') THEN grand_total END),0) AS confirmed_value,
          COUNT(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN 1 END) AS invoices,
          COALESCE(SUM(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN grand_total END),0) AS invoiced_value
        FROM documents d WHERE " . range_sql(), $p);
    $pending = DB::get("SELECT COUNT(*) AS n, COALESCE(SUM(grand_total),0) AS v FROM documents
        WHERE type='proforma' AND status IN ('sent','viewed') AND (valid_until IS NULL OR valid_until >= :today)", ['today' => $today]);
    $awaiting = DB::get("SELECT COUNT(*) AS n, COALESCE(SUM(grand_total),0) AS v FROM documents WHERE type='proforma' AND status='approved'");
    $out = DB::get("SELECT COUNT(*) AS n, COALESCE(SUM(grand_total - amount_paid),0) AS v,
          COUNT(CASE WHEN due_date IS NOT NULL AND due_date < :today THEN 1 END) AS overdue_n,
          COALESCE(SUM(CASE WHEN due_date IS NOT NULL AND due_date < :today THEN grand_total - amount_paid END),0) AS overdue_v
        FROM documents WHERE type='invoice' AND status IN ('issued','partially_paid')", ['today' => $today]);
    $drafts = (int)DB::value("SELECT COUNT(*) FROM documents WHERE status = 'draft'");
    $enquiries = (int)DB::value("SELECT COUNT(*) FROM enquiries WHERE status = 'new'");
    $recent = list_documents(['limit' => 8])['rows'];
    $recentClients = DB::all("
        SELECT c.id, c.name, c.client_type, c.phone, MAX(d.created_at) AS last_at, COUNT(d.id) AS docs
        FROM clients c LEFT JOIN documents d ON d.client_id = c.id
        WHERE c.archived = 0 GROUP BY c.id ORDER BY COALESCE(MAX(d.created_at), c.created_at) DESC LIMIT 6");
    $topProducts = DB::all("
        SELECT i.product_id AS id, p.name, p.code, c.name AS collection,
          (SELECT thumb FROM product_images pi WHERE pi.product_id = i.product_id AND pi.deleted = 0
            ORDER BY CASE role WHEN 'slab' THEN 0 WHEN 'closeup' THEN 1 ELSE 2 END, sort_order LIMIT 1) AS thumb,
          COUNT(*) AS times, COUNT(DISTINCT d.client_id) AS clients
        FROM document_items i JOIN documents d ON d.id = i.document_id JOIN products p ON p.id = i.product_id
        LEFT JOIN collections c ON c.id = p.collection_id
        WHERE d.type = 'proforma' AND " . range_sql() . "
        GROUP BY i.product_id ORDER BY times DESC, p.name LIMIT 8", $p);
    $monthly = DB::all("
        SELECT substr(issue_date, 1, 7) AS month,
          COALESCE(SUM(CASE WHEN type='proforma' AND status <> 'rejected' THEN grand_total END),0) AS quoted,
          COALESCE(SUM(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN grand_total END),0) AS invoiced
        FROM documents WHERE issue_date >= date(:today, 'start of month', '-5 months')
        GROUP BY month ORDER BY month", ['today' => $today]);
    json_out([
        'period' => $period, 'from' => $from, 'to' => $to,
        'kpis' => [
            'proformas' => $k['proformas'], 'quotationValue' => $k['quotation_value'], 'confirmed' => $k['confirmed'], 'confirmedValue' => $k['confirmed_value'],
            'invoices' => $k['invoices'], 'invoicedValue' => $k['invoiced_value'], 'pending' => $pending['n'], 'pendingValue' => $pending['v'],
            'awaitingConversion' => $awaiting['n'], 'awaitingConversionValue' => $awaiting['v'],
            'outstanding' => $out['v'], 'outstandingCount' => $out['n'], 'overdue' => $out['overdue_v'], 'overdueCount' => $out['overdue_n'],
            'drafts' => $drafts, 'newEnquiries' => $enquiries,
        ],
        'recent' => $recent,
        'recentClients' => array_map(fn ($c) => ['id' => (int)$c['id'], 'name' => $c['name'], 'clientType' => $c['client_type'], 'phone' => $c['phone'], 'lastAt' => $c['last_at'], 'docs' => (int)$c['docs']], $recentClients),
        'topProducts' => $topProducts,
        'monthly' => $monthly,
    ]);
});

/* ---------------- reports ---------------- */

/** Replace the raw JSON snapshot column with fields from it, keeping column order. */
function with_client_fields(array $rows, array $map): array
{
    return array_map(function ($r) use ($map) {
        $c = client_snap($r['client_json'] ?? null);
        $out = [];
        foreach ($r as $k => $v) {
            if ($k === 'client_json') continue;
            if (isset($map[$k])) $v = $c[$map[$k]] ?? null;
            $out[$k] = $v;
        }
        return $out;
    }, $rows);
}

function report_data(string $name, ?string $from, ?string $to): array
{
    $p = ['from' => $from, 'to' => $to, 'today' => today_iso()];
    $range = range_sql();
    switch ($name) {
        case 'products-quoted':
        case 'products-ordered':
            $cond = $name === 'products-quoted' ? "d.type = 'proforma'" : "d.type = 'invoice' AND d.status NOT IN ('draft','cancelled')";
            return DB::all("
                SELECT i.name AS product, i.code, i.collection, i.unit,
                  COUNT(*) AS lines, COUNT(DISTINCT d.id) AS documents, COUNT(DISTINCT d.client_id) AS clients,
                  ROUND(SUM(i.quantity), 2) AS quantity, ROUND(SUM(i.net), 2) AS value,
                  ROUND(SUM(i.net) / NULLIF(SUM(i.quantity), 0), 2) AS avg_rate
                FROM document_items i JOIN documents d ON d.id = i.document_id
                WHERE $cond AND $range
                GROUP BY COALESCE(i.product_id, 'c:' || i.name), i.unit ORDER BY documents DESC, value DESC", $p);
        case 'client-sales':
            return with_client_fields(DB::all("
                SELECT '' AS client, MAX(d.client) AS client_json, c.client_type AS type,
                  COUNT(CASE WHEN d.type='proforma' THEN 1 END) AS proformas,
                  ROUND(COALESCE(SUM(CASE WHEN d.type='proforma' AND d.status <> 'rejected' THEN d.grand_total END),0),2) AS quoted,
                  COUNT(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN 1 END) AS invoices,
                  ROUND(COALESCE(SUM(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN d.grand_total END),0),2) AS invoiced,
                  ROUND(COALESCE(SUM(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN d.amount_paid END),0),2) AS received,
                  ROUND(COALESCE(SUM(CASE WHEN d.type='invoice' AND d.status IN ('issued','partially_paid') THEN d.grand_total - d.amount_paid END),0),2) AS outstanding
                FROM documents d LEFT JOIN clients c ON c.id = d.client_id
                WHERE $range GROUP BY d.client_id ORDER BY invoiced DESC, quoted DESC", $p), ['client' => 'name']);
        case 'monthly':
            // months come from document dates AND payment dates, so a payment received in a later month is not lost
            return DB::all("
                SELECT m.month,
                  (SELECT COUNT(*) FROM documents d WHERE d.type='proforma' AND substr(d.issue_date,1,7) = m.month) AS proformas,
                  (SELECT ROUND(COALESCE(SUM(d.grand_total),0),2) FROM documents d WHERE d.type='proforma' AND d.status <> 'rejected' AND substr(d.issue_date,1,7) = m.month) AS quoted,
                  (SELECT COUNT(*) FROM documents d WHERE d.type='proforma' AND d.status = 'converted' AND substr(d.issue_date,1,7) = m.month) AS converted,
                  (SELECT COUNT(*) FROM documents d WHERE d.type='invoice' AND d.status NOT IN ('draft','cancelled') AND substr(d.issue_date,1,7) = m.month) AS invoices,
                  (SELECT ROUND(COALESCE(SUM(d.grand_total),0),2) FROM documents d WHERE d.type='invoice' AND d.status NOT IN ('draft','cancelled') AND substr(d.issue_date,1,7) = m.month) AS invoiced,
                  (SELECT ROUND(COALESCE(SUM(pm.amount),0),2) FROM payments pm JOIN documents d ON d.id = pm.document_id WHERE d.status <> 'cancelled' AND substr(pm.date,1,7) = m.month) AS received
                FROM (
                  SELECT substr(d.issue_date, 1, 7) AS month FROM documents d WHERE $range
                  UNION
                  SELECT substr(pm.date, 1, 7) FROM payments pm JOIN documents d ON d.id = pm.document_id
                    WHERE d.status <> 'cancelled' AND (:from IS NULL OR pm.date >= :from) AND (:to IS NULL OR pm.date <= :to)
                ) m ORDER BY m.month DESC", $p);
        case 'pending':
            $rows = with_client_fields(DB::all("
                SELECT d.number, '' AS client, d.client AS client_json, d.reference, d.issue_date, d.valid_until, d.status,
                  ROUND(d.grand_total, 2) AS value, u.name AS salesperson
                FROM documents d LEFT JOIN users u ON u.id = d.salesperson_id
                WHERE d.type='proforma' AND d.status IN ('draft','sent','viewed','approved') AND $range
                ORDER BY d.issue_date DESC", $p), ['client' => 'name']);
            return array_map(function ($r) use ($p) {
                if ($r['status'] !== 'approved' && $r['valid_until'] && $r['valid_until'] < $p['today']) $r['status'] = 'expired';
                return $r;
            }, $rows);
        case 'converted':
            return with_client_fields(DB::all("
                SELECT d.number AS proforma, d.issue_date AS proforma_date, '' AS client, d.client AS client_json, ROUND(d.grand_total,2) AS proforma_value,
                  substr(d.converted_at, 1, 10) AS converted_on, inv.number AS invoice, inv.status AS invoice_status, ROUND(inv.grand_total,2) AS invoice_value
                FROM documents d LEFT JOIN documents inv ON inv.source_document_id = d.id AND inv.status <> 'cancelled'
                WHERE d.type='proforma' AND d.status='converted' AND $range ORDER BY d.converted_at DESC", $p), ['client' => 'name']);
        case 'outstanding':
            return with_client_fields(DB::all("
                SELECT d.number, '' AS client, '' AS phone, d.client AS client_json, d.issue_date, d.due_date,
                  ROUND(d.grand_total,2) AS total, ROUND(d.amount_paid,2) AS received, ROUND(d.grand_total - d.amount_paid,2) AS balance,
                  CASE WHEN d.due_date IS NOT NULL AND d.due_date < :today THEN CAST(julianday(:today) - julianday(d.due_date) AS INTEGER) ELSE 0 END AS days_overdue
                FROM documents d WHERE d.type='invoice' AND d.status IN ('issued','partially_paid') AND $range
                ORDER BY days_overdue DESC, d.issue_date", $p), ['client' => 'name', 'phone' => 'phone']);
        case 'salespeople':
            return DB::all("
                SELECT COALESCE(u.name, '—') AS salesperson,
                  COUNT(CASE WHEN d.type='proforma' THEN 1 END) AS proformas,
                  ROUND(COALESCE(SUM(CASE WHEN d.type='proforma' AND d.status <> 'rejected' THEN d.grand_total END),0),2) AS quoted,
                  COUNT(CASE WHEN d.type='proforma' AND d.status IN ('approved','converted') THEN 1 END) AS won,
                  ROUND(100.0 * COUNT(CASE WHEN d.type='proforma' AND d.status IN ('approved','converted') THEN 1 END) / NULLIF(COUNT(CASE WHEN d.type='proforma' AND d.status <> 'draft' THEN 1 END),0), 1) AS win_rate,
                  COUNT(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN 1 END) AS invoices,
                  ROUND(COALESCE(SUM(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN d.grand_total END),0),2) AS invoiced
                FROM documents d LEFT JOIN users u ON u.id = d.salesperson_id
                WHERE $range GROUP BY d.salesperson_id ORDER BY invoiced DESC, quoted DESC", $p);
    }
    throw not_found('Unknown report');
}

route('GET', '/reports/:name', function (Request $req) {
    require_auth($req);
    $raw = (string)$req->params['name'];
    $name = preg_replace('/\.csv$/', '', $raw);
    $from = is_string($req->q('from')) && $req->q('from') !== '' ? $req->q('from') : null;
    $to = is_string($req->q('to')) && $req->q('to') !== '' ? $req->q('to') : null;
    $rows = report_data($name, $from, $to);
    if (str_ends_with($raw, '.csv')) {
        send_csv("artizia-$name" . ($from ? "-$from" : '') . ($to ? "-to-$to" : '') . '.csv', $rows);
        return;
    }
    json_out($rows);
});

/* ---------------- global search ---------------- */

route('GET', '/search', function (Request $req) {
    require_auth($req);
    $q = trim((string)$req->q('q', ''));
    if (mb_strlen($q) < 2) { json_out(['documents' => [], 'clients' => [], 'products' => []]); return; }
    $like = "%$q%";
    $documents = list_documents(['q' => $q, 'limit' => 8])['rows'];
    $clients = DB::all('SELECT id, name, contact_person, phone, client_type, state FROM clients
        WHERE archived = 0 AND (name LIKE :q OR contact_person LIKE :q OR phone LIKE :q OR email LIKE :q OR gstin LIKE :q) ORDER BY name LIMIT 6', ['q' => $like]);
    $products = DB::all("SELECT p.id, p.name, p.code, c.name AS collection,
          (SELECT thumb FROM product_images pi WHERE pi.product_id = p.id AND pi.deleted = 0 ORDER BY CASE role WHEN 'slab' THEN 0 WHEN 'closeup' THEN 1 ELSE 2 END, sort_order LIMIT 1) AS thumb
        FROM products p LEFT JOIN collections c ON c.id = p.collection_id
        WHERE p.archived = 0 AND (p.name LIKE :q OR p.code LIKE :q OR c.name LIKE :q) ORDER BY p.name LIMIT 6", ['q' => $like]);
    json_out([
        'documents' => $documents,
        'clients' => array_map(fn ($c) => ['id' => (int)$c['id'], 'name' => $c['name'], 'contactPerson' => $c['contact_person'], 'phone' => $c['phone'], 'clientType' => $c['client_type'], 'state' => $c['state']], $clients),
        'products' => $products,
    ]);
});
