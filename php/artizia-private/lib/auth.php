<?php
/* Passwords, sessions (random token in an httpOnly cookie, only its SHA-256 stored), roles, throttling. */

const SESSION_COOKIE = 'artizia_session';
const SESSION_DAYS = 30;

/* ---------------------------------------------------------------- passwords */

function hash_password(string $password): string
{
    return password_hash($password, PASSWORD_BCRYPT, ['cost' => 11]);
}

/**
 * Verifies bcrypt hashes (made here) and the scrypt hashes written by the Node
 * edition ("scrypt$N$r$p$salt$key"), so existing passwords keep working.
 */
function verify_password(string $password, ?string $stored): bool
{
    $stored = (string)$stored;
    if (str_starts_with($stored, 'scrypt$')) {
        $parts = explode('$', $stored);
        if (count($parts) !== 6) return false;
        [, $n, $r, $p, $saltB64, $keyB64] = $parts;
        $expected = base64_decode($keyB64, true);
        $salt = base64_decode($saltB64, true);
        if ($expected === false || $salt === false || (int)$n < 2 || ((int)$n & ((int)$n - 1)) !== 0) return false;
        @set_time_limit(120);
        $key = scrypt_derive($password, $salt, (int)$n, (int)$r, (int)$p, strlen($expected));
        return hash_equals($expected, $key);
    }
    return $stored !== '' && password_verify($password, $stored);
}

function needs_rehash(?string $stored): bool
{
    return !str_starts_with((string)$stored, '$2y$') || password_needs_rehash((string)$stored, PASSWORD_BCRYPT, ['cost' => 11]);
}

function validate_password_strength(?string $pw): ?string
{
    $pw = (string)$pw;
    if (strlen($pw) < 8) return 'Password must be at least 8 characters';
    if (!preg_match('/[A-Za-z]/', $pw) || !preg_match('/[0-9]/', $pw)) return 'Password must contain letters and numbers';
    return null;
}

/* ---------------------------------------------------------------- scrypt (RFC 7914), pure PHP — only for old hashes */

function scrypt_salsa208(array $B): array
{
    [$x0, $x1, $x2, $x3, $x4, $x5, $x6, $x7, $x8, $x9, $x10, $x11, $x12, $x13, $x14, $x15] = $B;
    for ($i = 0; $i < 8; $i += 2) {
        $t = ($x0 + $x12) & 0xffffffff; $x4 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
        $t = ($x4 + $x0) & 0xffffffff; $x8 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
        $t = ($x8 + $x4) & 0xffffffff; $x12 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
        $t = ($x12 + $x8) & 0xffffffff; $x0 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;
        $t = ($x5 + $x1) & 0xffffffff; $x9 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
        $t = ($x9 + $x5) & 0xffffffff; $x13 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
        $t = ($x13 + $x9) & 0xffffffff; $x1 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
        $t = ($x1 + $x13) & 0xffffffff; $x5 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;
        $t = ($x10 + $x6) & 0xffffffff; $x14 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
        $t = ($x14 + $x10) & 0xffffffff; $x2 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
        $t = ($x2 + $x14) & 0xffffffff; $x6 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
        $t = ($x6 + $x2) & 0xffffffff; $x10 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;
        $t = ($x15 + $x11) & 0xffffffff; $x3 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
        $t = ($x3 + $x15) & 0xffffffff; $x7 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
        $t = ($x7 + $x3) & 0xffffffff; $x11 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
        $t = ($x11 + $x7) & 0xffffffff; $x15 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;
        $t = ($x0 + $x3) & 0xffffffff; $x1 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
        $t = ($x1 + $x0) & 0xffffffff; $x2 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
        $t = ($x2 + $x1) & 0xffffffff; $x3 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
        $t = ($x3 + $x2) & 0xffffffff; $x0 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;
        $t = ($x5 + $x4) & 0xffffffff; $x6 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
        $t = ($x6 + $x5) & 0xffffffff; $x7 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
        $t = ($x7 + $x6) & 0xffffffff; $x4 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
        $t = ($x4 + $x7) & 0xffffffff; $x5 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;
        $t = ($x10 + $x9) & 0xffffffff; $x11 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
        $t = ($x11 + $x10) & 0xffffffff; $x8 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
        $t = ($x8 + $x11) & 0xffffffff; $x9 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
        $t = ($x9 + $x8) & 0xffffffff; $x10 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;
        $t = ($x15 + $x14) & 0xffffffff; $x12 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
        $t = ($x12 + $x15) & 0xffffffff; $x13 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
        $t = ($x13 + $x12) & 0xffffffff; $x14 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
        $t = ($x14 + $x13) & 0xffffffff; $x15 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;
    }
    return [
        ($x0 + $B[0]) & 0xffffffff, ($x1 + $B[1]) & 0xffffffff, ($x2 + $B[2]) & 0xffffffff, ($x3 + $B[3]) & 0xffffffff,
        ($x4 + $B[4]) & 0xffffffff, ($x5 + $B[5]) & 0xffffffff, ($x6 + $B[6]) & 0xffffffff, ($x7 + $B[7]) & 0xffffffff,
        ($x8 + $B[8]) & 0xffffffff, ($x9 + $B[9]) & 0xffffffff, ($x10 + $B[10]) & 0xffffffff, ($x11 + $B[11]) & 0xffffffff,
        ($x12 + $B[12]) & 0xffffffff, ($x13 + $B[13]) & 0xffffffff, ($x14 + $B[14]) & 0xffffffff, ($x15 + $B[15]) & 0xffffffff,
    ];
}

