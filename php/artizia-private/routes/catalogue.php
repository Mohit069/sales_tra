<?php

/* ---------------- collections ---------------- */

route('GET', '/collections', function (Request $req) {
    require_auth($req);
    $rows = DB::all('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.collection_id = c.id AND p.archived = 0) AS product_count FROM collections c ORDER BY sort_order, name');
    json_out(array_map(fn ($c) => ['id' => (int)$c['id'], 'name' => $c['name'], 'description' => $c['description'], 'sortOrder' => $c['sort_order'], 'productCount' => (int)$c['product_count']], $rows));
});

function parse_collection(array $b): array
{
    $so = $b['sortOrder'] ?? null;
    return [
        'name' => V::reqStr($b, 'name', 'name', 1, 60, 'Name is required'),
        'description' => V::optStr($b['description'] ?? null, 500),
        'sortOrder' => is_numeric($so) ? (int)$so : null,
    ];
}

route('POST', '/collections', function (Request $req) {
    require_admin($req);
    $c = parse_collection($req->body);
    $max = (int)DB::value('SELECT COALESCE(MAX(sort_order),0) FROM collections');
    $id = DB::run('INSERT INTO collections (name, description, sort_order) VALUES (?, ?, ?)', [$c['name'], $c['description'], $c['sortOrder'] ?? $max + 10])['id'];
    json_out(['id' => $id], 201);
});

route('PUT', '/collections/:id', function (Request $req) {
    require_admin($req);
    $id = $req->id();
    $c = parse_collection($req->body);
    $r = DB::run('UPDATE collections SET name = ?, description = ?, sort_order = COALESCE(?, sort_order) WHERE id = ?', [$c['name'], $c['description'], $c['sortOrder'], $id]);
    if (!$r['changes']) throw not_found('Collection not found');
    json_out(['ok' => true]);
});

route('DELETE', '/collections/:id', function (Request $req) {
    require_admin($req);
    $id = $req->id();
    $n = (int)DB::value('SELECT COUNT(*) FROM products WHERE collection_id = ? AND archived = 0', [$id]);
    if ($n) throw bad_request("Move or archive the $n product" . ($n === 1 ? '' : 's') . ' in this collection first');
    DB::run('DELETE FROM collections WHERE id = ?', [$id]);
    json_out(['ok' => true]);
});

/* ---------------- products ---------------- */

route('GET', '/products', function (Request $req) {
    $user = require_auth($req);
    $isAdmin = $user['role'] === 'admin';
    $where = ($req->q('all') === '1' && $isAdmin) ? 'p.archived = 0' : 'p.archived = 0 AND p.active = 1';
    if ($req->q('archived') === '1' && $isAdmin) $where = 'p.archived = 1';
    json_out(load_products($where));
});

route('GET', '/products/facets', function (Request $req) {
    require_auth($req);
    $products = load_products('p.archived = 0 AND p.active = 1');
    $uniq = fn (array $xs) => array_values(array_unique(array_filter($xs, fn ($x) => $x !== null && $x !== '')));
    $families = $uniq(array_column($products, 'colourFamily'));
    $finishes = $uniq(array_merge([], ...array_map(fn ($p) => $p['finishes'], $products)));
    sort($finishes, SORT_STRING);
    $thick = $uniq(array_merge([], ...array_map(fn ($p) => $p['thicknesses'], $products)));
    usort($thick, fn ($a, $b) => (float)$a <=> (float)$b);
    json_out([
        'colourFamilies' => array_values(array_merge(array_filter(COLOUR_FAMILIES, fn ($f) => in_array($f, $families, true)), array_filter($families, fn ($f) => !in_array($f, COLOUR_FAMILIES, true)))),
        'finishes' => $finishes,
        'thicknesses' => $thick,
        'allColourFamilies' => COLOUR_FAMILIES,
    ]);
});

