<?php
/**
 * A small SMTP client (the PHP edition's stand-in for Nodemailer): SSL on connect (port 465) or
 * STARTTLS, AUTH PLAIN/LOGIN, and MIME messages with a text part, an HTML part and attachments.
 */
declare(strict_types=1);

namespace Countertop;

final class MailError extends \RuntimeException
{
}

/** "Name <a@b.c>" or "a@b.c" → ['name' => ..., 'address' => ...] */
function parse_address(string $value): array
{
    $value = trim(str_replace(["\r", "\n"], '', $value));
    if (preg_match('/^(.*?)\s*<([^<>\s]+)>$/D', $value, $m)) {
        return ['name' => trim($m[1], " \t\""), 'address' => $m[2]];
    }
    return ['name' => '', 'address' => $value];
}

/** An encoded-word header value (RFC 2047) when it is not plain ASCII. */
function mime_header_text(string $text): string
{
    $text = str_replace(["\r", "\n"], ' ', $text);
    if (!preg_match('/[^\x20-\x7E]/', $text)) return $text;
    $words = [];
    $chunk = '';
    foreach (mb_str_split($text) as $ch) {
        if (strlen($chunk . $ch) > 45) {
            $words[] = '=?UTF-8?B?' . base64_encode($chunk) . '?=';
            $chunk = '';
        }
        $chunk .= $ch;
    }
    if ($chunk !== '') $words[] = '=?UTF-8?B?' . base64_encode($chunk) . '?=';
    return implode("\r\n ", $words);
}

function mime_address(array $a): string
{
    $address = str_replace(["\r", "\n", '<', '>'], '', $a['address']);
    $name = str_replace(["\r", "\n"], ' ', (string) ($a['name'] ?? ''));
    if ($name === '') return $address;
    if (preg_match('/[^\x20-\x7E]/', $name)) return mime_header_text($name) . " <$address>";
    return '"' . addcslashes($name, '"\\') . "\" <$address>";
}

/**
 * Builds a complete RFC 5322 message.
 * @param array $m ['from' => string, 'to' => list<string>, 'replyTo' => ?array{name,address}, 'subject' => string,
 *                  'text' => string, 'html' => ?string, 'attachments' => list<array{filename,path,contentType}>]
 */
function build_mime_message(array $m): string
{
    $eol = "\r\n";
    $from = parse_address($m['from']);
    $domain = substr(strrchr($from['address'], '@') ?: '@localhost', 1);
    $headers = [
        'Date: ' . date('r'),
        'Message-ID: <' . bin2hex(random_bytes(12)) . '@' . preg_replace('/[^A-Za-z0-9.-]/', '', $domain) . '>',
        'From: ' . mime_address($from),
        'To: ' . implode(', ', array_map(fn ($t) => mime_address(parse_address($t)), $m['to'])),
    ];
    if (!empty($m['replyTo']['address'])) $headers[] = 'Reply-To: ' . mime_address($m['replyTo']);
    $headers[] = 'Subject: ' . mime_header_text($m['subject']);
    $headers[] = 'MIME-Version: 1.0';

    $qp = fn (string $s) => quoted_printable_encode(preg_replace('/\r?\n/', "\r\n", $s));
    $textPart = 'Content-Type: text/plain; charset=utf-8' . $eol . 'Content-Transfer-Encoding: quoted-printable' . $eol . $eol . $qp($m['text']);
    $body = $textPart;
    $type = null;
    if (!empty($m['html'])) {
        $b = 'alt-' . bin2hex(random_bytes(8));
        $body = "--$b$eol$textPart$eol--$b{$eol}Content-Type: text/html; charset=utf-8{$eol}Content-Transfer-Encoding: quoted-printable$eol$eol"
            . $qp($m['html']) . "$eol--$b--";
        $type = "multipart/alternative; boundary=\"$b\"";
    }
    $attachments = $m['attachments'] ?? [];
    if ($attachments) {
        $b = 'mix-' . bin2hex(random_bytes(8));
        $inner = $type ? "Content-Type: $type$eol$eol$body" : $body;
        $parts = "--$b$eol$inner$eol";
        foreach ($attachments as $a) {
            $data = @file_get_contents($a['path']);
            if ($data === false) throw new MailError("Attachment not found: {$a['filename']}");
            $name = str_replace(["\r", "\n", '"', '\\'], '', $a['filename']);
            $ascii = preg_replace('/[^\x20-\x7E]/', '_', $name);
            $disposition = "attachment; filename=\"$ascii\"";
            if ($ascii !== $name) $disposition .= "; filename*=UTF-8''" . rawurlencode($name);
            $parts .= "--$b{$eol}Content-Type: {$a['contentType']}; name=\"$ascii\"{$eol}Content-Transfer-Encoding: base64{$eol}Content-Disposition: $disposition$eol$eol"
                . rtrim(chunk_split(base64_encode($data), 76, $eol)) . $eol;
        }
        $body = $parts . "--$b--";
        $type = "multipart/mixed; boundary=\"$b\"";
    }
    if ($type) {
        $headers[] = "Content-Type: $type";
        return implode($eol, $headers) . $eol . $eol . $body . $eol;
    }
    return implode($eol, $headers) . $eol . $body . $eol;
}

