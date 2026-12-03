<?php
/**
 * Structural check of untrusted submission payloads: port of shared/schema.ts (a Zod schema).
 * It guarantees shape, types and length limits, drops unknown keys and returns the data in the
 * schema's key order. Business rules live in validation.php.
 *
 * The payload must be decoded with json_decode($json, false) so JSON objects (stdClass) and
 * arrays (PHP lists) can be told apart, exactly as Zod does.
 */
declare(strict_types=1);

namespace Countertop;

final class SchemaError extends \RuntimeException
{
}

const SHORT = 200;
const MEDIUM = 500;
const LONG = 4000;
const MAX_SAFE_INTEGER = 9007199254740991;
const ID_RE = '/^[A-Za-z0-9_-]{1,64}$/D';

function z_fail(): never
{
    throw new SchemaError('invalid');
}

function z_string(int $max, ?string $regex = null): \Closure
{
    return function (mixed $v) use ($max, $regex): string {
        // Zod counts Unicode code points (an emoji is one character), not UTF-16 units.
        if (!is_string($v) || mb_strlen($v, 'UTF-8') > $max) z_fail();
        if ($regex !== null && !preg_match($regex, $v)) z_fail();
        return $v;
    };
}

function z_int_nonnegative(): \Closure
{
    return function (mixed $v): int {
        if (is_int($v)) {
            if ($v < 0 || $v > MAX_SAFE_INTEGER) z_fail();
            return $v;
        }
        if (is_float($v) && is_finite($v) && $v == floor($v) && $v >= 0 && $v <= MAX_SAFE_INTEGER) return (int) $v;
        z_fail();
    };
}

function z_number_nonnegative(): \Closure
{
    return function (mixed $v): float|int {
        if (is_int($v) && $v >= 0) return $v;
        if (is_float($v) && is_finite($v) && $v >= 0) return $v;
        z_fail();
    };
}

function z_boolean(): \Closure
{
    return function (mixed $v): bool {
        if (!is_bool($v)) z_fail();
        return $v;
    };
}

function z_enum(array $values): \Closure
{
    return function (mixed $v) use ($values): string {
        if (!is_string($v) || !in_array($v, $values, true)) z_fail();
        return $v;
    };
}

function z_nullable(\Closure $inner): \Closure
{
    return fn (mixed $v) => $v === null ? null : $inner($v);
}

function z_array(\Closure $item, int $max): \Closure
{
    return function (mixed $v) use ($item, $max): array {
        if (!is_array($v) || count($v) > $max) z_fail();
        return array_map($item, array_values($v));
    };
}

/** @param array<string,\Closure> $fields */
function z_object(array $fields): \Closure
{
    return function (mixed $v) use ($fields): array {
        if (!($v instanceof \stdClass)) z_fail();
        $out = [];
        foreach ($fields as $key => $check) {
            if (!property_exists($v, $key)) z_fail();
            $out[$key] = $check($v->$key);
        }
        return $out;
    };
}

