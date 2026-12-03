<?php
/**
 * Business validation rules: port of shared/validation.ts. The browser applies the same rules,
 * so every message and path here matches the TypeScript version word for word.
 * Each issue: ['path' => 'contact.email', 'message' => '…', 'step' => 'contact'].
 */
declare(strict_types=1);

namespace Countertop;

const EMAIL_RE = '/^[^' . WS . '@]+@[^' . WS . '@]+\.[^' . WS . '@]{2,}$/uD';
const MAX_MM = 20000;

function is_positive_int(string $raw, int $max): bool
{
    $t = js_trim($raw);
    if (!preg_match('/^\d+$/D', $t)) return false;
    $n = js_number($t);
    return $n >= 1 && $n <= $max;
}

/**
 * @param array $ctx ['catalogue' => array, 'edgeProfiles' => array, 'uploads' => array, 'now' => ?int (ms since epoch)]
 * @return list<array{path:string,message:string,step:string}>
 */
function validate_form(array $form, array $ctx): array
{
    $issues = [];
    $add = function (string $step, string $path, string $message) use (&$issues) {
        $issues[] = ['path' => $path, 'message' => $message, 'step' => $step];
    };
    $unit = $form['dimensions']['unit'];

    /** Validates a measurement; returns mm when valid. */
    $measure = function (string $step, string $path, array $m, string $label, bool $required, bool $allowZero = false) use ($add, $unit): ?float {
        if (is_measurement_empty($m)) {
            if ($required) $add($step, $path, "Please enter the $label.");
            return null;
        }
        if ($unit === '') {
            $add($step, $path, 'Please choose a measurement unit first.');
            return null;
        }
        $r = measurement_to_mm($m, $unit);
        if (!$r['ok']) {
            $add($step, $path, $unit === 'ftin'
                ? "Please enter the $label in feet and inches, e.g. 9 ft 10 1/2 in."
                : "Please enter the $label as a number.");
            return null;
        }
        if ($r['mm'] < 0 || (!$allowZero && $r['mm'] == 0.0)) {
            $add($step, $path, "The $label must be greater than zero.");
            return null;
        }
        if ($r['mm'] > MAX_MM) {
            $add($step, $path, "The $label looks too large — please check the value and unit.");
            return null;
        }
        return $r['mm'];
    };

    // ---------------------------------------------------------------- Contact
    $c = $form['contact'];
    if (js_len(js_trim($c['fullName'])) < 2) $add('contact', 'contact.fullName', 'Please enter your full name.');
    if ($c['role'] === 'other' && js_trim($c['roleOther']) === '') $add('contact', 'contact.roleOther', 'Please tell us your role.');
    if (js_trim($c['mobile']['number']) === '') {
        $add('contact', 'contact.mobile', 'Please enter your mobile number.');
    } elseif (find_country($c['mobile']['country']) === null) {
        $add('contact', 'contact.mobile', 'Please choose the country code for your mobile number.');
    } elseif (to_e164($c['mobile']['country'], $c['mobile']['number']) === null) {
        $add('contact', 'contact.mobile', 'Please enter a valid mobile number (digits only, without the country code).');
    }
    if (!$c['whatsappSameAsMobile'] && js_trim($c['whatsapp']['number']) !== '') {
        if (find_country($c['whatsapp']['country']) === null || to_e164($c['whatsapp']['country'], $c['whatsapp']['number']) === null) {
            $add('contact', 'contact.whatsapp', 'Please enter a valid WhatsApp number, or leave it blank.');
        }
    }
    if (js_trim($c['email']) === '') $add('contact', 'contact.email', 'Please enter your email address.');
    elseif (!preg_match(EMAIL_RE, js_trim($c['email']))) $add('contact', 'contact.email', 'Please enter a valid email address, e.g. name@example.com.');
    if (js_trim($c['address']) === '') $add('contact', 'contact.address', 'Please enter the project address.');
    if (js_trim($c['city']) === '') $add('contact', 'contact.city', 'Please enter the city.');
    if (find_country($c['country']) === null) $add('contact', 'contact.country', 'Please select the country.');
    if ($c['preferredContact'] === 'whatsapp' && !$c['whatsappSameAsMobile'] && js_trim($c['whatsapp']['number']) === '') {
        $add('contact', 'contact.preferredContact', 'Please add a WhatsApp number above, or tick "Same as mobile number".');
    }

    // ---------------------------------------------------------------- Project
    $p = $form['project'];
    if ($p['projectType'] === 'other' && js_trim($p['projectTypeOther']) === '') $add('project', 'project.projectTypeOther', 'Please describe the project type.');
    if (in_array('other', $p['applications'], true) && js_trim($p['applicationOther']) === '') $add('project', 'project.applicationOther', 'Please describe the application.');
    if ($p['installDate'] !== '') {
        $d = install_date_ms($p['installDate']);
        $now = $ctx['now'] ?? (int) floor(microtime(true) * 1000);
        if ($d === null) $add('project', 'project.installDate', 'Please enter a valid date.');
        elseif ($d < $now - 36 * 3600 * 1000) $add('project', 'project.installDate', 'The installation date is in the past — please check it.');
    }
    if (js_trim($p['pieceCount']) === '') $add('project', 'project.pieceCount', 'Please tell us how many countertop pieces you need.');
    elseif (!is_positive_int($p['pieceCount'], 100)) $add('project', 'project.pieceCount', 'Please enter a whole number between 1 and 100.');
    if ($p['installationType'] === 'other' && js_trim($p['installationTypeOther']) === '') $add('project', 'project.installationTypeOther', 'Please describe the installation.');

    // ---------------------------------------------------------------- Surface
    $s = $form['surface'];
    $catalogue = $ctx['catalogue'];
    if (js_trim($s['productName']) === '') $add('surface', 'surface.productName', 'Please enter or choose your Artizia product / colour.');
    if ($s['productId'] !== '' && find_product($catalogue, $s['productId']) === null) $add('surface', 'surface.productName', 'This product is no longer in our list — please choose again.');
    $finishes = available_finishes($catalogue, $s['productId']);
    if ($s['finish'] !== '' && count($finishes) > 0 && $s['finish'] !== 'unsure'
        && array_find_first($finishes, fn ($f) => $f['id'] === $s['finish']) === null) {
        $add('surface', 'surface.finish', 'Please choose one of the finishes listed for this product.');
    }
    if ($s['slabSelection'] === 'specific' && js_trim($s['slabReference']) === '') $add('surface', 'surface.slabReference', 'Please enter the slab or batch reference.');
    if (js_trim($s['quantityValue']) !== '') {
        $q = parse_decimal($s['quantityValue']);
        if ($q === null || $q <= 0) $add('surface', 'surface.quantityValue', 'Please enter the quantity as a number.');
        elseif ($s['quantityUnit'] === '' || $s['quantityUnit'] === 'unsure') $add('surface', 'surface.quantityUnit', 'Please choose slabs, square feet or square metres.');
    }

    // ---------------------------------------------------------------- Dimensions
    $dims = $form['dimensions'];
    if ($unit === '') $add('dimensions', 'dimensions.unit', 'Please choose how you would like to provide your measurements.');
    if (count($dims['pieces']) === 0) $add('dimensions', 'dimensions.pieces', 'Please add at least one countertop piece.');
    foreach ($dims['pieces'] as $i => $piece) {
        $base = "dimensions.pieces.$i";
        $rect = $piece['shape'] === 'rectangular';
        $measure('dimensions', "$base.length", $piece['length'], 'length', $rect && $unit !== '');
        $measure('dimensions', "$base.width", $piece['width'], 'width / depth', $rect && $unit !== '');
        if (!is_positive_int($piece['quantity'], 100)) $add('dimensions', "$base.quantity", 'Please enter a quantity between 1 and 100.');
        if (!$rect && count($piece['drawingFiles']) === 0 && js_trim($piece['notes']) === '') {
            $add('dimensions', "$base.drawingFiles", 'For non-rectangular pieces, please upload a drawing or describe every side in the notes.');
        }
    }

    // ---------------------------------------------------------------- Cutouts
    $cut = $form['cutouts'];
    if ($cut['noneRequired'] === null) {
        $add('cutouts', 'cutouts.noneRequired', 'Please select the cutouts you need, or "No cutouts required".');
    } elseif ($cut['noneRequired'] === false) {
        if (count($cut['items']) === 0) $add('cutouts', 'cutouts.noneRequired', 'Please add at least one cutout, or select "No cutouts required".');
        $pieceIds = array_map(fn ($pc) => $pc['id'], $dims['pieces']);
        foreach ($cut['items'] as $i => $item) {
            $base = "cutouts.items.$i";
            if ($item['type'] === 'other' && js_trim($item['typeOther']) === '') $add('cutouts', "$base.typeOther", 'Please describe this cutout.');
            if (count($dims['pieces']) > 1 && !in_array($item['pieceId'], $pieceIds, true)) $add('cutouts', "$base.pieceId", 'Please choose which countertop piece this cutout is in.');
            if (!is_positive_int($item['quantity'], 50)) $add('cutouts', "$base.quantity", 'Please enter a quantity between 1 and 50.');
            if ($item['shape'] === 'circular') {
                $measure('cutouts', "$base.diameter", $item['diameter'], 'diameter', true);
            } elseif ($item['shape'] === 'rectangular' || $item['shape'] === 'oval') {
                $measure('cutouts', "$base.length", $item['length'], 'cutout length', true);
                $measure('cutouts', "$base.width", $item['width'], 'cutout width', true);
            } elseif (count($item['drawingFiles']) === 0 && js_trim($item['notes']) === '') {
                $add('cutouts', "$base.drawingFiles", 'For a custom-shaped cutout, please upload a drawing or describe it in the notes.');
            }
            if ($item['reference'] === 'drawing') {
                if (count($item['drawingFiles']) === 0 && js_trim($item['notes']) === '') {
                    $add('cutouts', "$base.drawingFiles", 'Please upload a drawing showing the cutout position, or describe it in the notes.');
                }
                $measure('cutouts', "$base.x", $item['x'], 'distance from the left edge', false, true);
                $measure('cutouts', "$base.y", $item['y'], 'distance from the front edge', false, true);
            } else {
                $measure('cutouts', "$base.x", $item['x'], 'distance from the left edge (X)', true, true);
                $measure('cutouts', "$base.y", $item['y'], 'distance from the front edge (Y)', true, true);
            }
        }
    }

    // ---------------------------------------------------------------- Thickness
    $t = $form['thickness'];
    $thicknesses = available_thicknesses($catalogue, $s['productId']);
    if ($t['choice'] === '') $add('thickness', 'thickness.choice', 'Please choose a thickness, or select "Not sure — please advise".');
    elseif ($t['choice'] === 'custom') {
        $v = parse_decimal($t['customValue']);
        if (js_trim($t['customValue']) === '') $add('thickness', 'thickness.customValue', 'Please enter the thickness you need in millimetres.');
        elseif ($v === null || $v <= 0 || $v > 300) $add('thickness', 'thickness.customValue', 'Please enter the thickness in millimetres, e.g. 20.');
    } elseif ($t['choice'] !== 'unsure') {
        $n = js_number($t['choice']);
        $listed = false;
        foreach ($thicknesses as $th) if (!is_nan($n) && $th == $n) { $listed = true; break; }
        if (!$listed) $add('thickness', 'thickness.choice', 'That thickness is not listed for the selected surface — please choose again.');
    }

    // ---------------------------------------------------------------- Edge
    $e = $form['edge'];
    $profiles = enabled_edge_profiles($ctx['edgeProfiles']);
    if ($e['profileId'] === '') $add('edge', 'edge.profileId', 'Please choose an edge profile, or "Not sure — help me choose".');
    elseif ($e['profileId'] !== 'help' && array_find_first($profiles, fn ($pr) => $pr['id'] === $e['profileId']) === null) {
        $add('edge', 'edge.profileId', 'Please choose one of the edge profiles shown.');
    }

    // ---------------------------------------------------------------- Fabrication
    $f = $form['fabrication'];
    if ($f['backsplash'] === 'yes') {
        $measure('fabrication', 'fabrication.backsplashHeight', $f['backsplashHeight'], 'backsplash height', false);
    }
    if (js_trim($f['finishedEdges']) !== '' && !preg_match('/^\d{1,3}$/D', js_trim($f['finishedEdges']))) {
        $add('fabrication', 'fabrication.finishedEdges', 'Please enter a whole number, or leave this blank.');
    }

    // ---------------------------------------------------------------- Files (metadata)
    $uploads = $ctx['uploads'];
    $files = collect_file_refs($form);
    if (count($files) > $uploads['maxFiles']) {
        $add('fabrication', 'fabrication.drawingFiles', 'You can attach up to ' . js_num_str($uploads['maxFiles']) . ' files in total — please remove ' . js_num_str(count($files) - $uploads['maxFiles']) . '.');
    }
    foreach ($files as $file) {
        $err = check_file_against_limits($file['ref'], $uploads);
        if ($err !== null) $add(step_for_category($file['category']), path_for_file($form, $file['category'], $file['relatedId']), $err);
    }

    // ---------------------------------------------------------------- Review
    if (!$form['confirmAccuracy']) $add('review', 'confirmAccuracy', 'Please confirm the information is accurate to the best of your knowledge.');

    return $issues;
}

