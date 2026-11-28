<?php
/* Products, collections and the synchronisation from artizia.co.in. */

const ROLE_ORDER_SQL = "CASE role WHEN 'slab' THEN 0 WHEN 'closeup' THEN 1 WHEN 'application' THEN 2 WHEN 'detail' THEN 3 ELSE 4 END";
const SLOT_ROLES = ['slab', 'closeup', 'application', 'detail'];

function row_to_image(array $r): array
{
    return [
        'id' => (int)$r['id'], 'role' => $r['role'], 'original' => $r['original'], 'large' => $r['large'], 'thumb' => $r['thumb'],
        'swatch' => $r['swatch'], 'print' => $r['print'], 'width' => $r['width'], 'height' => $r['height'], 'sortOrder' => $r['sort_order'],
    ];
}

function row_to_product(array $r, array $images): array
{
    return [
        'id' => (int)$r['id'],
        'name' => $r['name'],
        'code' => $r['code'],
        'collectionId' => $r['collection_id'],
        'collection' => $r['collection_name'] ?? null,
        'description' => $r['description'],
        'vein' => $r['vein'],
        'grain' => $r['grain'],
        'finishes' => json_col($r['finishes'], []),
        'thicknesses' => json_col($r['thicknesses'], []),
        'slabSize' => $r['slab_size'],
        'colourFamily' => $r['colour_family'],
        'applications' => json_col($r['applications'], []),
        'hsnCode' => $r['hsn_code'],
        'defaultPrice' => $r['default_price'],
        'defaultUnit' => $r['default_unit'],
        'availability' => $r['availability'],
        'active' => (bool)$r['active'],
        'archived' => (bool)$r['archived'],
        'visualizerUrl' => $r['visualizer_url'],
        'view360Url' => $r['view360_url'],
        'source' => $r['source'],
        'sourceSlug' => $r['source_slug'],
        'syncEnabled' => (bool)$r['sync_enabled'],
        'sortOrder' => $r['sort_order'],
        'images' => $images,
        'updatedAt' => $r['updated_at'],
    ];
}

function load_products(string $where = '1=1', array $params = []): array
{
    $rows = DB::all("SELECT p.*, c.name AS collection_name FROM products p LEFT JOIN collections c ON c.id = p.collection_id
        WHERE $where ORDER BY COALESCE(c.sort_order, 9999), p.sort_order, p.name", $params);
    if (!$rows) return [];
    $ids = array_map(fn ($r) => (int)$r['id'], $rows);
    $byProduct = [];
    foreach (array_chunk($ids, 500) as $chunk) {
        $imgs = DB::all('SELECT * FROM product_images WHERE deleted = 0 AND product_id IN (' . implode(',', array_fill(0, count($chunk), '?')) . ') ORDER BY ' . ROLE_ORDER_SQL . ', sort_order, id', $chunk);
        foreach ($imgs as $i) $byProduct[(int)$i['product_id']][] = row_to_image($i);
    }
    return array_map(fn ($r) => row_to_product($r, $byProduct[(int)$r['id']] ?? []), $rows);
}

function load_product(int $id): array
{
    $p = load_products('p.id = :id', ['id' => $id])[0] ?? null;
    if (!$p) throw not_found('Product not found');
    return $p;
}

/* ---------------------------------------------------------------- website catalogue */

function http_fetch(string $url, int $timeout = 30): string
{
    if (!function_exists('curl_init')) {
        $ctx = stream_context_create(['http' => ['timeout' => $timeout, 'header' => "User-Agent: Mozilla/5.0 (compatible; ArtiziaSalesCatalogueSync/1.0)\r\n"]]);
        $body = @file_get_contents($url, false, $ctx);
        if ($body === false) throw new RuntimeException("$url → could not be fetched");
        return $body;
    }
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 5, CURLOPT_TIMEOUT => $timeout,
        CURLOPT_CONNECTTIMEOUT => 15, CURLOPT_USERAGENT => 'Mozilla/5.0 (compatible; ArtiziaSalesCatalogueSync/1.0)',
    ]);
    $body = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($body === false) throw new RuntimeException("$url → $err");
    if ($code < 200 || $code >= 300) throw new RuntimeException("$url → HTTP $code");
    return $body;
}

