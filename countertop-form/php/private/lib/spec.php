<?php
/**
 * Port of shared/spec.ts and shared/geometry.ts. Turns form data into:
 *   1. the structured submission record (stored, sent to webhooks), and
 *   2. the readable sections shown in the email, the PDF and the admin page.
 */
declare(strict_types=1);

namespace Countertop;

// ------------------------------------------------------------------ Geometry (shared/geometry.ts)

function cutout_geometry(array $cutout, string $unit): array
{
    $circle = $cutout['shape'] === 'circular';
    $d = $circle ? mm_or_null($cutout['diameter'], $unit) : null;
    return [
        'lengthMm' => $circle ? $d : mm_or_null($cutout['length'], $unit),
        'widthMm' => $circle ? $d : mm_or_null($cutout['width'], $unit),
        'xMm' => mm_or_null($cutout['x'], $unit),
        'yMm' => mm_or_null($cutout['y'], $unit),
    ];
}

/** Non-blocking checks: does the cutout, as described, fit inside its piece? */
function cutout_warnings(array $cutout, ?array $piece, string $unit): array
{
    if ($piece === null || $cutout['reference'] === 'drawing' || $cutout['shape'] === 'custom') return [];
    $g = cutout_geometry($cutout, $unit);
    $pl = $piece['shape'] === 'rectangular' ? mm_or_null($piece['length'], $unit) : null;
    $pw = $piece['shape'] === 'rectangular' ? mm_or_null($piece['width'], $unit) : null;
    if ($g['xMm'] === null || $g['yMm'] === null || $g['lengthMm'] === null || $g['widthMm'] === null) return [];
    $centred = $cutout['reference'] === 'centre';
    $left = $centred ? $g['xMm'] - $g['lengthMm'] / 2 : $g['xMm'];
    $right = $centred ? $g['xMm'] + $g['lengthMm'] / 2 : $g['xMm'] + $g['lengthMm'];
    $front = $centred ? $g['yMm'] - $g['widthMm'] / 2 : $g['yMm'];
    $back = $centred ? $g['yMm'] + $g['widthMm'] / 2 : $g['yMm'] + $g['widthMm'];
    $w = [];
    if ($left < 0) $w[] = 'With these numbers the cutout would extend past the left edge.';
    if ($front < 0) $w[] = 'With these numbers the cutout would extend past the front edge.';
    if ($pl !== null && $right > $pl) $w[] = 'With these numbers the cutout would extend past the right end of the countertop.';
    if ($pw !== null && $back > $pw) $w[] = 'With these numbers the cutout would extend past the back edge.';
    if ($pw !== null && $g['widthMm'] >= $pw) $w[] = 'The cutout is as deep as (or deeper than) the countertop.';
    return $w;
}

// ------------------------------------------------------------------ Submission record

function mrec(array $m, string $unit): ?array
{
    if (is_measurement_empty($m)) return null;
    $mm = mm_or_null($m, $unit);
    return ['entered' => format_entered($m, $unit), 'mm' => $mm === null ? null : num_out(js_round($mm, 1)), 'display' => format_for_team($m, $unit)];
}

function with_other(array $options, string $value, string $other): string
{
    if ($value === '') return '';
    if ($value === 'other') return js_trim($other) !== '' ? 'Other — ' . js_trim($other) : 'Other';
    return label_for($options, $value);
}

function piece_label(string $name, int $index): string
{
    $n = js_trim($name);
    return $n !== '' ? $n : 'Piece ' . ($index + 1);
}

