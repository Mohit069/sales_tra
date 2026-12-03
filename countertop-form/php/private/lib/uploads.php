<?php
/**
 * Reference numbers, download tokens and uploaded-file checks: ports of server/services/reference.ts
 * and server/services/uploads.ts. The declared type and extension of a file are not trusted: the
 * first bytes ("magic numbers") are inspected before anything is stored.
 */
declare(strict_types=1);

namespace Countertop;

/** Crockford base32 alphabet (no I, L, O, U — easy to read out over the phone). */
const REF_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const REFERENCE_RE = '/^ART-\d{6}-[0-9A-HJKMNP-TV-Z]{5}$/D';

/** e.g. "ART-261102-7K3QF" — date (UTC, YYMMDD) + 5 random characters. */
function generate_reference(): string
{
    return 'ART-' . gmdate('ymd') . '-' . random_from(REF_ALPHABET, 5);
}

function generate_token(): string
{
    return base64url(random_bytes(24));
}

final class UploadError extends \RuntimeException
{
    public function __construct(string $message, public readonly int $status = 400)
    {
        parent::__construct($message);
    }
}

/** Detects PDF / PNG / JPEG / WEBP from the first bytes of a file. */
function detect_file_type(string $head): ?string
{
    if (strlen($head) >= 5 && substr($head, 0, 5) === '%PDF-') return 'application/pdf';
    if (strlen($head) >= 8 && substr($head, 0, 8) === "\x89PNG\r\n\x1a\n") return 'image/png';
    if (strlen($head) >= 3 && substr($head, 0, 3) === "\xFF\xD8\xFF") return 'image/jpeg';
    if (strlen($head) >= 12 && substr($head, 0, 4) === 'RIFF' && substr($head, 8, 4) === 'WEBP') return 'image/webp';
    return null;
}

const EXT_FOR = [
    'application/pdf' => ['.pdf'],
    'image/png' => ['.png'],
    'image/jpeg' => ['.jpg', '.jpeg'],
    'image/webp' => ['.webp'],
];

/** Keeps names readable but safe for any filesystem. */
function safe_file_name(string $name): string
{
    $file = basename(str_replace('\\', '/', $name));
    $ext = extension_of($file);
    $base = substr($file, 0, strlen($file) - strlen($ext));
    if (class_exists(\Normalizer::class)) $base = \Normalizer::normalize($base, \Normalizer::FORM_KD) ?: $base;
    $base = preg_replace('/[\x{0300}-\x{036f}]/u', '', $base) ?? $base;
    $base = preg_replace('/[^A-Za-z0-9_.-]+/', '_', $base);
    $base = preg_replace('/_+/', '_', $base);
    $base = preg_replace('/^[._]+/', '', $base);
    return substr($base !== '' ? $base : 'file', 0, 60) . $ext;
}

/**
 * Matches the uploaded files (field name "file:<id>") with the files declared in the form, checks
 * them and returns them in declaration order.
 * @param array<string,array{name:string,tmp_name:string,size:int}> $incoming keyed by file id
 */
function match_and_validate_files(array $incoming, array $declared, array $limits): array
{
    if (count($declared) > $limits['maxFiles']) {
        throw new UploadError('Too many files: a maximum of ' . js_num_str($limits['maxFiles']) . ' files can be attached.');
    }
    $declaredIds = array_map(fn ($d) => $d['ref']['id'], $declared);
    foreach (array_keys($incoming) as $id) {
        if (!in_array((string) $id, $declaredIds, true)) throw new UploadError('An uploaded file is not referenced in the form.');
    }
    $out = [];
    foreach ($declared as $collected) {
        $ref = $collected['ref'];
        $file = $incoming[$ref['id']] ?? null;
        if ($file === null) {
            throw new UploadError("The file \"{$ref['name']}\" did not arrive. Please attach it again and resubmit.");
        }
        if ($file['size'] > $limits['maxFileMb'] * 1024 * 1024) {
            throw new UploadError("\"{$ref['name']}\" is larger than " . js_num_str($limits['maxFileMb']) . ' MB.', 413);
        }
        if ($file['size'] === 0) throw new UploadError("\"{$ref['name']}\" is empty.");
        $fh = fopen($file['tmp_name'], 'rb');
        $head = $fh ? (string) fread($fh, 16) : '';
        if ($fh) fclose($fh);
        $mime = detect_file_type($head);
        $ext = extension_of($ref['name']);
        if ($mime === null || !in_array($mime, $limits['mimeTypes'], true) || !in_array($ext, EXT_FOR[$mime], true)) {
            throw new UploadError("\"{$ref['name']}\" is not a valid PDF, JPG, PNG or WEBP file.", 415);
        }
        $out[] = ['collected' => $collected, 'file' => $file, 'mime' => $mime];
    }
    return $out;
}

/** Moves the checked files into $dir and returns the rows for submission_files. */
function store_files(string $dir, array $files, callable $relatedName): array
{
    if (!$files) return [];
    if (!is_dir($dir)) mkdir($dir, 0755, true);
    $stored = [];
    foreach ($files as $i => $f) {
        $ref = $f['collected']['ref'];
        $storedName = str_pad((string) ($i + 1), 2, '0', STR_PAD_LEFT) . '-' . safe_file_name($ref['name']);
        $target = $dir . '/' . $storedName;
        if (file_exists($target)) throw new \RuntimeException("File already exists: $storedName");
        $sha = hash_file('sha256', $f['file']['tmp_name']);
        $moved = is_uploaded_file($f['file']['tmp_name'])
            ? move_uploaded_file($f['file']['tmp_name'], $target)
            : copy($f['file']['tmp_name'], $target);
        if (!$moved) throw new \RuntimeException("Could not store $storedName");
        @chmod($target, 0644);
        $stored[] = [
            'clientFileId' => $ref['id'],
            'category' => $f['collected']['category'],
            'relatedTo' => $relatedName($f['collected']['relatedId']),
            'originalName' => $ref['name'],
            'storedName' => $storedName,
            'mime' => $f['mime'],
            'size' => $f['file']['size'],
            'sha256' => $sha,
        ];
    }
    return $stored;
}

/** Removes a folder and everything in it (used to undo a half-stored submission). */
function remove_dir(string $dir): void
{
    if (!is_dir($dir)) return;
    foreach (scandir($dir) ?: [] as $entry) {
        if ($entry === '.' || $entry === '..') continue;
        $path = "$dir/$entry";
        is_dir($path) ? remove_dir($path) : @unlink($path);
    }
    @rmdir($dir);
}