/** Fetch several pages at once (curl_multi); failed ones come back as null. */
function http_fetch_many(array $urls, int $parallel = 6): array
{
    $out = array_fill_keys(array_keys($urls), null);
    if (!function_exists('curl_multi_init')) {
        foreach ($urls as $k => $u) { try { $out[$k] = http_fetch($u); } catch (Throwable $e) { /* optional */ } }
        return $out;
    }
    foreach (array_chunk($urls, $parallel, true) as $batch) {
        $mh = curl_multi_init();
        $handles = [];
        foreach ($batch as $k => $u) {
            $ch = curl_init($u);
            curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_TIMEOUT => 30,
                CURLOPT_USERAGENT => 'Mozilla/5.0 (compatible; ArtiziaSalesCatalogueSync/1.0)']);
            curl_multi_add_handle($mh, $ch);
            $handles[$k] = $ch;
        }
        do {
            $status = curl_multi_exec($mh, $running);
            if ($running) curl_multi_select($mh, 1.0);
        } while ($running && $status === CURLM_OK);
        foreach ($handles as $k => $ch) {
            if ((int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE) === 200) $out[$k] = curl_multi_getcontent($ch);
            curl_multi_remove_handle($mh, $ch);
            curl_close($ch);
        }
        curl_multi_close($mh);
    }
    return $out;
}

function clean_str($v): ?string
{
    if ($v === null || is_array($v)) return null;
    $s = trim((string)$v);
    return $s === '' ? null : $s;
}

/** "20 · 30 mm" → ["20 mm", "30 mm"] */
function split_thickness(?string $s): array
{
    if (!$s) return [];
    $unit = preg_match('/(mm|cm)\s*$/i', $s, $m) ? strtolower($m[1]) : 'mm';
    $parts = preg_split('/[·,\/|&]|\band\b/u', preg_replace('/(mm|cm)/i', '', $s));
    return array_values(array_map(fn ($x) => "$x $unit", array_filter(array_map('trim', $parts), fn ($x) => $x !== '')));
}

/** "Honed / Polished" → ["Honed", "Polished"] */
function split_finish(?string $s): array
{
    return array_values(array_filter(array_map('trim', preg_split('/[\/,·|&]/u', (string)$s)), fn ($x) => $x !== ''));
}

function slab_size_from_page(string $html): ?string
{
    if (preg_match_all('#<script type="application/ld\+json">([\s\S]*?)</script>#', $html, $mm)) {
        foreach ($mm[1] as $block) {
            $data = json_decode($block, true);
            if (!is_array($data)) continue;
            $graph = isset($data['@graph']) && is_array($data['@graph']) ? $data['@graph'] : [$data];
            foreach ($graph as $node) {
                if (($node['@type'] ?? null) !== 'Product') continue;
                foreach (($node['additionalProperty'] ?? []) as $p) {
                    if (preg_match('/slab\s*size/i', (string)($p['name'] ?? '')) && !empty($p['value'])) return trim((string)$p['value']);
                }
            }
        }
    }
    return preg_match('/Jumbo\s+(\d{3,4}\s*[×x]\s*\d{3,4}\s*mm)/iu', $html, $m) ? $m[1] : null;
}

function absolute_url(string $src, string $base): string
{
    if (preg_match('#^https?://#i', $src)) return $src;
    if (str_starts_with($src, '//')) return 'https:' . $src;
    $b = parse_url($base);
    $origin = $b['scheme'] . '://' . $b['host'] . (isset($b['port']) ? ':' . $b['port'] : '');
    if (str_starts_with($src, '/')) return $origin . $src;
    $dir = rtrim(preg_replace('#/[^/]*$#', '/', $b['path'] ?? '/'), '/');
    return $origin . $dir . '/' . $src;
}