route('GET', '/products/popular', function (Request $req) {
    require_auth($req);
    json_out(DB::all('SELECT product_id AS id, COUNT(*) AS n FROM document_items i JOIN documents d ON d.id = i.document_id
        WHERE product_id IS NOT NULL GROUP BY product_id ORDER BY n DESC LIMIT 12'));
});

route('GET', '/products/sync', function (Request $req) {
    require_admin($req);
    json_out(['lastSync' => last_sync()]);
});

route('POST', '/products/sync', function (Request $req) {
    require_admin($req);
    try {
        $report = sync_from_website();
    } catch (RuntimeException $e) {
        throw new HttpError(502, 'Could not read the website: ' . $e->getMessage());
    }
    json_out(['report' => $report, 'lastSync' => last_sync()]);
});

route('POST', '/products/reorder', function (Request $req) {
    require_admin($req);
    $ids = $req->b('ids');
    if (!is_array($ids) || count($ids) > 1000) throw V::fail('ids', 'Expected a list of product ids');
    DB::tx(function () use ($ids) {
        foreach (array_values($ids) as $i => $id) DB::run('UPDATE products SET sort_order = ? WHERE id = ?', [($i + 1) * 10, (int)$id]);
    });
    json_out(['ok' => true]);
});

route('GET', '/products/:id', function (Request $req) {
    require_auth($req);
    json_out(load_product($req->id()));
});

function write_product(?int $id, array $p): int
{
    $params = [
        'name' => $p['name'], 'code' => $p['code'], 'collectionId' => $p['collectionId'], 'description' => $p['description'], 'vein' => $p['vein'],
        'grain' => $p['grain'], 'finishes' => json_encode_app($p['finishes']), 'thicknesses' => json_encode_app($p['thicknesses']), 'slabSize' => $p['slabSize'],
        'colourFamily' => $p['colourFamily'], 'applications' => json_encode_app($p['applications']), 'hsn' => $p['hsnCode'], 'price' => $p['defaultPrice'],
        'unit' => $p['defaultUnit'], 'availability' => $p['availability'], 'active' => $p['active'], 'visualizer' => $p['visualizerUrl'],
        'view360' => $p['view360Url'], 'sync' => $p['syncEnabled'], 'sort' => $p['sortOrder'],
    ];
    if ($id === null) {
        return DB::run(
            "INSERT INTO products (name, code, collection_id, description, vein, grain, finishes, thicknesses, slab_size, colour_family, applications,
               hsn_code, default_price, default_unit, availability, active, visualizer_url, view360_url, source, sync_enabled, sort_order)
             VALUES (:name, :code, :collectionId, :description, :vein, :grain, :finishes, :thicknesses, :slabSize, :colourFamily, :applications,
               :hsn, :price, :unit, :availability, :active, :visualizer, :view360, 'manual', 0, :sort)", $params)['id'];
    }
    $r = DB::run(
        "UPDATE products SET name=:name, code=:code, collection_id=:collectionId, description=:description, vein=:vein, grain=:grain,
           finishes=:finishes, thicknesses=:thicknesses, slab_size=:slabSize, colour_family=:colourFamily, applications=:applications,
           hsn_code=:hsn, default_price=:price, default_unit=:unit, availability=:availability, active=:active, visualizer_url=:visualizer,
           view360_url=:view360, sync_enabled=:sync, sort_order=:sort, updated_at=datetime('now')
         WHERE id=:id", $params + ['id' => $id]);
    if (!$r['changes']) throw not_found('Product not found');
    return $id;
}

route('POST', '/products', function (Request $req) {
    require_admin($req);
    $p = parse_product($req->body);
    if (!$p['sortOrder']) $p['sortOrder'] = (int)DB::value('SELECT COALESCE(MAX(sort_order),0) FROM products') + 10;
    json_out(load_product(write_product(null, $p)), 201);
});

route('PUT', '/products/:id', function (Request $req) {
    require_admin($req);
    json_out(load_product(write_product($req->id(), parse_product($req->body))));
});

/** Archive (kept for history and existing documents) or restore. */
route('POST', '/products/:id/archive', function (Request $req) {
    require_admin($req);
    $id = $req->id();
    $archived = $req->b('archived') !== false;
    $r = DB::run("UPDATE products SET archived = ?, updated_at = datetime('now') WHERE id = ?", [$archived, $id]);
    if (!$r['changes']) throw not_found('Product not found');
    json_out(['ok' => true]);
});

/** Permanent delete — only when the product was never used on a document. */
route('DELETE', '/products/:id', function (Request $req) {
    require_admin($req);
    $id = $req->id();
    $used = (int)DB::value('SELECT COUNT(*) FROM document_items WHERE product_id = ?', [$id]);
    if ($used) throw bad_request("This product appears on $used document line" . ($used === 1 ? '' : 's') . ' — archive it instead');
    DB::run('DELETE FROM products WHERE id = ?', [$id]);
    json_out(['ok' => true]);
});

/* ---------------- product images ---------------- */

const IMAGE_ROLES = ['slab', 'closeup', 'application', 'detail', 'other'];

route('POST', '/products/:id/images', function (Request $req) {
    require_admin($req);
    $id = $req->id();
    load_product($id);
    $role = in_array($req->b('role'), IMAGE_ROLES, true) ? $req->b('role') : 'other';
    $files = uploaded_files('files');
    if (!$files) throw bad_request('Choose at least one image');
    if (count($files) > 12) throw bad_request('Upload up to 12 images at a time');
    foreach ($files as $f) if (!preg_match('#^image/(jpe?g|png|webp)$#', $f['mime'])) throw bad_request($f['name'] . ': use JPG, PNG or WebP images');
    @set_time_limit(300);
    $max = (int)DB::value('SELECT COALESCE(MAX(sort_order),0) FROM product_images WHERE product_id = ?', [$id]);
    foreach ($files as $i => $f) {
        $v = process_image($f['data'], "products/$id", $role . '-' . base_convert((string)(int)(microtime(true) * 1000), 10, 36) . $i);
        DB::run('INSERT INTO product_images (product_id, role, original, large, thumb, swatch, print, width, height, sort_order)
                 VALUES (:pid, :role, :original, :large, :thumb, :swatch, :print, :w, :h, :so)',
            ['pid' => $id, 'role' => $role, 'w' => $v['width'], 'h' => $v['height'], 'so' => $max + 10 * ($i + 1)] + $v);
    }
    DB::run("UPDATE products SET updated_at = datetime('now') WHERE id = ?", [$id]);
    json_out(load_product($id), 201);
});

route('PUT', '/products/:id/images/:imageId', function (Request $req) {
    require_admin($req);
    $id = $req->id();
    $imageId = $req->id('imageId');
    $role = $req->b('role');
    if ($role !== null && !in_array($role, IMAGE_ROLES, true)) throw V::fail('role', 'Invalid photo type');
    $so = $req->b('sortOrder');
    $r = DB::run('UPDATE product_images SET role = COALESCE(?, role), sort_order = COALESCE(?, sort_order) WHERE id = ? AND product_id = ?',
        [$role, is_numeric($so) ? (int)$so : null, $imageId, $id]);
    if (!$r['changes']) throw not_found('Image not found');
    json_out(load_product($id));
});

/** Images are hidden, never physically deleted: issued documents may still show them. */
route('DELETE', '/products/:id/images/:imageId', function (Request $req) {
    require_admin($req);
    $id = $req->id();
    $r = DB::run('UPDATE product_images SET deleted = 1 WHERE id = ? AND product_id = ?', [$req->id('imageId'), $id]);
    if (!$r['changes']) throw not_found('Image not found');
    json_out(load_product($id));
});
