<?php
/**
 * The public API used by the web form: port of server/routes/api.ts.
 *   GET  api/health
 *   GET  api/config
 *   POST api/submissions               (multipart: "payload" JSON + "file:<id>" files)
 *   GET  api/submissions/<ref>/pdf?token=…
 */
declare(strict_types=1);

namespace Countertop;

const SERVER_ERROR_MESSAGE = 'Something went wrong on our side. Your answers are still saved on this device — please try again shortly.';

function handle_api(): void
{
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $path = request_path();
    try {
        if ($path === 'api/health' && $method === 'GET') {
            send_json(200, ['ok' => true]);
        } elseif ($path === 'api/config' && $method === 'GET') {
            api_config();
        } elseif ($path === 'api/submissions' && $method === 'POST') {
            api_submit();
        } elseif ($method === 'GET' && preg_match('#^api/submissions/([^/]+)/pdf$#D', $path, $m)) {
            api_download_pdf($m[1]);
        } else {
            send_json(404, ['error' => 'not_found', 'message' => 'Not found.']);
        }
    } catch (\Throwable $e) {
        App::log('[error] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
        if (!headers_sent()) send_json(500, ['error' => 'server', 'message' => SERVER_ERROR_MESSAGE]);
    }
}

function api_config(): void
{
    $catalogue = App::catalogue();
    $catalogue['products'] = active_products($catalogue);
    send_json(200, [
        'catalogue' => $catalogue,
        'edgeProfiles' => enabled_edge_profiles(App::edgeProfiles()),
        'uploads' => App::uploadLimits(),
    ], ['Cache-Control' => 'no-cache']);
}

/** Bytes from a php.ini size such as "8M". */
function ini_bytes(string $value): int
{
    $value = trim($value);
    if ($value === '') return 0;
    $n = (int) $value;
    return match (strtolower(substr($value, -1))) {
        'g' => $n * 1024 ** 3,
        'm' => $n * 1024 ** 2,
        'k' => $n * 1024,
        default => $n,
    };
}

function api_submit(): void
{
    $config = App::config();
    $limits = App::uploadLimits();
    $store = App::store();

    // Rate limit per connection (hashed IP), like express-rate-limit in the Node edition.
    $key = App::ipHash() ?? 'unknown';
    if ($store->hit('submit', $key, (int) $config['rate_limit_window_minutes'] * 60) > (int) $config['rate_limit_max']) {
        send_json(429, ['error' => 'rate_limited', 'message' => 'Too many submissions from your connection. Please wait a few minutes and try again.']);
        return;
    }

    // The upload itself: total size, file count and sizes (multer's limits in the Node edition).
    $maxBytes = $limits['maxFileMb'] * 1024 * 1024;
    $postMax = ini_bytes((string) ini_get('post_max_size'));
    if ($postMax > 0 && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > $postMax) {
        send_json(413, ['error' => 'too_large', 'message' => "Each file must be {$limits['maxFileMb']} MB or smaller."]);
        return;
    }
    $incoming = [];
    foreach ($_FILES as $field => $f) {
        if (!str_starts_with((string) $field, 'file:') || is_array($f['name'])) {
            send_json(400, ['error' => 'file', 'message' => 'Unexpected upload field.']);
            return;
        }
        if (in_array($f['error'], [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) || $f['size'] > $maxBytes) {
            send_json(413, ['error' => 'too_large', 'message' => "Each file must be {$limits['maxFileMb']} MB or smaller."]);
            return;
        }
        if ($f['error'] !== UPLOAD_ERR_OK) {
            send_json(400, ['error' => 'bad_request', 'message' => 'The upload could not be read. Please try again.']);
            return;
        }
        $incoming[substr((string) $field, 5)] = ['name' => $f['name'], 'tmp_name' => $f['tmp_name'], 'size' => (int) $f['size']];
    }
    if (count($incoming) > $limits['maxFiles']) {
        send_json(400, ['error' => 'too_many_files', 'message' => "You can attach up to {$limits['maxFiles']} files."]);
        return;
    }
    $payload = $_POST['payload'] ?? '';
    if (count($_POST) > 4 || !is_string($payload) || strlen($payload) > 2 * 1024 * 1024) {
        send_json(400, ['error' => 'bad_request', 'message' => 'The upload could not be read. Please try again.']);
        return;
    }

    // 1. Parse and shape-check the payload.
    $parsed = parse_submission_payload($payload);
    if ($parsed === 'unreadable') {
        send_json(400, ['error' => 'bad_request', 'message' => 'The submission could not be read. Please try again.']);
        return;
    }
    if ($parsed === 'shape') {
        send_json(400, ['error' => 'bad_request', 'message' => 'Some of the submitted data was not in the expected format. Please refresh the page and try again.']);
        return;
    }
    $form = $parsed['form'];
    $meta = $parsed['meta'];

    // 2. Basic spam protection: honeypot + minimum time spent on the form.
    if (js_trim($meta['website']) !== '' || $meta['elapsedMs'] < (int) $config['min_fill_seconds'] * 1000) {
        App::log('[spam] rejected submission (honeypot=' . ($meta['website'] !== '' ? 'true' : 'false') . ', elapsed=' . (int) round($meta['elapsedMs']) . 'ms)');
        send_json(400, ['error' => 'spam', 'message' => 'Your submission could not be processed. If you are a person, please wait a moment and try again.']);
        return;
    }

    // 3. Business validation — the same rules the browser applies.
    $catalogue = App::catalogue();
    $edgeProfiles = App::edgeProfiles();
    $issues = validate_form($form, ['catalogue' => $catalogue, 'edgeProfiles' => $edgeProfiles, 'uploads' => $limits]);
    if ($issues) {
        send_json(400, ['error' => 'validation', 'message' => 'Some details need attention before we can accept your submission.', 'issues' => $issues]);
        return;
    }

    $uploadsDir = null;
    try {
        // 4. Files: every declared file must arrive and pass type/size checks.
        $declared = collect_file_refs($form);
        $files = match_and_validate_files($incoming, $declared, $limits);

        // 5. Reference number + structured record.
        $reference = generate_reference();
        for ($i = 0; $store->referenceExists($reference); $i++) {
            if ($i > 20) throw new \RuntimeException('Could not allocate a unique reference number.');
            $reference = generate_reference();
        }
        $submittedAt = iso_now();
        $record = build_submission_record($form, ['catalogue' => $catalogue, 'edgeProfiles' => $edgeProfiles, 'reference' => $reference, 'submittedAt' => $submittedAt]);

        // 6. Store the files, then the database rows (one transaction).
        $uploadsDir = $config['data_dir'] . '/uploads/' . $reference;
        $relatedName = function (?string $id) use ($form): ?string {
            if ($id === null || $id === '') return null;
            $pi = array_find_index($form['dimensions']['pieces'], fn ($p) => $p['id'] === $id);
            if ($pi >= 0) return piece_label($form['dimensions']['pieces'][$pi]['name'], $pi);
            $ci = array_find_index($form['cutouts']['items'], fn ($c) => $c['id'] === $id);
            return $ci >= 0 ? 'Cutout ' . ($ci + 1) : null;
        };
        $stored = store_files($uploadsDir, $files, $relatedName);
        $token = generate_token();
        $id = $store->insertSubmission([
            'record' => $record,
            'form' => $form,
            'files' => $stored,
            'downloadToken' => $token,
            'ipHash' => App::ipHash(),
            'userAgent' => substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 300) ?: null,
        ]);
        $uploadsDir = null; // committed — keep the files
    } catch (UploadError $e) {
        if ($uploadsDir !== null) remove_dir($uploadsDir);
        send_json($e->status, ['error' => 'file', 'message' => $e->getMessage()]);
        return;
    } catch (\Throwable $e) {
        if ($uploadsDir !== null) remove_dir($uploadsDir);
        throw $e;
    }

    // 7. PDF specification sheet (a failure here never loses the submission).
    try {
        $pdfDir = $config['data_dir'] . '/pdf';
        if (!is_dir($pdfDir)) mkdir($pdfDir, 0755, true);
        $pdfPath = "$pdfDir/$reference.pdf";
        file_put_contents($pdfPath, generate_spec_pdf($record, spec_sections($record, App::timeZone()), pdf_options()));
        $store->setPdfPath($id, $pdfPath);
    } catch (\Throwable $e) {
        App::log("[pdf] Could not generate PDF for $reference: {$e->getMessage()} @ {$e->getFile()}:{$e->getLine()}");
    }

    App::log("[submission] $reference stored (" . count($record['dimensions']['pieces']) . ' pieces, ' . count($record['cutouts']['items']) . ' cutouts, ' . count($stored) . ' files)');

    // 8. Answer the client first, then notify the team, so the client never waits on email.
    $body = json_out([
        'reference' => $reference,
        'submittedAt' => $submittedAt,
        'downloadUrl' => App::basePath() . "api/submissions/$reference/pdf?token=" . rawurlencode($token),
    ]);
    http_response_code(201);
    header('Content-Type: application/json; charset=utf-8');
    header('Content-Length: ' . strlen($body));
    header('Connection: close');
    echo $body;
    finish_response();

    try {
        deliver_notifications($id);
    } catch (\Throwable $e) {
        App::log("[notify] $reference: {$e->getMessage()}");
    }
}

function pdf_options(): array
{
    $c = App::config();
    return ['timeZone' => App::timeZone(), 'fontRegular' => $c['pdf_font_regular'], 'fontBold' => $c['pdf_font_bold'], 'logo' => $c['pdf_logo']];
}

/** The stored PDF of a submission (the path is re-based if the folder was moved). */
function stored_pdf_path(array $row): ?string
{
    if (!empty($row['pdf_path']) && is_file($row['pdf_path'])) return $row['pdf_path'];
    $fallback = App::config()['data_dir'] . '/pdf/' . $row['reference'] . '.pdf';
    return !empty($row['pdf_path']) && is_file($fallback) ? $fallback : null;
}

function api_download_pdf(string $reference): void
{
    $token = (string) ($_GET['token'] ?? '');
    $row = preg_match(REFERENCE_RE, $reference) ? App::store()->getByReference($reference) : null;
    $pdf = $row ? stored_pdf_path($row) : null;
    if (!$row || $token === '' || !hash_equals($row['download_token'], $token) || $pdf === null) {
        send_json(404, ['error' => 'not_found', 'message' => 'This specification sheet is not available.']);
        return;
    }
    send_download($pdf, "Artizia-Specification-$reference.pdf", 'application/pdf', ['Cache-Control' => 'no-store']);
}