function fetch_remote_catalogue(?string $base = null): array
{
    $base = rtrim($base ?: (string)cfg('catalogue_source', 'https://artizia.co.in'), '/');
    $list = json_decode(http_fetch("$base/api/products"), true);
    if (!is_array($list) || !array_is_list($list)) throw new RuntimeException('Unexpected response from the website product API');

    $collections = [];
    try {
        $dataJs = http_fetch("$base/assets/js/data.js");
        if (preg_match_all('/\{key:"([^"]+)",lead:"([^"]*)"/', $dataJs, $m, PREG_SET_ORDER)) {
            foreach ($m as $x) $collections[] = ['name' => $x[1], 'description' => $x[2] !== '' ? $x[2] : null];
        }
    } catch (Throwable $e) { /* collection blurbs are optional */ }

    $pages = http_fetch_many(array_map(fn ($p) => "$base/quartz/" . rawurlencode((string)($p['slug'] ?? '')), $list));
    $products = [];
    foreach ($list as $i => $p) {
        $images = [];
        foreach ((is_array($p['images'] ?? null) ? $p['images'] : []) as $k => $src) {
            if (!$src || !is_string($src)) continue;
            $images[] = ['role' => SLOT_ROLES[$k] ?? 'other', 'url' => absolute_url($src, $base . '/')];
        }
        $products[] = [
            'slug' => (string)$p['slug'],
            'name' => clean_str($p['name'] ?? null) ?? (string)$p['slug'],
            'code' => clean_str($p['code'] ?? null),
            'collection' => clean_str($p['coll'] ?? null),
            'description' => clean_str($p['desc'] ?? null),
            'vein' => clean_str($p['veinText'] ?? null),
            'grain' => clean_str($p['grain'] ?? null),
            'finishes' => split_finish($p['finish'] ?? null),
            'thicknesses' => split_thickness($p['thickness'] ?? null),
            'slabSize' => $pages[$i] ? slab_size_from_page($pages[$i]) : null,
            'applications' => is_array($p['apps'] ?? null) ? array_map('strval', $p['apps']) : [],
            'visualizerUrl' => clean_str($p['viewInHome'] ?? null),
            'view360Url' => clean_str($p['view360'] ?? null),
            'updatedAt' => clean_str($p['updatedAt'] ?? null),
            'images' => $images,
        ];
    }
    foreach ($products as $p) {
        if ($p['collection'] && !in_array($p['collection'], array_column($collections, 'name'), true)) $collections[] = ['name' => $p['collection'], 'description' => null];
    }
    return ['source' => $base, 'fetchedAt' => gmdate('c'), 'collections' => $collections, 'products' => $products];
}

function upsert_collection(?string $name, ?string $description, ?int $sortOrder = null): ?int
{
    if (!$name) return null;
    $existing = DB::get('SELECT id, description FROM collections WHERE name = ?', [$name]);
    if ($existing) {
        if (!$existing['description'] && $description) DB::run('UPDATE collections SET description = ? WHERE id = ?', [$description, $existing['id']]);
        return (int)$existing['id'];
    }
    $max = (int)DB::value('SELECT COALESCE(MAX(sort_order), 0) FROM collections');
    return DB::run('INSERT INTO collections (name, description, sort_order) VALUES (?, ?, ?)', [$name, $description, $sortOrder ?? $max + 10])['id'];
}