/** @param array $ctx ['catalogue', 'edgeProfiles', 'reference' => ?string, 'submittedAt' => ?string] */
function build_submission_record(array $form, array $ctx): array
{
    $unit = $form['dimensions']['unit'];
    $c = $form['contact'];
    $p = $form['project'];
    $s = $form['surface'];
    $product = find_product($ctx['catalogue'], $s['productId']);
    $files = collect_file_refs($form);
    $fileNames = fn (array $refs) => array_map(fn ($f) => $f['name'], $refs);
    $piecesIn = $form['dimensions']['pieces'];

    $pieces = [];
    foreach ($piecesIn as $i => $piece) {
        $q = js_number($piece['quantity']);
        $qty = js_truthy_num($q) ? $q : 1.0;
        $rect = $piece['shape'] === 'rectangular';
        $a = $rect ? area_sqm(mm_or_null($piece['length'], $unit), mm_or_null($piece['width'], $unit), $qty) : null;
        $pieces[] = [
            'index' => $i + 1,
            'id' => $piece['id'],
            'name' => piece_label($piece['name'], $i),
            'shape' => $piece['shape'],
            'shapeLabel' => label_for(options('PIECE_SHAPE_OPTIONS'), $piece['shape']),
            'length' => mrec($piece['length'], $unit),
            'width' => mrec($piece['width'], $unit),
            'quantity' => num_out($qty),
            'areaSqm' => $a === null ? null : num_out(js_round($a, 3)),
            'notes' => js_trim($piece['notes']),
            'files' => $rect ? [] : $fileNames($piece['drawingFiles']),
        ];
    }
    $areas = array_values(array_filter(array_map(fn ($pc) => $pc['areaSqm'], $pieces), fn ($a) => $a !== null));
    $totalArea = null;
    if (count($areas) > 0) {
        $sum = 0.0;
        foreach ($areas as $a) $sum += $a;
        $totalArea = num_out(js_round($sum, 3));
    }

    $cutoutsRequired = $form['cutouts']['noneRequired'] === false;
    $cutouts = [];
    if ($cutoutsRequired) {
        foreach ($form['cutouts']['items'] as $i => $item) {
            $pieceIdx = array_find_index($piecesIn, fn ($pc) => $pc['id'] === $item['pieceId']);
            $resolvedIdx = $pieceIdx >= 0 ? $pieceIdx : (count($piecesIn) === 1 ? 0 : -1);
            $piece = $resolvedIdx >= 0 ? $piecesIn[$resolvedIdx] : null;
            $circle = $item['shape'] === 'circular';
            $sized = $item['shape'] !== 'custom';
            $q = js_number($item['quantity']);
            $cutouts[] = [
                'index' => $i + 1,
                'id' => $item['id'],
                'type' => $item['type'],
                'typeLabel' => $item['type'] === 'other' && js_trim($item['typeOther']) !== '' ? 'Other — ' . js_trim($item['typeOther']) : cutout_type_short($item['type']),
                'pieceIndex' => $resolvedIdx >= 0 ? $resolvedIdx + 1 : null,
                'pieceName' => $piece !== null ? piece_label($piece['name'], $resolvedIdx) : '',
                'quantity' => num_out(js_truthy_num($q) ? $q : 1.0),
                'shape' => $item['shape'],
                'shapeLabel' => label_for(options('CUTOUT_SHAPE_OPTIONS'), $item['shape']),
                'length' => $sized && !$circle ? mrec($item['length'], $unit) : null,
                'width' => $sized && !$circle ? mrec($item['width'], $unit) : null,
                'diameter' => $circle ? mrec($item['diameter'], $unit) : null,
                'reference' => $item['reference'],
                'referenceLabel' => label_for(options('CUTOUT_REFERENCE_OPTIONS'), $item['reference']),
                'x' => mrec($item['x'], $unit),
                'y' => mrec($item['y'], $unit),
                'notes' => js_trim($item['notes']),
                'warnings' => cutout_warnings($item, $piece, $unit),
                'files' => $fileNames($item['drawingFiles']),
            ];
        }
    }

    $th = $form['thickness'];
    $thicknessChoice = $th['choice'] === 'custom' ? 'custom' : ($th['choice'] === 'unsure' ? 'unsure' : ($th['choice'] !== '' ? 'standard' : ''));
    $thicknessMm = null;
    if ($thicknessChoice === 'standard') {
        $thicknessMm = js_number($th['choice']);
    } elseif ($thicknessChoice === 'custom') {
        $v = js_number(js_replace_first($th['customValue'], ',', '.'));
        $thicknessMm = js_truthy_num($v) ? $v : null;
    }
    $thicknessDisplay = match ($thicknessChoice) {
        'standard' => "{$th['choice']} mm",
        'custom' => 'Custom requirement — ' . js_trim($th['customValue']) . ' mm',
        'unsure' => 'Not sure — please advise',
        default => '',
    };

    $edge = array_find_first($ctx['edgeProfiles'], fn ($e) => $e['id'] === $form['edge']['profileId']);
    $f = $form['fabrication'];

    $quantity = '';
    if ($s['quantityUnit'] === 'unsure') $quantity = 'Not sure — please calculate from dimensions';
    elseif (js_trim($s['quantityValue']) !== '') $quantity = js_trim($s['quantityValue']) . ' ' . label_for(options('QUANTITY_UNIT_OPTIONS'), $s['quantityUnit']);

    if ($c['whatsappSameAsMobile']) {
        $whatsapp = ['display' => format_phone($c['mobile']['country'], $c['mobile']['number']) . ' (same as mobile)', 'e164' => to_e164($c['mobile']['country'], $c['mobile']['number'])];
    } elseif (js_trim($c['whatsapp']['number']) !== '') {
        $whatsapp = ['display' => format_phone($c['whatsapp']['country'], $c['whatsapp']['number']), 'e164' => to_e164($c['whatsapp']['country'], $c['whatsapp']['number'])];
    } else {
        $whatsapp = null;
    }

    $pieceCount = js_number($p['pieceCount']);

    return [
        'schemaVersion' => 1,
        'reference' => $ctx['reference'] ?? null,
        'submittedAt' => $ctx['submittedAt'] ?? null,
        'client' => [
            'fullName' => js_trim($c['fullName']),
            'company' => js_trim($c['company']),
            'role' => with_other(options('ROLE_OPTIONS'), $c['role'], $c['roleOther']),
            'mobile' => ['display' => format_phone($c['mobile']['country'], $c['mobile']['number']), 'e164' => to_e164($c['mobile']['country'], $c['mobile']['number'])],
            'whatsapp' => $whatsapp,
            'email' => js_trim($c['email']),
            'address' => js_trim($c['address']),
            'city' => js_trim($c['city']),
            'state' => js_trim($c['state']),
            'country' => ['code' => $c['country'], 'name' => country_name($c['country'])],
            'preferredContact' => label_for(options('CONTACT_METHOD_OPTIONS'), $c['preferredContact']),
        ],
        'project' => [
            'projectName' => js_trim($p['projectName']),
            'projectType' => with_other(options('PROJECT_TYPE_OPTIONS'), $p['projectType'], $p['projectTypeOther']),
            'applications' => array_map(fn ($a) => with_other(options('APPLICATION_OPTIONS'), $a, $p['applicationOther']), $p['applications']),
            'stage' => label_for(options('STAGE_OPTIONS'), $p['stage']),
            'expectedInstallDate' => $p['installDate'],
            'pieceCount' => js_truthy_num($pieceCount) ? num_out($pieceCount) : null,
            'installationType' => with_other(options('INSTALLATION_TYPE_OPTIONS'), $p['installationType'], $p['installationTypeOther']),
            'existingMaterial' => $p['installationType'] === 'replacement' ? js_trim($p['existingMaterial']) : '',
        ],
        'product' => [
            'catalogueId' => $product !== null ? $product['id'] : null,
            'name' => js_trim($s['productName']),
            'code' => js_trim($s['productCode']),
            'finish' => finish_name($ctx['catalogue'], $s['finish']),
            'slabSelection' => label_for(options('SLAB_SELECTION_OPTIONS'), $s['slabSelection']),
            'slabReference' => $s['slabSelection'] === 'specific' ? js_trim($s['slabReference']) : '',
            'quantity' => $quantity,
            'preferences' => js_trim($s['preferences']),
        ],
        'dimensions' => [
            'unit' => $unit,
            'unitLabel' => $unit !== '' ? unit_label($unit) : '',
            'pieces' => $pieces,
            'totalAreaSqm' => $totalArea,
        ],
        'cutouts' => ['required' => $cutoutsRequired, 'items' => $cutouts],
        'thickness' => ['choice' => $thicknessChoice, 'mm' => num_out($thicknessMm), 'display' => $thicknessDisplay, 'notes' => js_trim($th['notes'])],
        'edgeProfile' => [
            'id' => $form['edge']['profileId'],
            'name' => $form['edge']['profileId'] === 'help' ? 'Not sure — help me choose' : ($edge['name'] ?? $form['edge']['profileId']),
            'path' => $edge['path'] ?? null,
            'customRequirement' => js_trim($form['edge']['customRequirement']),
        ],
        'fabrication' => [
            'edgeFinishNotes' => js_trim($f['edgeFinishNotes']),
            'backsplash' => label_for(options('YES_NO_UNSURE_OPTIONS'), $f['backsplash']),
            'backsplashHeight' => $f['backsplash'] === 'yes' ? mrec($f['backsplashHeight'], $unit) : null,
            'waterfallEdge' => label_for(options('YES_NO_UNSURE_OPTIONS'), $f['waterfall']),
            'waterfallNotes' => $f['waterfall'] === 'yes' || $f['waterfall'] === 'unsure' ? js_trim($f['waterfallNotes']) : '',
            'finishedEdges' => js_trim($f['finishedEdges']),
            'drilling' => js_trim($f['drilling']),
            'notches' => js_trim($f['notches']),
            'instructions' => js_trim($f['instructions']),
        ],
        'files' => array_map(fn ($cf) => [
            'id' => $cf['ref']['id'],
            'category' => $cf['category'],
            'categoryLabel' => file_category_label($cf['category']),
            'relatedTo' => related_name($form, $cf['relatedId']),
            'name' => $cf['ref']['name'],
            'size' => $cf['ref']['size'],
            'mime' => $cf['ref']['type'],
        ], $files),
    ];
}