/** $words: 32·r little-endian 32-bit words */
function scrypt_block_mix(array $words, int $r): array
{
    $X = array_slice($words, (2 * $r - 1) * 16, 16);
    $even = [];
    $odd = [];
    for ($i = 0; $i < 2 * $r; $i++) {
        $o = $i * 16;
        $X = scrypt_salsa208([
            $X[0] ^ $words[$o], $X[1] ^ $words[$o + 1], $X[2] ^ $words[$o + 2], $X[3] ^ $words[$o + 3],
            $X[4] ^ $words[$o + 4], $X[5] ^ $words[$o + 5], $X[6] ^ $words[$o + 6], $X[7] ^ $words[$o + 7],
            $X[8] ^ $words[$o + 8], $X[9] ^ $words[$o + 9], $X[10] ^ $words[$o + 10], $X[11] ^ $words[$o + 11],
            $X[12] ^ $words[$o + 12], $X[13] ^ $words[$o + 13], $X[14] ^ $words[$o + 14], $X[15] ^ $words[$o + 15],
        ]);
        if ($i % 2 === 0) array_push($even, ...$X); else array_push($odd, ...$X);
    }
    return array_merge($even, $odd);
}

function scrypt_ro_mix(string $block, int $N, int $r): string
{
    $X = array_values(unpack('V*', $block));
    $V = [];                                   // stored as packed strings: 128·r bytes each
    for ($i = 0; $i < $N; $i++) {
        $V[$i] = pack('V*', ...$X);
        $X = scrypt_block_mix($X, $r);
    }
    $last = (2 * $r - 1) * 16;
    for ($i = 0; $i < $N; $i++) {
        $j = $X[$last] & ($N - 1);
        $X = array_values(unpack('V*', pack('V*', ...$X) ^ $V[$j]));
        $X = scrypt_block_mix($X, $r);
    }
    return pack('V*', ...$X);
}

function scrypt_derive(string $password, string $salt, int $N, int $r, int $p, int $len): string
{
    $B = hash_pbkdf2('sha256', $password, $salt, 1, $p * 128 * $r, true);
    $out = '';
    for ($i = 0; $i < $p; $i++) $out .= scrypt_ro_mix(substr($B, $i * 128 * $r, 128 * $r), $N, $r);
    return hash_pbkdf2('sha256', $password, $out, 1, $len, true);
}

/* ---------------------------------------------------------------- sessions */

function create_session(int $userId, ?string $userAgent): string
{
    $token = random_token(32);
    DB::run(
        "INSERT INTO sessions (id, user_id, expires_at, user_agent) VALUES (:id, :uid, datetime('now', :exp), :ua)",
        ['id' => hash('sha256', $token), 'uid' => $userId, 'exp' => '+' . SESSION_DAYS . ' days', 'ua' => mb_substr((string)$userAgent, 0, 250)],
    );
    DB::run("DELETE FROM sessions WHERE expires_at < datetime('now')");
    return $token;
}