function suggest_colour_family(int $productId): void
{
    $row = DB::get("SELECT original, (SELECT name FROM products WHERE id = product_id) AS name FROM product_images WHERE product_id = ? AND deleted = 0
        ORDER BY CASE role WHEN 'closeup' THEN 0 WHEN 'slab' THEN 1 ELSE 2 END, sort_order LIMIT 1", [$productId]);
    if (!$row) return;
    $file = uploads_dir() . '/' . $row['original'];
    if (!is_file($file)) return;
    $c = average_colour(file_get_contents($file));
    DB::run("UPDATE products SET colour_family = ? WHERE id = ? AND (colour_family IS NULL OR colour_family = '')",
        [classify_colour($c['r'], $c['g'], $c['b'], $row['name']), $productId]);
}

/**
 * Import / update products from the website:
 *  - new products are added with all their photos;
 *  - existing ones with "sync" on get website fields refreshed and NEW photos added
 *    (prices, HSN, availability, colour family and removed photos are never touched);
 *  - products with sync off are left exactly as they are.
 */
function import_catalogue(array $cat): array
{
    $report = ['added' => [], 'updated' => [], 'unchanged' => [], 'skipped' => [], 'missingOnWebsite' => [], 'imagesAdded' => 0, 'errors' => []];
    foreach ($cat['collections'] as $i => $c) upsert_collection($c['name'], $c['description'], ($i + 1) * 10);

    foreach ($cat['products'] as $index => $p) {
        try {
            $existing = DB::get('SELECT * FROM products WHERE source_slug = ?', [$p['slug']]);
            $desc = null;
            foreach ($cat['collections'] as $c) if ($c['name'] === $p['collection']) { $desc = $c['description']; break; }
            $collectionId = upsert_collection($p['collection'], $desc);
            $fields = [
                'name' => $p['name'], 'code' => $p['code'], 'collection_id' => $collectionId, 'description' => $p['description'],
                'vein' => $p['vein'], 'grain' => $p['grain'], 'finishes' => json_encode_app($p['finishes']),
                'thicknesses' => json_encode_app($p['thicknesses']), 'slab_size' => $p['slabSize'], 'applications' => json_encode_app($p['applications']),
                'visualizer_url' => $p['visualizerUrl'], 'view360_url' => $p['view360Url'], 'source_updated_at' => $p['updatedAt'],
            ];
            $changed = false;
            if (!$existing) {
                $productId = DB::run(
                    "INSERT INTO products (name, code, collection_id, description, vein, grain, finishes, thicknesses, slab_size, applications,
                       visualizer_url, view360_url, source, source_slug, source_updated_at, sort_order)
                     VALUES (:name, :code, :collection_id, :description, :vein, :grain, :finishes, :thicknesses, :slab_size, :applications,
                       :visualizer_url, :view360_url, 'website', :slug, :source_updated_at, :sort)",
                    $fields + ['slug' => $p['slug'], 'sort' => ($index + 1) * 10],
                )['id'];
                $report['added'][] = $p['name'];
            } else {
                $productId = (int)$existing['id'];
                if (!$existing['sync_enabled']) { $report['skipped'][] = $p['name']; continue; }
                foreach ($fields as $k => $v) if (($existing[$k] ?? null) != $v || (($existing[$k] ?? null) === null) !== ($v === null)) { $changed = true; break; }
                if ($changed) {
                    DB::run(
                        "UPDATE products SET name=:name, code=:code, collection_id=:collection_id, description=:description, vein=:vein, grain=:grain,
                           finishes=:finishes, thicknesses=:thicknesses, slab_size=COALESCE(:slab_size, slab_size), applications=:applications,
                           visualizer_url=:visualizer_url, view360_url=:view360_url, source_updated_at=:source_updated_at, updated_at=datetime('now')
                         WHERE id=:id",
                        $fields + ['id' => $productId],
                    );
                }
            }
            // photos: add those never seen before (a photo the admin deleted is remembered and not re-added)
            $known = array_flip(array_column(DB::all('SELECT source_url FROM product_images WHERE product_id = ? AND source_url IS NOT NULL', [$productId]), 'source_url'));
            $added = 0;
            foreach ($p['images'] as $i => $img) {
                if (isset($known[$img['url']])) continue;
                $bin = http_fetch($img['url'], 60);
                $v = process_image($bin, "products/$productId", $img['role'] . '-' . base_convert((string)(int)(microtime(true) * 1000), 10, 36) . bin2hex(random_bytes(2)));
                $slot = array_search($img['role'], SLOT_ROLES, true);
                DB::run(
                    'INSERT INTO product_images (product_id, role, original, large, thumb, swatch, print, width, height, source_url, sort_order)
                     VALUES (:pid, :role, :original, :large, :thumb, :swatch, :print, :w, :h, :src, :so)',
                    ['pid' => $productId, 'role' => $img['role'], 'w' => $v['width'], 'h' => $v['height'], 'src' => $img['url'], 'so' => (($slot === false ? 8 : $slot) + 1) * 10 + $i] + $v,
                );
                $added++;
            }
            $report['imagesAdded'] += $added;
            if ($existing) $report[$changed || $added ? 'updated' : 'unchanged'][] = $p['name'];
            suggest_colour_family($productId);
        } catch (Throwable $e) {
            $report['errors'][] = $p['name'] . ': ' . $e->getMessage();
        }
    }

    $remote = array_flip(array_column($cat['products'], 'slug'));
    foreach (DB::all("SELECT name, source_slug FROM products WHERE source = 'website' AND archived = 0") as $r) {
        if (!isset($remote[$r['source_slug']])) $report['missingOnWebsite'][] = $r['name'];
    }
    $summary = $report;
    $summary['added'] = count($report['added']);
    $summary['updated'] = count($report['updated']);
    settings_row_set('last_sync', json_encode_app(['at' => gmdate('Y-m-d\TH:i:s.v\Z'), 'source' => $cat['source'], 'report' => $summary]));
    return $report;
}

function sync_from_website(): array
{
    @set_time_limit(600);
    @ignore_user_abort(true);
    return import_catalogue(fetch_remote_catalogue());
}

function last_sync()
{
    $row = DB::get("SELECT value FROM settings WHERE key = 'last_sync'");
    return json_col($row['value'] ?? null, null);
}
