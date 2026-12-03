<?php
// Usage: php tests/php/pdf-smoke.php form.json out.pdf [catalogue.json]
// Builds the record and PDF for a form, as the API does, to check the PDF engine by eye and with a parser.
declare(strict_types=1);
namespace Countertop;
require __DIR__ . '/../../php/private/lib/load.php';
require __DIR__ . '/../../php/private/lib/pdf.php';
require __DIR__ . '/../../php/private/lib/spec_pdf.php';
mb_internal_encoding('UTF-8');
$root = dirname(__DIR__, 2);
$form = json_decode(file_get_contents($argv[1]), true);
$catalogue = assert_catalogue(json_decode(file_get_contents($argv[3] ?? "$root/config/catalogue.json"), true));
$edges = assert_edge_profiles(json_decode(file_get_contents("$root/config/edge-profiles.json"), true));
$record = build_submission_record($form, ['catalogue' => $catalogue, 'edgeProfiles' => $edges, 'reference' => 'ART-261203-7K3QF', 'submittedAt' => '2026-12-03T09:30:00.000Z']);
$t = microtime(true);
$pdf = generate_spec_pdf($record, spec_sections($record, 'Asia/Kolkata'), [
    'timeZone' => 'Asia/Kolkata',
    'fontRegular' => getenv('NO_FONTS') ? null : "$root/assets/fonts/OpenSans-Regular.ttf",
    'fontBold' => getenv('NO_FONTS') ? null : "$root/assets/fonts/OpenSans-Bold.ttf",
    'logo' => "$root/assets/artizia-logo.png",
]);
file_put_contents($argv[2], $pdf);
fwrite(STDERR, sprintf("%d bytes in %.0f ms\n", strlen($pdf), (microtime(true) - $t) * 1000));