function destroy_session(?string $token): void
{
    if ($token) DB::run('DELETE FROM sessions WHERE id = ?', [hash('sha256', $token)]);
}

function destroy_user_sessions(int $userId, ?string $exceptToken = null): void
{
    if ($exceptToken) DB::run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [$userId, hash('sha256', $exceptToken)]);
    else DB::run('DELETE FROM sessions WHERE user_id = ?', [$userId]);
}

function cookie_secure(): bool
{
    $url = (string)cfg('public_url', '');
    if (str_starts_with(strtolower($url), 'https://')) return true;
    return (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
        || strtolower($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
}

function set_session_cookie(string $token): void
{
    setcookie(SESSION_COOKIE, $token, [
        'expires' => time() + SESSION_DAYS * 86400, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => cookie_secure(),
    ]);
}

function clear_session_cookie(): void
{
    setcookie(SESSION_COOKIE, '', ['expires' => time() - 3600, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => cookie_secure()]);
}

function row_to_user(array $r): array
{
    return [
        'id' => (int)$r['id'],
        'name' => $r['name'],
        'email' => $r['email'],
        'phone' => $r['phone'],
        'role' => $r['role'],
        'active' => (bool)$r['active'],
        'mustChangePassword' => (bool)$r['must_change_password'],
        'lastLoginAt' => $r['last_login_at'],
        'createdAt' => $r['created_at'],
    ];
}

function user_from_token(?string $token): ?array
{
    if (!$token) return null;
    $row = DB::get(
        "SELECT u.*, s.expires_at AS s_exp, s.id AS sid FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.id = ? AND s.expires_at > datetime('now') AND u.active = 1",
        [hash('sha256', $token)],
    );
    if (!$row) return null;
    // sliding expiry: renew when less than half the lifetime is left
    $left = (sqlite_time($row['s_exp']) ?? 0) - time();
    if ($left < (SESSION_DAYS / 2) * 86400) {
        DB::run("UPDATE sessions SET expires_at = datetime('now', :exp) WHERE id = :id", ['exp' => '+' . SESSION_DAYS . ' days', 'id' => $row['sid']]);
    }
    return row_to_user($row);
}

function require_auth(Request $req): array
{
    if (!$req->user) throw new HttpError(401, 'Please sign in');
    return $req->user;
}

function require_admin(Request $req): array
{
    $u = require_auth($req);
    if ($u['role'] !== 'admin') throw new HttpError(403, 'Only an administrator can do that');
    return $u;
}

/* ---------------------------------------------------------------- throttling (stored, works across requests) */

/** @return int seconds until the oldest attempt in the window expires, or 0 when under the limit */
function throttle_wait(string $key, int $max, int $window): int
{
    $since = time() - $window;
    $rows = DB::all('SELECT at FROM throttle WHERE key = ? AND at > ? ORDER BY at', [$key, $since]);
    if (count($rows) < $max) return 0;
    return max(1, (int)$rows[0]['at'] + $window - time());
}

function throttle_hit(string $key): void
{
    DB::run('INSERT INTO throttle (key, at) VALUES (?, ?)', [$key, time()]);
    if (random_int(1, 50) === 1) DB::run('DELETE FROM throttle WHERE at < ?', [time() - 86400]);
}

function throttle_clear(string $key): void
{
    DB::run('DELETE FROM throttle WHERE key = ?', [$key]);
}

/* ---------------------------------------------------------------- first administrator */

function ensure_admin(): void
{
    $count = (int)DB::value('SELECT COUNT(*) FROM users');
    if ($count > 0) return;
    $password = (string)cfg('admin_password', '');
    $generated = false;
    if ($password === '') {
        $password = random_token(9);
        $generated = true;
    }
    DB::run(
        "INSERT INTO users (name, email, role, password_hash, must_change_password) VALUES (:name, :email, 'admin', :hash, :must)",
        ['name' => cfg('admin_name', 'Administrator'), 'email' => cfg('admin_email', 'admin@artizia.co.in'), 'hash' => hash_password($password), 'must' => $generated],
    );
    if ($generated) {
        @file_put_contents(data_dir() . '/first-admin-password.txt',
            "First administrator\n  e-mail:   " . cfg('admin_email') . "\n  password: $password\nYou will be asked to change it. Delete this file afterwards.\n");
    }
}