function related_name(array $form, ?string $id): ?string
{
    if ($id === null || $id === '') return null;
    $pi = array_find_index($form['dimensions']['pieces'], fn ($p) => $p['id'] === $id);
    if ($pi >= 0) return piece_label($form['dimensions']['pieces'][$pi]['name'], $pi);
    $ci = array_find_index($form['cutouts']['items'], fn ($c) => $c['id'] === $id);
    if ($ci >= 0) return 'Cutout ' . ($ci + 1) . ' (' . cutout_type_short($form['cutouts']['items'][$ci]['type']) . ')';
    return null;
}

// ------------------------------------------------------------------ Dates (en-GB, as Intl.DateTimeFormat prints them)

const MONTHS_GB = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

/** Short zone names that en-GB prints by name; every other zone is printed as an offset, e.g. GMT+5:30. */
const ZONE_NAMES_GB = ['UTC', 'GMT', 'BST', 'CET', 'CEST', 'EET', 'EEST', 'WET', 'WEST'];
const GULF_ZONES = ['Asia/Dubai', 'Asia/Muscat'];

/** "9 Sept 2026, 17:30 GMT+5:30" — matches formatDateTime() in shared/spec.ts. */
function format_date_time(string $iso, string $timeZone = 'UTC'): string
{
    try {
        $date = new \DateTimeImmutable($iso);
    } catch (\Exception) {
        return $iso;
    }
    if ($timeZone === '') $timeZone = 'UTC';
    try {
        $tz = new \DateTimeZone($timeZone);
    } catch (\Exception) {
        return $date->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.v\Z');
    }
    $local = $date->setTimezone($tz);
    $abbr = $local->format('T');
    $offset = $local->getOffset();
    if ($timeZone === 'UTC' || $timeZone === 'Etc/UTC') $zone = 'UTC';
    elseif (in_array($tz->getName(), GULF_ZONES, true)) $zone = 'GST';
    elseif (in_array($abbr, ZONE_NAMES_GB, true) && $abbr !== 'UTC') $zone = $abbr;
    elseif ($offset === 0) $zone = 'GMT';
    else {
        $sign = $offset < 0 ? '-' : '+';
        $abs = abs($offset);
        $h = intdiv($abs, 3600);
        $min = intdiv($abs % 3600, 60);
        $zone = "GMT$sign$h" . ($min ? ':' . str_pad((string) $min, 2, '0', STR_PAD_LEFT) : '');
    }
    return $local->format('j') . ' ' . MONTHS_GB[(int) $local->format('n') - 1] . ' ' . (int) $local->format('Y') . ', ' . $local->format('H:i') . " $zone";
}

