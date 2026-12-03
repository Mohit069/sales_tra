<?php
/**
 * PHP side of the parity test (tests/php/parity.test.ts): runs every case through the PHP edition
 * and writes the results as JSON, for comparison with the TypeScript results.
 *   php tests/php/parity-runner.php <cases.json> <out.json>
 */
declare(strict_types=1);

use function Countertop\{assert_catalogue, assert_edge_profiles, build_submission_record, format_area, format_date_only,
    format_date_time, format_feet_inches, format_for_team, format_mm, install_date_ms, json_out, measurement_to_mm,
    parse_inches, parse_submission_payload, spec_sections, validate_form, normalise_numbers, render_email_html, render_email_text};

require __DIR__ . '/../../php/private/lib/load.php';
require __DIR__ . '/../../php/private/lib/spec_html.php';
mb_internal_encoding('UTF-8');

$root = dirname(__DIR__, 2);
$readJson = fn (string $f) => json_decode((string) file_get_contents($f), true, 512, JSON_THROW_ON_ERROR);
$catalogues = [
    'empty' => ['finishes' => [], 'thicknessesMm' => [], 'products' => []],
    'real' => assert_catalogue($readJson("$root/config/catalogue.json")),
    'sample' => assert_catalogue($readJson("$root/config/catalogue.sample.json")),
];
$edgeProfiles = assert_edge_profiles($readJson("$root/config/edge-profiles.json"));
$uploads = $readJson("$root/php/private/lib/shared-data.json")['defaultUploadLimits'];

$input = $readJson($argv[1]);
$out = ['payloads' => [], 'units' => [], 'dates' => []];

foreach ($input['payloads'] as $case) {
    $parsed = parse_submission_payload($case['raw']);
    if (is_string($parsed)) {
        $out['payloads'][] = ['status' => $parsed];
        continue;
    }
    $catalogue = $catalogues[$case['catalogue']];
    $result = ['status' => 'ok', 'form' => $parsed['form'], 'meta' => $parsed['meta']];
    $issues = validate_form($parsed['form'], ['catalogue' => $catalogue, 'edgeProfiles' => $edgeProfiles, 'uploads' => $uploads, 'now' => $case['now']]);
    $result['issues'] = $issues;
    if (!$issues) {
        $record = build_submission_record($parsed['form'], ['catalogue' => $catalogue, 'edgeProfiles' => $edgeProfiles, 'reference' => $case['reference'], 'submittedAt' => $case['submittedAt']]);
        $result['record'] = $record;
        $result['sections'] = spec_sections($record, $case['timeZone']);
        $result['recordJson'] = json_out($record);
        $links = $case['reference'] ? ['admin' => "https://example.com/admin/submissions/{$case['reference']}"] : [];
        $result['emailHtml'] = render_email_html($record, $result['sections'], $links);
        $result['emailText'] = render_email_text($record, $result['sections'], $links);
    }
    $out['payloads'][] = $result;
}

foreach ($input['units'] as $u) {
    $m = ['main' => $u['main'], 'inches' => $u['inches']];
    $r = measurement_to_mm($m, $u['unit']);
    $out['units'][] = [
        'mm' => $r['ok'] ? $r['mm'] : null,
        'team' => format_for_team($m, $u['unit']),
        'inches' => parse_inches($u['inches']),
        'fmtMm' => $r['ok'] ? format_mm($r['mm']) : null,
        'fmtFtIn' => $r['ok'] ? format_feet_inches($r['mm']) : null,
        'fmtArea' => $r['ok'] ? format_area($r['mm'] / 1000) : null,
    ];
}

foreach ($input['dates'] as $d) {
    $out['dates'][] = [
        'dateTime' => format_date_time($d['iso'], $d['tz']),
        'dateOnly' => format_date_only($d['ymd']),
        'installMs' => install_date_ms($d['ymd']),
    ];
}

file_put_contents($argv[2], json_out($out));