function submission_payload_schema(): \Closure
{
    static $schema = null;
    if ($schema !== null) return $schema;

    $s = fn (int $max) => z_string($max);
    $measurement = z_object(['main' => $s(20), 'inches' => $s(20)]);
    $fileRef = z_object([
        'id' => z_string(64, ID_RE),
        'name' => $s(255),
        'size' => z_int_nonnegative(),
        'type' => $s(120),
    ]);
    $phone = z_object(['country' => $s(4), 'number' => $s(40)]);
    $piece = z_object([
        'id' => z_string(64, ID_RE),
        'name' => $s(SHORT),
        'shape' => z_enum(['rectangular', 'l-shape', 'u-shape', 'irregular']),
        'length' => $measurement,
        'width' => $measurement,
        'quantity' => $s(10),
        'notes' => $s(LONG),
        'drawingFiles' => z_array($fileRef, 20),
    ]);
    $cutout = z_object([
        'id' => z_string(64, ID_RE),
        'type' => z_enum(['sink', 'hob', 'tap', 'other']),
        'typeOther' => $s(SHORT),
        'pieceId' => $s(64),
        'quantity' => $s(10),
        'shape' => z_enum(['rectangular', 'circular', 'oval', 'custom']),
        'length' => $measurement,
        'width' => $measurement,
        'diameter' => $measurement,
        'reference' => z_enum(['centre', 'front-left', 'drawing']),
        'x' => $measurement,
        'y' => $measurement,
        'notes' => $s(LONG),
        'drawingFiles' => z_array($fileRef, 20),
    ]);
    $form = z_object([
        'contact' => z_object([
            'fullName' => $s(SHORT),
            'company' => $s(SHORT),
            'role' => $s(40),
            'roleOther' => $s(SHORT),
            'mobile' => $phone,
            'whatsappSameAsMobile' => z_boolean(),
            'whatsapp' => $phone,
            'email' => $s(254),
            'address' => $s(MEDIUM),
            'city' => $s(SHORT),
            'state' => $s(SHORT),
            'country' => $s(4),
            'preferredContact' => $s(20),
        ]),
        'project' => z_object([
            'projectName' => $s(SHORT),
            'projectType' => $s(40),
            'projectTypeOther' => $s(SHORT),
            'applications' => z_array($s(40), 20),
            'applicationOther' => $s(SHORT),
            'stage' => $s(40),
            'installDate' => $s(10),
            'pieceCount' => $s(10),
            'installationType' => $s(40),
            'installationTypeOther' => $s(SHORT),
            'existingMaterial' => $s(SHORT),
        ]),
        'surface' => z_object([
            'productId' => $s(100),
            'productName' => $s(SHORT),
            'productCode' => $s(100),
            'finish' => $s(SHORT),
            'slabSelection' => $s(40),
            'slabReference' => $s(SHORT),
            'quantityValue' => $s(20),
            'quantityUnit' => $s(20),
            'referenceFiles' => z_array($fileRef, 20),
            'preferences' => $s(LONG),
        ]),
        'dimensions' => z_object([
            'unit' => z_enum(['mm', 'ftin', 'm', '']),
            'pieces' => z_array($piece, 30),
        ]),
        'cutouts' => z_object([
            'noneRequired' => z_nullable(z_boolean()),
            'selectedTypes' => z_array(z_enum(['sink', 'hob', 'tap', 'other']), 4),
            'items' => z_array($cutout, 40),
        ]),
        'thickness' => z_object([
            'choice' => $s(20),
            'customValue' => $s(20),
            'notes' => $s(LONG),
        ]),
        'edge' => z_object([
            'profileId' => $s(64),
            'customRequirement' => $s(LONG),
            'referenceFiles' => z_array($fileRef, 20),
        ]),
        'fabrication' => z_object([
            'edgeFinishNotes' => $s(LONG),
            'backsplash' => $s(10),
            'backsplashHeight' => $measurement,
            'waterfall' => $s(10),
            'waterfallNotes' => $s(LONG),
            'finishedEdges' => $s(10),
            'drilling' => $s(LONG),
            'notches' => $s(LONG),
            'instructions' => $s(LONG),
            'drawingFiles' => z_array($fileRef, 20),
            'templateFiles' => z_array($fileRef, 20),
        ]),
        'confirmAccuracy' => z_boolean(),
    ]);

    $schema = z_object([
        'form' => $form,
        'meta' => z_object([
            'website' => $s(500),
            'elapsedMs' => z_number_nonnegative(),
        ]),
    ]);
    return $schema;
}

/**
 * Parses the "payload" field of a submission.
 * @return array{form:array,meta:array}|string the data, or 'unreadable' (not JSON) / 'shape' (not the expected shape).
 */
function parse_submission_payload(string $raw): array|string
{
    try {
        $json = json_decode($raw, false, 512, JSON_THROW_ON_ERROR);
    } catch (\JsonException) {
        return 'unreadable';
    }
    try {
        return (submission_payload_schema())($json);
    } catch (SchemaError) {
        return 'shape';
    }
}