/** "5 Jan 2026" — matches formatDateOnly() in shared/spec.ts. */
function format_date_only(string $ymd): string
{
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $ymd, $m)) return $ymd;
    $ms = install_date_ms($ymd);
    if ($ms === null) return $ymd;
    $d = (new \DateTimeImmutable('@' . intdiv($ms, 1000)))->setTimezone(new \DateTimeZone('UTC'));
    return $d->format('j') . ' ' . MONTHS_GB[(int) $d->format('n') - 1] . ' ' . (int) $d->format('Y');
}

// ------------------------------------------------------------------ Readable sections

function dash(?string $v): string
{
    return ($v !== null && js_trim($v) !== '') ? $v : '—';
}

/** @param list<array{0:string,1:?string}> $pairs */
function spec_rows(array $pairs, bool $keepEmpty = false): array
{
    $out = [];
    foreach ($pairs as [$label, $value]) {
        if ($keepEmpty || ($value !== null && js_trim($value) !== '')) $out[] = [$label, dash($value)];
    }
    return $out;
}

function spec_sections(array $r, string $timeZone = 'UTC'): array
{
    $sections = [];

    if (!empty($r['reference'])) {
        $sections[] = [
            'id' => 'submission', 'step' => 'review', 'title' => 'Submission', 'tables' => [],
            'rows' => spec_rows([
                ['Reference number', $r['reference']],
                ['Submitted', !empty($r['submittedAt']) ? format_date_time($r['submittedAt'], $timeZone) : ''],
            ]),
        ];
    }

    $cl = $r['client'];
    $sections[] = [
        'id' => 'client', 'step' => 'contact', 'title' => 'Client Information', 'tables' => [],
        'rows' => spec_rows([
            ['Full name', $cl['fullName']],
            ['Company / studio', $cl['company']],
            ['Role', $cl['role']],
            ['Mobile', $cl['mobile']['display']],
            ['WhatsApp', $cl['whatsapp']['display'] ?? null],
            ['Email', $cl['email']],
            ['Project address', $cl['address']],
            ['City', $cl['city']],
            ['State / region', $cl['state']],
            ['Country', $cl['country']['name']],
            ['Preferred contact', $cl['preferredContact']],
        ]),
    ];

    $pr = $r['project'];
    $sections[] = [
        'id' => 'project', 'step' => 'project', 'title' => 'Project Details', 'tables' => [],
        'rows' => spec_rows([
            ['Project name', $pr['projectName']],
            ['Project type', $pr['projectType']],
            ['Application', implode(', ', $pr['applications'])],
            ['Project stage', $pr['stage']],
            ['Expected installation', $pr['expectedInstallDate'] !== '' ? format_date_only($pr['expectedInstallDate']) : ''],
            ['Number of countertop pieces', $pr['pieceCount'] ? js_num_str($pr['pieceCount']) : ''],
            ['New or replacement', $pr['installationType']],
            ['Existing countertop material', $pr['existingMaterial']],
        ]),
    ];

    $pd = $r['product'];
    $sections[] = [
        'id' => 'product', 'step' => 'surface', 'title' => 'Product Selection', 'tables' => [],
        'rows' => spec_rows([
            ['Product / colour', $pd['name']],
            ['Product code', $pd['code']],
            ['Surface finish', $pd['finish']],
            ['Slab selection', $pd['slabSelection']],
            ['Slab / batch reference', $pd['slabReference']],
            ['Quantity required', $pd['quantity']],
            ['Additional preferences', $pd['preferences']],
        ]),
    ];

    $dims = $r['dimensions'];
    $pieceRows = array_map(fn ($pc) => [
        js_num_str($pc['index']),
        $pc['name'],
        $pc['shapeLabel'],
        $pc['length']['display'] ?? '—',
        $pc['width']['display'] ?? '—',
        js_num_str($pc['quantity']),
        $pc['areaSqm'] !== null ? format_area((float) $pc['areaSqm']) : ($pc['shape'] === 'rectangular' ? '—' : 'See drawing'),
    ], $dims['pieces']);
    $sections[] = [
        'id' => 'dimensions', 'step' => 'dimensions', 'title' => 'Countertop Pieces & Dimensions',
        'rows' => spec_rows([
            ['Measurement unit', $dims['unitLabel']],
            ['Total approximate area', $dims['totalAreaSqm'] !== null ? format_area((float) $dims['totalAreaSqm']) : ''],
        ]),
        'tables' => [[
            'title' => 'Pieces',
            'columns' => ['#', 'Piece / location', 'Shape', 'Length', 'Width / depth', 'Qty', 'Approx. area'],
            'rows' => $pieceRows,
            'footnotes' => array_map(fn ($pc) => array_merge(
                $pc['notes'] !== '' ? ["Notes: {$pc['notes']}"] : [],
                count($pc['files']) ? ['Drawing: ' . implode(', ', $pc['files'])] : [],
            ), $dims['pieces']),
        ]],
        'note' => 'Areas are approximate and do not replace a final site measurement.',
    ];

    if (!$r['cutouts']['required']) {
        $sections[] = ['id' => 'cutouts', 'step' => 'cutouts', 'title' => 'Cutouts', 'tables' => [], 'rows' => [['Cutouts', 'No cutouts required']]];
    } else {
        $items = $r['cutouts']['items'];
        $sections[] = [
            'id' => 'cutouts', 'step' => 'cutouts', 'title' => 'Cutout Dimensions & Positions', 'rows' => [],
            'tables' => [[
                'title' => 'Cutouts',
                'columns' => ['#', 'Type', 'Piece', 'Qty', 'Shape', 'Size', 'Reference point', 'X — from left edge', 'Y — from front edge'],
                'rows' => array_map(fn ($ct) => [
                    js_num_str($ct['index']),
                    $ct['typeLabel'],
                    $ct['pieceName'] !== '' ? $ct['pieceName'] : '—',
                    js_num_str($ct['quantity']),
                    $ct['shapeLabel'],
                    $ct['diameter'] !== null ? 'Ø ' . $ct['diameter']['display']
                        : (($ct['length'] !== null || $ct['width'] !== null) ? ($ct['length']['display'] ?? '—') . ' × ' . ($ct['width']['display'] ?? '—') : 'See drawing / notes'),
                    $ct['referenceLabel'],
                    $ct['x']['display'] ?? '—',
                    $ct['y']['display'] ?? '—',
                ], $items),
                'footnotes' => array_map(fn ($ct) => array_merge(
                    $ct['notes'] !== '' ? ["Notes: {$ct['notes']}"] : [],
                    count($ct['files']) ? ['Drawing: ' . implode(', ', $ct['files'])] : [],
                    array_map(fn ($w) => "Check: $w", $ct['warnings']),
                ), $items),
            ]],
            'note' => 'Size (length × width, or diameter) and position (X, Y to the reference point) are recorded separately.',
        ];
    }

    $sections[] = [
        'id' => 'thickness', 'step' => 'thickness', 'title' => 'Thickness', 'tables' => [],
        'rows' => spec_rows([['Slab thickness', $r['thickness']['display']], ['Notes', $r['thickness']['notes']]]),
    ];

    $sections[] = [
        'id' => 'edge', 'step' => 'edge', 'title' => 'Edge Profile', 'tables' => [],
        'rows' => spec_rows([['Selected edge profile', $r['edgeProfile']['name']], ['Custom edge requirements', $r['edgeProfile']['customRequirement']]]),
    ];

    $fb = $r['fabrication'];
    $sections[] = [
        'id' => 'fabrication', 'step' => 'fabrication', 'title' => 'Additional Fabrication Requirements', 'tables' => [],
        'rows' => spec_rows([
            ['Edge finish / special polishing', $fb['edgeFinishNotes']],
            ['Backsplash required', $fb['backsplash']],
            ['Backsplash height', $fb['backsplashHeight']['display'] ?? null],
            ['Waterfall edge required', $fb['waterfallEdge']],
            ['Waterfall details', $fb['waterfallNotes']],
            ['Number of finished edges', $fb['finishedEdges']],
            ['Tap holes / additional drilling', $fb['drilling']],
            ['Special notches, corners or cutouts', $fb['notches']],
            ['Additional instructions', $fb['instructions']],
        ]),
    ];

    $files = $r['files'];
    $section = [
        'id' => 'files', 'step' => 'fabrication', 'title' => 'Uploaded Files', 'rows' => [],
        'tables' => count($files) ? [[
            'title' => 'Files',
            'columns' => ['File', 'Type', 'Related to', 'Size'],
            'rows' => array_map(fn ($fl) => [$fl['name'], $fl['categoryLabel'], $fl['relatedTo'] ?? '—', format_bytes($fl['size'])], $files),
        ]] : [],
    ];
    if (!count($files)) $section['note'] = 'No files uploaded.';
    $sections[] = $section;

    return $sections;
}
