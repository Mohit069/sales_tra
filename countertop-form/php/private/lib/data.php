<?php
/**
 * Fixed lists (countries, option labels, file categories) and the catalogue / edge-profile /
 * file helpers. Ports of shared/countries.ts, options.ts, catalogue.ts and files.ts. The lists
 * themselves come from shared-data.json, generated from the TypeScript sources.
 */
declare(strict_types=1);

namespace Countertop;

function shared_data(): array
{
    static $data = null;
    if ($data === null) {
        $data = json_decode((string) file_get_contents(__DIR__ . '/shared-data.json'), true, 64, JSON_THROW_ON_ERROR);
    }
    return $data;
}

// ------------------------------------------------------------------ Countries and phone numbers

function find_country(?string $code): ?array
{
    static $byCode = null;
    if ($byCode === null) {
        $byCode = [];
        foreach (shared_data()['countries'] as $c) $byCode[$c['code']] = $c;
    }
    if ($code === null || $code === '') return null;
    return $byCode[js_upper($code)] ?? null;
}

function country_name(?string $code): string
{
    return find_country($code)['name'] ?? ($code ?? '');
}

function dial_code(?string $code): string
{
    return find_country($code)['dial'] ?? '';
}

/** Strips spaces, dashes, dots and brackets. */
function phone_digits(string $raw): string
{
    return preg_replace('/[' . WS . '\-().]/u', '', $raw);
}

/** "+91 98765 43210" — international format keeping the client's own grouping. */
function format_phone(string $country, string $number): string
{
    $n = js_trim($number);
    if ($n === '') return '';
    $dial = dial_code($country);
    $national = preg_replace('/^0+(?=\d)/', '', $n);
    return $dial !== '' ? "+$dial $national" : $n;
}

/** E.164, e.g. "+919876543210" (null when invalid). */
function to_e164(string $country, string $number): ?string
{
    $dial = dial_code($country);
    $digits = preg_replace('/^0+/', '', preg_replace('/^\+/', '', phone_digits($number)));
    if ($dial === '' || !preg_match('/^\d{6,14}$/', $digits)) return null;
    $full = $dial . $digits;
    if (strlen($full) > 15) return null;
    return "+$full";
}

// ------------------------------------------------------------------ Option lists

function options(string $name): array
{
    return shared_data()['options'][$name];
}

function label_for(array $options, ?string $value): string
{
    if ($value === null || $value === '') return '';
    foreach ($options as $o) if ($o['value'] === $value) return $o['label'];
    return $value;
}

function cutout_type_short(string $type): string
{
    return shared_data()['cutoutTypeShort'][$type] ?? '';
}

function unit_label(string $unit): string
{
    return shared_data()['unitLabels'][$unit] ?? '';
}

function file_category_label(string $category): string
{
    return shared_data()['fileCategoryLabels'][$category] ?? $category;
}

// ------------------------------------------------------------------ Catalogue and edge profiles

function active_products(array $catalogue): array
{
    return array_values(array_filter($catalogue['products'], fn ($p) => ($p['active'] ?? true) !== false));
}

function find_product(array $catalogue, string $id): ?array
{
    if ($id === '') return null;
    return array_find_first(active_products($catalogue), fn ($p) => $p['id'] === $id);
}

/** Finishes offered for the product (falls back to the global finish list). */
function available_finishes(array $catalogue, string $productId): array
{
    $product = find_product($catalogue, $productId);
    if ($product !== null && isset($product['finishes'])) {
        $out = [];
        foreach ($product['finishes'] as $id) {
            $f = array_find_first($catalogue['finishes'], fn ($x) => $x['id'] === $id);
            if ($f !== null) $out[] = $f;
        }
        return $out;
    }
    return $catalogue['finishes'];
}

/** Thicknesses (mm) offered for the product (falls back to the global list), unique and sorted. */
function available_thicknesses(array $catalogue, string $productId): array
{
    $product = find_product($catalogue, $productId);
    $list = ($product !== null && isset($product['thicknessesMm'])) ? $product['thicknessesMm'] : $catalogue['thicknessesMm'];
    $unique = [];
    foreach ($list as $t) {
        $found = false;
        foreach ($unique as $u) if ($u == $t) { $found = true; break; }
        if (!$found) $unique[] = $t;
    }
    usort($unique, fn ($a, $b) => $a <=> $b);
    return $unique;
}

function finish_name(array $catalogue, string $finish): string
{
    if ($finish === '') return '';
    if ($finish === 'unsure') return 'Not sure — please advise';
    $f = array_find_first($catalogue['finishes'], fn ($x) => $x['id'] === $finish);
    return $f['name'] ?? $finish;
}

function enabled_edge_profiles(array $profiles): array
{
    return array_values(array_filter($profiles, fn ($p) => $p['enabled']));
}

