<?php

route('POST', '/auth/login', function (Request $req) {
    $email = trim((string)($req->b('email') ?? ''));
    $password = (string)($req->b('password') ?? '');
    if ($email === '') throw V::fail('email', 'Enter your e-mail');
    if ($password === '') throw V::fail('password', 'Enter your password');
    $key = 'login:' . $req->ip() . '|' . strtolower($email);
    $wait = throttle_wait($key, 8, 15 * 60);
    if ($wait) {
        $mins = (int)ceil($wait / 60);
        throw new HttpError(429, "Too many sign-in attempts. Try again in $mins minute" . ($mins === 1 ? '' : 's') . '.');
    }
    $row = DB::get('SELECT * FROM users WHERE email = ? COLLATE NOCASE', [$email]);
    if (!$row || !$row['active'] || !verify_password($password, $row['password_hash'])) {
        throttle_hit($key);
        throw new HttpError(401, 'E-mail or password is incorrect');
    }
    throttle_clear($key);
    if (needs_rehash($row['password_hash'])) DB::run('UPDATE users SET password_hash = ? WHERE id = ?', [hash_password($password), $row['id']]);
    $token = create_session((int)$row['id'], $req->header('user-agent'));
    DB::run("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", [$row['id']]);
    set_session_cookie($token);
    json_out(['user' => row_to_user($row)]);
});

route('POST', '/auth/logout', function (Request $req) {
    destroy_session($req->cookie(SESSION_COOKIE));
    clear_session_cookie();
    json_out(['ok' => true]);
});

route('GET', '/auth/me', function (Request $req) {
    json_out(['user' => $req->user]);
});

route('POST', '/auth/password', function (Request $req) {
    $user = require_auth($req);
    $current = $req->b('current');
    $next = $req->b('next');
    if (!is_string($current)) throw V::fail('current', 'Required');
    if (!is_string($next)) throw V::fail('next', 'Required');
    $row = DB::get('SELECT * FROM users WHERE id = ?', [$user['id']]);
    if (!verify_password($current, $row['password_hash'])) throw bad_request('Current password is incorrect');
    $weak = validate_password_strength($next);
    if ($weak) throw bad_request($weak);
    DB::run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [hash_password($next), $row['id']]);
    destroy_user_sessions((int)$row['id'], $req->cookie(SESSION_COOKIE));
    json_out(['ok' => true]);
});

/* ---------------- users (admin) ---------------- */

function parse_user_input(array $b): array
{
    $email = V::reqStr($b, 'email', 'email', 1, 160, 'E-mail address looks wrong');
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) throw V::fail('email', 'E-mail address looks wrong');
    $phone = $b['phone'] ?? null;
    return [
        'name' => V::reqStr($b, 'name', 'name', 1, 120, 'Name is required'),
        'email' => $email,
        'phone' => $phone === null ? null : (mb_substr(trim((string)$phone), 0, 40) ?: null),
        'role' => V::enum($b['role'] ?? '', ['admin', 'sales'], null, 'role'),
        'active' => array_key_exists('active', $b) && $b['active'] !== null ? $b['active'] === true : true,
        'password' => isset($b['password']) && is_string($b['password']) ? $b['password'] : '',
    ];
}

route('GET', '/users', function (Request $req) {
    $user = require_auth($req);
    // everyone may see the team list (salesperson pickers); only admins see inactive users
    $rows = array_map('row_to_user', DB::all('SELECT * FROM users ORDER BY active DESC, name'));
    json_out(array_values(array_filter($rows, fn ($u) => $user['role'] === 'admin' || $u['active'])));
});

route('POST', '/users', function (Request $req) {
    require_admin($req);
    $u = parse_user_input($req->body);
    $weak = validate_password_strength($u['password']);
    if ($weak) throw bad_request($weak);
    $id = DB::run('INSERT INTO users (name, email, phone, role, active, password_hash, must_change_password) VALUES (?, ?, ?, ?, ?, ?, 1)',
        [$u['name'], $u['email'], $u['phone'], $u['role'], $u['active'], hash_password($u['password'])])['id'];
    json_out(row_to_user(DB::get('SELECT * FROM users WHERE id = ?', [$id])), 201);
});

route('PUT', '/users/:id', function (Request $req) {
    $me = require_admin($req);
    $id = $req->id();
    $u = parse_user_input($req->body);
    $existing = DB::get('SELECT * FROM users WHERE id = ?', [$id]);
    if (!$existing) throw not_found('User not found');
    if ($id === $me['id'] && ($u['role'] !== 'admin' || !$u['active'])) throw bad_request('You cannot remove your own administrator access');
    if ($existing['role'] === 'admin' && ($u['role'] !== 'admin' || !$u['active'])) {
        $admins = (int)DB::value("SELECT COUNT(*) FROM users WHERE role = 'admin' AND active = 1 AND id <> ?", [$id]);
        if (!$admins) throw bad_request('At least one active administrator is required');
    }
    DB::run('UPDATE users SET name = ?, email = ?, phone = ?, role = ?, active = ? WHERE id = ?', [$u['name'], $u['email'], $u['phone'], $u['role'], $u['active'], $id]);
    if ($u['password'] !== '') {
        $weak = validate_password_strength($u['password']);
        if ($weak) throw bad_request($weak);
        DB::run('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', [hash_password($u['password']), $id]);
        destroy_user_sessions($id);
    }
    if (!$u['active']) destroy_user_sessions($id);
    json_out(row_to_user(DB::get('SELECT * FROM users WHERE id = ?', [$id])));
});
