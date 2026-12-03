<?php
/**
 * Delivers a stored submission to the Artizia team: port of server/services/notify.ts.
 *   - Email (SMTP) with the PDF spec sheet attached.
 *   - Webhook (JSON POST, HMAC-signed) — e.g. Google Sheets via Apps Script, a CRM, Zapier/Make.
 * Each channel's outcome is recorded on the submission so nothing fails silently.
 */
declare(strict_types=1);

namespace Countertop;

function admin_link(string $reference): ?string
{
    $base = App::publicUrl();
    return $base !== '' ? "$base/admin/submissions/$reference" : null;
}

function deliver_notifications(int $submissionId): void
{
    @set_time_limit(180);
    $store = App::store();
    $row = $store->getById($submissionId);
    if (!$row) return;
    $record = json_decode($row['record_json'], true);
    try {
        notify_email($row, $record);
    } catch (\Throwable $e) {
        $store->setDelivery((int) $row['id'], 'email', 'failed', mb_substr($e->getMessage(), 0, 1000));
        App::log("[notify] Email for {$row['reference']} FAILED: {$e->getMessage()}");
    }
    try {
        notify_webhook($row, $record);
    } catch (\Throwable $e) {
        $store->setDelivery((int) $row['id'], 'webhook', 'failed', mb_substr($e->getMessage(), 0, 1000));
        App::log("[notify] Webhook for {$row['reference']} FAILED: {$e->getMessage()}");
    }
    $after = $store->getById($submissionId);
    App::log("[notify] {$row['reference']}: email={$after['email_status']}, webhook={$after['webhook_status']}");
}

function notify_email(array $row, array $record): void
{
    $config = App::config();
    $store = App::store();
    $missing = App::emailMissing();
    if ($missing) {
        $store->setDelivery((int) $row['id'], 'email', 'not_configured', 'Missing: ' . implode(', ', $missing));
        return;
    }
    $sections = spec_sections($record, App::timeZone());
    $admin = admin_link($row['reference']);
    $links = $admin !== null ? ['admin' => $admin] : [];
    $attachments = [];
    $pdf = stored_pdf_path($row);
    if ($pdf !== null) {
        $attachments[] = ['filename' => "Artizia-Specification-{$row['reference']}.pdf", 'path' => $pdf, 'contentType' => 'application/pdf'];
    }
    $files = $store->files((int) $row['id']);
    $total = array_sum(array_map(fn ($f) => (int) $f['size'], $files));
    $limit = (float) $config['email_attach_uploads_max_mb'] * 1024 * 1024;
    $uploadsDir = $config['data_dir'] . '/uploads/' . $row['reference'];
    if ($files && $total <= $limit) {
        foreach ($files as $f) $attachments[] = ['filename' => $f['original_name'], 'path' => "$uploadsDir/{$f['stored_name']}", 'contentType' => $f['mime']];
    }
    $filesNote = $files && $total > $limit
        ? "\n\nUploaded files (" . count($files) . ') were too large to attach; download them from the admin dashboard.'
        : '';
    $c = $record['client'];
    send_mail($config, [
        'from' => (string) $config['mail_from'],
        'to' => App::teamEmails(),
        'replyTo' => $c['email'] !== '' ? ['name' => $c['fullName'], 'address' => $c['email']] : null,
        'subject' => "New countertop specification {$row['reference']} — {$c['fullName']}" . ($c['city'] !== '' ? " ({$c['city']})" : ''),
        'text' => render_email_text($record, $sections, $links) . $filesNote,
        'html' => render_email_html($record, $sections, $links),
        'attachments' => $attachments,
    ]);
    $store->setDelivery((int) $row['id'], 'email', 'sent', null);
}

function notify_webhook(array $row, array $record): void
{
    $config = App::config();
    $store = App::store();
    $url = trim((string) $config['webhook_url']);
    if ($url === '') {
        $store->setDelivery((int) $row['id'], 'webhook', 'not_configured', null);
        return;
    }
    $body = json_out([
        'event' => 'submission.created',
        'reference' => $row['reference'],
        'submittedAt' => $row['created_at'],
        'adminUrl' => admin_link($row['reference']),
        'submission' => $record,
    ]);
    $headers = [
        'Content-Type: application/json',
        'User-Agent: Artizia-Countertop-Studio/1.0',
        'X-Artizia-Event: submission.created',
    ];
    if ((string) $config['webhook_secret'] !== '') {
        $headers[] = 'X-Artizia-Signature: sha256=' . hash_hmac('sha256', $body, (string) $config['webhook_secret']);
    }
    [$status, $text] = http_post($url, $body, $headers);
    if ($status < 200 || $status > 299) throw new \RuntimeException("Webhook responded $status: " . mb_substr($text, 0, 300));
    // Google Apps Script always answers 200; it reports errors in the JSON body.
    if (preg_match('/"ok"\s*:\s*false/', $text)) throw new \RuntimeException('Webhook reported an error: ' . mb_substr($text, 0, 300));
    $store->setDelivery((int) $row['id'], 'webhook', 'sent', null);
}

/** @return array{0:int,1:string} status and body (redirects are followed, as fetch does). */
function http_post(string $url, string $body, array $headers): array
{
    if (!preg_match('#^https?://#i', $url)) throw new \RuntimeException('The webhook address must start with https:// or http://');
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true, // like fetch: 301/302/303 continue as GET, 307/308 keep the POST
            CURLOPT_MAXREDIRS => 5,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_CONNECTTIMEOUT => 10,
        ]);
        $text = curl_exec($ch);
        if ($text === false) {
            $err = curl_error($ch);
            curl_close($ch);
            throw new \RuntimeException("Webhook request failed: $err");
        }
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return [$status, (string) $text];
    }
    $context = stream_context_create(['http' => [
        'method' => 'POST',
        'header' => implode("\r\n", $headers),
        'content' => $body,
        'timeout' => 15,
        'ignore_errors' => true,
        'follow_location' => 1,
        'max_redirects' => 5,
    ]]);
    $text = @file_get_contents($url, false, $context);
    if ($text === false) throw new \RuntimeException('Webhook request failed.');
    $status = 0;
    foreach ($http_response_header ?? [] as $h) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) $status = (int) $m[1];
    }
    return [$status, $text];
}