/** Checks catalogue JSON loaded from disk (port of assertCatalogue). Throws with a readable message. */
function assert_catalogue(mixed $v): array
{
    if (!is_array($v)) throw new \RuntimeException('Catalogue must be a JSON object.');
    $finishes = isset($v['finishes']) && is_array($v['finishes']) && array_is_list($v['finishes']) ? $v['finishes'] : [];
    $thicknesses = isset($v['thicknessesMm']) && is_array($v['thicknessesMm']) && array_is_list($v['thicknessesMm']) ? $v['thicknessesMm'] : [];
    $products = isset($v['products']) && is_array($v['products']) && array_is_list($v['products']) ? $v['products'] : [];
    foreach ($finishes as $f) {
        if (!is_array($f) || !is_string($f['id'] ?? null) || !is_string($f['name'] ?? null)) {
            throw new \RuntimeException('Each finish needs a string "id" and "name".');
        }
    }
    foreach ($thicknesses as $t) {
        if (!(is_int($t) || is_float($t)) || !($t > 0)) throw new \RuntimeException('"thicknessesMm" must contain positive numbers.');
    }
    $ids = [];
    foreach ($products as $p) {
        if (!is_array($p) || !is_string($p['id'] ?? null) || !is_string($p['name'] ?? null)) {
            throw new \RuntimeException('Each product needs a string "id" and "name".');
        }
        if (isset($ids[$p['id']])) throw new \RuntimeException("Duplicate product id \"{$p['id']}\".");
        $ids[$p['id']] = true;
        if (!empty($p['finishes'])) {
            foreach ($p['finishes'] as $fid) {
                if (array_find_first($finishes, fn ($f) => $f['id'] === $fid) === null) {
                    throw new \RuntimeException("Product \"{$p['name']}\" lists a finish id that is not defined in \"finishes\".");
                }
            }
        }
        if (!empty($p['thicknessesMm'])) {
            foreach ($p['thicknessesMm'] as $t) {
                if (!(is_int($t) || is_float($t)) || !($t > 0)) throw new \RuntimeException("Product \"{$p['name']}\" has an invalid thickness.");
            }
        }
    }
    return ['finishes' => $finishes, 'thicknessesMm' => $thicknesses, 'products' => $products];
}

/** Checks edge-profile JSON loaded from disk (port of assertEdgeProfiles). */
function assert_edge_profiles(mixed $v): array
{
    if (!is_array($v) || !array_is_list($v)) throw new \RuntimeException('Edge profiles must be a JSON array.');
    $ids = [];
    $out = [];
    foreach ($v as $p) {
        if (!is_array($p) || !is_string($p['id'] ?? null) || !is_string($p['name'] ?? null)) {
            throw new \RuntimeException('Each edge profile needs a string "id" and "name".');
        }
        if ($p['id'] === 'help') throw new \RuntimeException('"help" is reserved and cannot be used as an edge profile id.');
        if (isset($ids[$p['id']])) throw new \RuntimeException("Duplicate edge profile id \"{$p['id']}\".");
        $ids[$p['id']] = true;
        if (empty($p['path']) && empty($p['image'])) throw new \RuntimeException("Edge profile \"{$p['name']}\" needs a \"path\" or an \"image\".");
        $out[] = array_filter([
            'id' => $p['id'],
            'name' => $p['name'],
            'path' => $p['path'] ?? null,
            'image' => $p['image'] ?? null,
            'enabled' => ($p['enabled'] ?? true) !== false,
            'note' => $p['note'] ?? null,
        ], fn ($x) => $x !== null);
    }
    return $out;
}

// ------------------------------------------------------------------ Files

/** Every file referenced anywhere in the form, with its category (port of collectFileRefs). */
function collect_file_refs(array $form): array
{
    $out = [];
    $push = function (array $refs, string $category, ?string $relatedId = null) use (&$out) {
        foreach ($refs as $ref) $out[] = ['ref' => $ref, 'category' => $category, 'relatedId' => $relatedId];
    };
    $push($form['surface']['referenceFiles'], 'surface-reference');
    foreach ($form['dimensions']['pieces'] as $p) {
        if ($p['shape'] !== 'rectangular') $push($p['drawingFiles'], 'piece-drawing', $p['id']);
    }
    if ($form['cutouts']['noneRequired'] === false) {
        foreach ($form['cutouts']['items'] as $c) $push($c['drawingFiles'], 'cutout-drawing', $c['id']);
    }
    $push($form['edge']['referenceFiles'], 'edge-reference');
    $push($form['fabrication']['drawingFiles'], 'technical-drawing');
    $push($form['fabrication']['templateFiles'], 'site-template');
    return $out;
}

function extension_of(string $name): string
{
    $i = strrpos($name, '.');
    return $i !== false ? js_lower(substr($name, $i)) : '';
}

function describe_accepted(array $limits): string
{
    $names = [];
    foreach ($limits['extensions'] as $e) {
        $n = $e === '.jpeg' ? 'JPG' : js_upper(js_replace_first($e, '.', ''));
        if (!in_array($n, $names, true)) $names[] = $n;
    }
    if (count($names) > 1) return implode(', ', array_slice($names, 0, -1)) . ' or ' . $names[count($names) - 1];
    return $names[0] ?? '';
}

/** Checks a file's declared name/type/size against the limits. Returns an error message or null. */
function check_file_against_limits(array $file, array $limits): ?string
{
    $ext = extension_of($file['name']);
    if (!in_array($ext, $limits['extensions'], true)) {
        return "\"{$file['name']}\" is not a supported file type. Please upload " . describe_accepted($limits) . '.';
    }
    if ($file['type'] !== '' && !in_array($file['type'], $limits['mimeTypes'], true)) {
        return "\"{$file['name']}\" is not a supported file type. Please upload " . describe_accepted($limits) . '.';
    }
    if ($file['size'] <= 0) return "\"{$file['name']}\" appears to be empty.";
    if ($file['size'] > $limits['maxFileMb'] * 1024 * 1024) {
        return "\"{$file['name']}\" is larger than " . js_num_str($limits['maxFileMb']) . ' MB. Please upload a smaller file.';
    }
    return null;
}

function format_bytes(int|float $bytes): string
{
    if ($bytes < 1024) return js_num_str($bytes) . ' B';
    if ($bytes < 1024 * 1024) return js_to_fixed($bytes / 1024, 0) . ' KB';
    return js_to_fixed($bytes / (1024 * 1024), 1) . ' MB';
}