final class SmtpClient
{
    /** @var resource|null */
    private $socket = null;
    private array $extensions = [];
    public array $transcript = [];

    /**
     * @param string $secure 'ssl' (TLS from the start, usually port 465), 'starttls' (required),
     *                       'auto' (ssl on 465, otherwise STARTTLS when offered) or 'none'
     */
    public function __construct(
        private string $host,
        private int $port,
        private string $secure = 'auto',
        private string $user = '',
        private string $pass = '',
        private int $timeout = 15,
        private bool $verifyTls = true,
    ) {
    }

    public function send(string $envelopeFrom, array $recipients, string $message): void
    {
        $mode = $this->secure === 'auto' ? ($this->port === 465 ? 'ssl' : 'auto') : $this->secure;
        $target = ($mode === 'ssl' ? 'ssl://' : 'tcp://') . $this->host . ':' . $this->port;
        $context = stream_context_create(['ssl' => ['verify_peer' => $this->verifyTls, 'verify_peer_name' => $this->verifyTls, 'allow_self_signed' => !$this->verifyTls, 'SNI_enabled' => true, 'peer_name' => $this->host]]);
        $errno = 0;
        $errstr = '';
        $socket = @stream_socket_client($target, $errno, $errstr, $this->timeout, STREAM_CLIENT_CONNECT, $context);
        if (!$socket) throw new MailError("Could not connect to {$this->host}:{$this->port} ($errstr)");
        $this->socket = $socket;
        stream_set_timeout($socket, 30);
        try {
            $this->expect(220);
            $this->hello();
            if ($mode !== 'ssl' && $mode !== 'none' && isset($this->extensions['STARTTLS'])) {
                $this->command('STARTTLS', 220);
                $ok = @stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | (defined('STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT') ? STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT : 0));
                if (!$ok) throw new MailError('The secure connection (STARTTLS) to the mail server failed.');
                $this->hello();
            } elseif ($mode === 'starttls') {
                throw new MailError('The mail server does not offer STARTTLS.');
            }
            if ($this->user !== '') $this->login();
            $from = parse_address($envelopeFrom)['address'];
            $this->command("MAIL FROM:<$from>", 250);
            foreach ($recipients as $r) $this->command('RCPT TO:<' . parse_address($r)['address'] . '>', [250, 251]);
            $this->command('DATA', 354);
            $data = preg_replace('/^\./m', '..', $message);
            $this->write($data . (str_ends_with($data, "\r\n") ? '' : "\r\n") . ".\r\n", true);
            $this->expect(250);
            try {
                $this->command('QUIT', 221);
            } catch (\Throwable) {
                // the message is accepted; a rude goodbye does not matter
            }
        } finally {
            fclose($socket);
            $this->socket = null;
        }
    }

    private function hello(): void
    {
        $name = preg_replace('/[^A-Za-z0-9.-]/', '', (string) ($_SERVER['SERVER_NAME'] ?? '')) ?: 'localhost';
        $this->write("EHLO $name\r\n");
        [$code, $lines] = $this->read();
        if ($code !== 250) {
            $this->command("HELO $name", 250);
            $this->extensions = [];
            return;
        }
        $this->extensions = [];
        foreach (array_slice($lines, 1) as $line) {
            $parts = preg_split('/[\s=]+/', trim($line), 2);
            $this->extensions[strtoupper($parts[0])] = $parts[1] ?? '';
        }
    }

    private function login(): void
    {
        $mechs = strtoupper($this->extensions['AUTH'] ?? 'PLAIN LOGIN');
        if (str_contains($mechs, 'PLAIN')) {
            $this->command('AUTH PLAIN ' . base64_encode("\0{$this->user}\0{$this->pass}"), 235, true);
        } elseif (str_contains($mechs, 'LOGIN')) {
            $this->command('AUTH LOGIN', 334);
            $this->command(base64_encode($this->user), 334, true);
            $this->command(base64_encode($this->pass), 235, true);
        } else {
            throw new MailError("The mail server offers no supported login method ($mechs).");
        }
    }

    /** @param int|list<int> $expect */
    private function command(string $line, int|array $expect, bool $secret = false): array
    {
        $this->write("$line\r\n", $secret);
        return $this->expect($expect, $secret ? null : $line);
    }

    /** @param int|list<int> $expect */
    private function expect(int|array $expect, ?string $after = null): array
    {
        [$code, $lines] = $this->read();
        if (!in_array($code, (array) $expect, true)) {
            $what = $after !== null ? ' after ' . strtok($after, ' ') : '';
            if ($code === 535 || $code === 534) throw new MailError('The mail server rejected the username or password (' . $code . ' ' . implode(' ', $lines) . ')');
            throw new MailError("The mail server answered $code" . $what . ': ' . substr(implode(' ', $lines), 0, 300));
        }
        return $lines;
    }

    private function write(string $data, bool $secret = false): void
    {
        $this->transcript[] = 'C: ' . ($secret ? '(hidden)' : rtrim(substr($data, 0, 200)));
        $total = strlen($data);
        for ($written = 0; $written < $total; $written += $n) {
            $n = @fwrite($this->socket, substr($data, $written, 65536));
            if ($n === false || $n === 0) throw new MailError('The connection to the mail server was lost.');
        }
    }

    /** @return array{0:int,1:list<string>} */
    private function read(): array
    {
        $lines = [];
        $code = 0;
        while (true) {
            $line = fgets($this->socket, 4096);
            if ($line === false) {
                $meta = stream_get_meta_data($this->socket);
                throw new MailError($meta['timed_out'] ? 'The mail server did not answer in time.' : 'The connection to the mail server was closed.');
            }
            $this->transcript[] = 'S: ' . rtrim($line);
            $code = (int) substr($line, 0, 3);
            $lines[] = rtrim(substr($line, 4));
            if (strlen($line) < 4 || $line[3] !== '-') break;
        }
        return [$code, $lines];
    }
}

/** Sends one message with the configured SMTP server. */
function send_mail(array $config, array $message): void
{
    $client = new SmtpClient(
        trim((string) $config['smtp_host']),
        (int) $config['smtp_port'] ?: 587,
        (string) ($config['smtp_secure'] ?: 'auto'),
        (string) $config['smtp_user'],
        (string) $config['smtp_pass'],
        15,
        empty($config['smtp_allow_invalid_cert']),
    );
    $client->send($message['from'], $message['to'], build_mime_message($message));
}
