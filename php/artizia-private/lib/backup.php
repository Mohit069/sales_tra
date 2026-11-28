<?php
/* Database snapshots (daily automatic + downloads) and the full .zip backup. */

/** Consistent copy of the live database, safe while the app is in use. */
function db_snapshot(string $dest): void
{
    @unlink($dest);
    if (version_compare(DB::sqliteVersion(), '3.27.0', '>=')) {
        DB::exec("VACUUM INTO '" . str_replace("'", "''", $dest) . "'");
        return;
    }
    // older SQLite: hold the write lock while copying the file (readers keep working)
    DB::tx(function () use ($dest) {
        if (!@copy(DB::file(), $dest)) throw new HttpError(500, 'Could not copy the database for the backup');
    });
}

function auto_backup_names(): array
{
    $names = array_values(array_filter(scandir(backups_dir()) ?: [], fn ($n) => preg_match('/^auto-\d{4}-\d{2}-\d{2}\.db$/', $n)));
    rsort($names);
    return $names;
}

/** Daily automatic snapshot into data/backups, keeping backup_keep_days days. Runs after a request finishes. */
function daily_backup(): void
{
    $dest = backups_dir() . '/auto-' . today_iso() . '.db';
    if (is_file($dest)) return;
    $lock = @fopen(backups_dir() . '/.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) return;
    try {
        if (is_file($dest)) return;
        db_snapshot($dest);
        $keep = max(1, (int)cfg('backup_keep_days', 14));
        foreach (array_slice(auto_backup_names(), $keep) as $old) @unlink(backups_dir() . '/' . $old);
        foreach (scandir(backups_dir()) ?: [] as $n) {
            if (preg_match('/^(download|full)-\d+\.(db|zip)$/', $n) && filemtime(backups_dir() . "/$n") < time() - 3600) @unlink(backups_dir() . "/$n");
        }
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function uploads_walk(string $dir, string $base, array &$out): void
{
    foreach (scandir($dir) ?: [] as $n) {
        if ($n === '.' || $n === '..' || $n === '.htaccess') continue;
        $p = "$dir/$n";
        if (is_dir($p)) uploads_walk($p, $base, $out);
        else $out[] = substr($p, strlen($base) + 1);
    }
}

function full_backup_zip(): string
{
    if (!class_exists('ZipArchive')) throw new HttpError(500, 'The PHP zip extension is not enabled — use "Database only" or enable "zip" in hPanel → PHP Configuration');
    @set_time_limit(300);
    $stamp = (int)(microtime(true) * 1000);
    $db = backups_dir() . "/full-$stamp.db";
    $zipFile = backups_dir() . "/full-$stamp.zip";
    db_snapshot($db);
    $zip = new ZipArchive();
    if ($zip->open($zipFile, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) throw new HttpError(500, 'Could not create the backup');
    $zip->addFile($db, 'artizia.db');
    $files = [];
    uploads_walk(uploads_dir(), uploads_dir(), $files);
    foreach ($files as $rel) {
        $name = 'uploads/' . str_replace('\\', '/', $rel);
        $zip->addFile(uploads_dir() . '/' . $rel, $name);
        if (method_exists($zip, 'setCompressionName')) $zip->setCompressionName($name, ZipArchive::CM_STORE); // photos are already compressed
    }
    $zip->addFromString('README.txt', "Artizia Sales backup\n\nTo restore on the hosting: put artizia.db into artizia-private/data/ and the uploads folder\ninto public_html/uploads/ (replacing the existing ones).\n");
    $zip->close();
    @unlink($db);
    return $zipFile;
}

/** CSV exports. Client fields come from the JSON snapshot (decoded here, so no SQLite JSON functions are needed). */
function export_rows(string $entity): ?array
{
    switch ($entity) {
        case 'clients':
            return DB::all('SELECT id, name, contact_person, phone, email, billing_address, shipping_address, gstin, state, state_code, country, client_type, notes, created_at FROM clients ORDER BY name');
        case 'products':
            return DB::all('SELECT p.id, p.name, p.code, c.name AS collection, p.colour_family, p.finishes, p.thicknesses, p.slab_size, p.hsn_code, p.default_price,
                p.default_unit, p.availability, p.active, p.archived, p.source FROM products p LEFT JOIN collections c ON c.id = p.collection_id ORDER BY p.sort_order');
        case 'documents':
            return array_map(function ($r) {
                $c = client_snap($r['client']);
                return [
                    'id' => $r['id'], 'type' => $r['type'], 'number' => $r['number'], 'status' => $r['status'], 'issue_date' => $r['issue_date'],
                    'valid_until' => $r['valid_until'], 'due_date' => $r['due_date'], 'client' => $c['name'] ?? null, 'client_gstin' => $c['gstin'] ?? null,
                    'reference' => $r['reference'], 'place_of_supply' => $r['place_of_supply'], 'treatment' => $r['treatment'], 'currency' => $r['currency'],
                    'subtotal' => $r['subtotal'], 'taxable_total' => $r['taxable_total'], 'tax_total' => $r['tax_total'], 'grand_total' => $r['grand_total'],
                    'amount_paid' => $r['amount_paid'], 'balance' => $r['balance'], 'source_proforma' => $r['source_proforma'],
                    'salesperson' => $r['salesperson'], 'created_at' => $r['created_at'],
                ];
            }, DB::all('SELECT d.*, ROUND(d.grand_total - d.amount_paid, 2) AS balance, src.number AS source_proforma, u.name AS salesperson
                FROM documents d LEFT JOIN documents src ON src.id = d.source_document_id LEFT JOIN users u ON u.id = d.salesperson_id ORDER BY d.id'));
        case 'items':
            return DB::all('SELECT d.number AS document, d.type, d.issue_date, i.position + 1 AS line, i.name AS product, i.code, i.collection, i.size, i.thickness,
                i.finish, i.hsn_code, i.quantity, i.unit, i.rate, i.discount_type, i.discount_value, i.tax_rate, i.net AS amount, i.tax, i.total, i.note
                FROM document_items i JOIN documents d ON d.id = i.document_id ORDER BY d.id, i.position');
        case 'payments':
            return array_map(fn ($r) => [
                'invoice' => $r['invoice'], 'client' => client_name_of($r['client']), 'date' => $r['date'], 'amount' => $r['amount'], 'method' => $r['method'],
                'reference' => $r['reference'], 'note' => $r['note'], 'created_at' => $r['created_at'],
            ], DB::all('SELECT d.number AS invoice, d.client, p.date, p.amount, p.method, p.reference, p.note, p.created_at
                FROM payments p JOIN documents d ON d.id = p.document_id ORDER BY p.date'));
    }
    return null;
}