/**
 * The install date as JavaScript reads `new Date(`${ymd}T23:59:59Z`)`: milliseconds since the epoch,
 * or null when JavaScript would give an invalid date. Day numbers past the month's end roll over
 * (31 April = 1 May), as in JavaScript.
 */
function install_date_ms(string $ymd): ?int
{
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $ymd, $m)) return null;
    $y = (int) $m[1];
    $mo = (int) $m[2];
    $d = (int) $m[3];
    if ($mo < 1 || $mo > 12 || $d < 1 || $d > 31) return null;
    $dt = (new \DateTimeImmutable('@0'))->setTimezone(new \DateTimeZone('UTC'))->setDate($y, $mo, $d)->setTime(23, 59, 59);
    return $dt->getTimestamp() * 1000;
}

function step_for_category(string $category): string
{
    return match ($category) {
        'surface-reference' => 'surface',
        'piece-drawing' => 'dimensions',
        'cutout-drawing' => 'cutouts',
        'edge-reference' => 'edge',
        default => 'fabrication',
    };
}

function path_for_file(array $form, string $category, ?string $relatedId): string
{
    return match ($category) {
        'surface-reference' => 'surface.referenceFiles',
        'piece-drawing' => 'dimensions.pieces.' . array_find_index($form['dimensions']['pieces'], fn ($p) => $p['id'] === $relatedId) . '.drawingFiles',
        'cutout-drawing' => 'cutouts.items.' . array_find_index($form['cutouts']['items'], fn ($c) => $c['id'] === $relatedId) . '.drawingFiles',
        'edge-reference' => 'edge.referenceFiles',
        'site-template' => 'fabrication.templateFiles',
        default => 'fabrication.drawingFiles',
    };
}
