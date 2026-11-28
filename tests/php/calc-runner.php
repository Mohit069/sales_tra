<?php
/* Reads a JSON list of calculation inputs on stdin and prints the PHP engine's results (used by tests/php-calc-parity.ts). */
ini_set('serialize_precision', '-1');
require __DIR__ . '/../../php/artizia-private/lib/calc.php';
$inputs = json_decode(stream_get_contents(STDIN), true);
$out = [];
foreach ($inputs as $in) {
    $out[] = isset($in['__resolve'])
        ? resolve_treatment($in['mode'], $in['a'], $in['b'], $in['country'])
        : calculate($in);
}
echo json_encode($out, JSON_UNESCAPED_UNICODE);
