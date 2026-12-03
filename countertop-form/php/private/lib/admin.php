<?php
/**
 * Server-rendered admin dashboard for the Artizia team: port of server/routes/admin.ts, with a
 * sign-in page (PHP session) instead of HTTP Basic Auth, a first-run setup page, a Settings page
 * for email/webhook delivery and a password change page.
 */
declare(strict_types=1);

namespace Countertop;

const STATUSES = ['new', 'reviewed', 'contacted', 'quoted', 'closed'];
const SETUP_WINDOW_SECONDS = 86400;
const LOGIN_WINDOW_SECONDS = 900;
const LOGIN_MAX_FAILURES = 8;
const SESSION_IDLE_SECONDS = 12 * 3600;
const MIN_PASSWORD_LENGTH = 10;

function admin_url(string $path = ''): string
{
    return App::basePath() . 'admin' . ($path !== '' ? '/' . ltrim($path, '/') : '');
}

function admin_account_file(): string
{
    return App::config()['data_dir'] . '/admin.json';
}

function admin_account(): ?array
{
    $file = admin_account_file();
    if (!is_file($file)) return null;
    $data = json_decode((string) file_get_contents($file), true);
    return is_array($data) && !empty($data['user']) && !empty($data['hash']) ? $data : null;
}

function save_admin_account(string $user, string $password): void
{
    write_private_file(admin_account_file(), json_out(['user' => $user, 'hash' => password_hash($password, PASSWORD_DEFAULT), 'updatedAt' => iso_now()], true));
}

// ====================================================================== Request handling

function handle_admin(): void
{
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex, nofollow');
    header('X-Frame-Options: DENY');
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $path = request_path();
    $sub = $path === 'admin' ? '' : (str_starts_with($path, 'admin/') ? substr($path, 6) : null);
    try {
        if ($sub === null) {
            admin_page(404, 'Not found', '<p>Page not found.</p>');
            return;
        }
        admin_start_session();

        // First run: no admin account yet.
        if (admin_account() === null) {
            if ($sub === 'setup') admin_setup($method);
            else redirect(admin_url('setup'));
            return;
        }
        if ($sub === 'setup') {
            redirect(admin_url());
            return;
        }
        if ($sub === 'login') {
            admin_login($method);
            return;
        }
        if (!admin_signed_in()) {
            if ($method === 'GET') {
                $_SESSION['after_login'] = $_SERVER['REQUEST_URI'] ?? admin_url();
                redirect(admin_url('login'));
            } else {
                send_text(401, 'Your session has ended. Please sign in again.');
            }
            return;
        }
        if ($method === 'POST' && !admin_check_post()) return;

        $ref = '([^/]+)';
        match (true) {
            $sub === '' && $method === 'GET' => admin_list(),
            $sub === 'logout' && $method === 'POST' => admin_logout(),
            $sub === 'settings' => admin_settings($method),
            $sub === 'settings/test-email' && $method === 'POST' => admin_test_email(),
            $sub === 'password' => admin_password($method),
            $sub === 'export/submissions.csv' && $method === 'GET' => admin_export_submissions(),
            $sub === 'export/pieces.csv' && $method === 'GET' => admin_export_pieces(),
            $sub === 'export/cutouts.csv' && $method === 'GET' => admin_export_cutouts(),
            (bool) preg_match("#^submissions/$ref$#D", $sub, $m) && $method === 'GET' => admin_detail($m[1]),
            (bool) preg_match("#^submissions/$ref/pdf$#D", $sub, $m) && $method === 'GET' => admin_pdf($m[1]),
            (bool) preg_match("#^submissions/$ref/json$#D", $sub, $m) && $method === 'GET' => admin_json($m[1]),
            (bool) preg_match("#^submissions/$ref/files/(\d+)$#D", $sub, $m) && $method === 'GET' => admin_file($m[1], (int) $m[2]),
            (bool) preg_match("#^submissions/$ref/status$#D", $sub, $m) && $method === 'POST' => admin_set_status($m[1]),
            (bool) preg_match("#^submissions/$ref/resend$#D", $sub, $m) && $method === 'POST' => admin_resend($m[1]),
            default => admin_page(404, 'Not found', '<p>Page not found.</p>'),
        };
    } catch (\Throwable $e) {
        App::log('[admin error] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
        if (!headers_sent()) admin_page(500, 'Error', '<p>Something went wrong. The details were written to the log (private/data/logs/app.log).</p>');
    }
}

function admin_start_session(): void
{
    $dir = App::config()['data_dir'] . '/sessions';
    if (!is_dir($dir)) mkdir($dir, 0700, true);
    session_save_path($dir);
    session_name('ct_admin');
    session_cache_limiter(''); // keep our own Cache-Control: no-store
    ini_set('session.gc_maxlifetime', (string) SESSION_IDLE_SECONDS);
    ini_set('session.use_strict_mode', '1');
    ini_set('session.gc_probability', '1');
    ini_set('session.gc_divisor', '100');
    $https = str_starts_with(App::publicUrl(), 'https://');
    session_set_cookie_params(['lifetime' => 0, 'path' => admin_url(), 'secure' => $https, 'httponly' => true, 'samesite' => 'Lax']);
    session_start();
    $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
}

function admin_signed_in(): bool
{
    $account = admin_account();
    if (empty($_SESSION['user']) || $account === null || $_SESSION['user'] !== $account['user']) return false;
    // A password change signs out every other session.
    if (($_SESSION['account_version'] ?? '') !== ($account['updatedAt'] ?? '')) return false;
    if (time() - (int) ($_SESSION['seen_at'] ?? 0) > SESSION_IDLE_SECONDS) {
        $_SESSION = ['csrf' => bin2hex(random_bytes(32))];
        return false;
    }
    $_SESSION['seen_at'] = time();
    return true;
}

/** Same-site check and CSRF token for every form post. */
function admin_check_post(): bool
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? $_SERVER['HTTP_REFERER'] ?? '';
    $host = $_SERVER['HTTP_HOST'] ?? '';
    $originHost = $origin !== '' ? (parse_url($origin, PHP_URL_HOST) ?? '') . (($p = parse_url($origin, PHP_URL_PORT)) ? ":$p" : '') : '';
    if ($origin === '' || $originHost !== $host) {
        send_text(403, 'Request blocked: it did not come from this site.');
        return false;
    }
    $token = (string) ($_POST['csrf'] ?? '');
    if ($token === '' || !hash_equals((string) ($_SESSION['csrf'] ?? ''), $token)) {
        send_text(403, 'This form has expired. Go back, reload the page and try again.');
        return false;
    }
    return true;
}

function csrf_field(): string
{
    return '<input type="hidden" name="csrf" value="' . esc($_SESSION['csrf'] ?? '') . '">';
}

function flash(string $message, string $kind = 'ok'): void
{
    $_SESSION['flash'] = ['message' => $message, 'kind' => $kind];
}

function take_flash(): string
{
    $f = $_SESSION['flash'] ?? null;
    unset($_SESSION['flash']);
    if (!$f) return '';
    return '<div class="flash ' . ($f['kind'] === 'error' ? 'flash-error' : 'flash-ok') . '" role="status">' . esc($f['message']) . '</div>';
}

// ====================================================================== Setup, sign-in, sign-out, password

function setup_window_left(): int
{
    $file = App::config()['data_dir'] . '/setup-started';
    if (!is_file($file)) write_private_file($file, (string) time());
    $started = (int) trim((string) file_get_contents($file));
    return $started + SETUP_WINDOW_SECONDS - time();
}

function admin_setup(string $method): void
{
    if (setup_window_left() <= 0) {
        admin_page(403, 'Setup closed', '<div class="narrow"><h1>Setup is closed</h1><p>For safety, the admin account can only be created within 24 hours of the first visit to this page.</p>
            <p>To open setup again, use your hosting File Manager to delete the file <code>countertop/private/data/setup-started</code>, then reload this page.</p></div>', false);
        return;
    }
    $error = '';
    $user = 'admin';
    if ($method === 'POST') {
        if (!admin_check_post()) return;
        $user = js_trim((string) ($_POST['user'] ?? ''));
        $pass = (string) ($_POST['password'] ?? '');
        $confirm = (string) ($_POST['confirm'] ?? '');
        if (!preg_match('/^[A-Za-z0-9._@-]{3,60}$/D', $user)) $error = 'Choose a username of 3–60 letters, numbers, dots, dashes or @.';
        elseif (mb_strlen($pass) < MIN_PASSWORD_LENGTH) $error = 'The password must be at least ' . MIN_PASSWORD_LENGTH . ' characters long.';
        elseif ($pass !== $confirm) $error = 'The two passwords do not match.';
        elseif (admin_account() !== null) $error = 'An admin account already exists.';
        else {
            save_admin_account($user, $pass);
            admin_begin_session($user);
            flash('Your admin account is ready. Next, fill in the email settings so new orders reach your team.');
            redirect(admin_url('settings'));
            return;
        }
    }
    $body = '<div class="narrow"><h1>Create the admin account</h1>
      <p class="muted">This is the first visit to the Artizia Countertop Studio admin. Choose the username and password your team will use to see orders. Keep the password private; it is stored only as a secure hash on this server.</p>'
      . ($error !== '' ? '<div class="flash flash-error" role="alert">' . esc($error) . '</div>' : '') . '
      <form method="post" action="' . esc(admin_url('setup')) . '" class="stack">' . csrf_field() . '
        <label>Username<input name="user" value="' . esc($user) . '" autocomplete="username" required></label>
        <label>Password<input type="password" name="password" autocomplete="new-password" minlength="' . MIN_PASSWORD_LENGTH . '" required></label>
        <label>Repeat password<input type="password" name="confirm" autocomplete="new-password" minlength="' . MIN_PASSWORD_LENGTH . '" required></label>
        <button type="submit">Create account</button>
      </form></div>';
    admin_page(200, 'Set up', $body, false);
}

function admin_begin_session(string $user): void
{
    session_regenerate_id(true);
    $account = admin_account();
    $_SESSION['user'] = $user;
    $_SESSION['account_version'] = $account['updatedAt'] ?? '';
    $_SESSION['seen_at'] = time();
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
}

function admin_login(string $method): void
{
    if (admin_signed_in()) {
        redirect(admin_url());
        return;
    }
    $error = '';
    $user = '';
    if ($method === 'POST') {
        if (!admin_check_post()) return;
        $store = App::store();
        $key = App::ipHash() ?? 'unknown';
        $user = js_trim((string) ($_POST['user'] ?? ''));
        $pass = (string) ($_POST['password'] ?? '');
        if ($store->hit('login-fail', $key, LOGIN_WINDOW_SECONDS, false) >= LOGIN_MAX_FAILURES
            || $store->hit('login-fail', '*', LOGIN_WINDOW_SECONDS, false) >= LOGIN_MAX_FAILURES * 10) {
            $error = 'Too many unsuccessful sign-in attempts. Please wait 15 minutes and try again.';
        } else {
            $account = admin_account();
            $okUser = hash_equals($account['user'], $user);
            $okPass = password_verify($pass, $account['hash']);
            if ($okUser && $okPass) {
                $store->clearHits('login-fail', $key);
                if (password_needs_rehash($account['hash'], PASSWORD_DEFAULT)) save_admin_account($account['user'], $pass);
                $next = (string) ($_SESSION['after_login'] ?? '');
                admin_begin_session($account['user']);
                unset($_SESSION['after_login']);
                redirect(str_starts_with($next, admin_url()) && !str_contains(substr($next, 1), '//') ? $next : admin_url());
                return;
            }
            $store->hit('login-fail', $key, LOGIN_WINDOW_SECONDS);
            $store->hit('login-fail', '*', LOGIN_WINDOW_SECONDS);
            App::log('[admin] unsuccessful sign-in');
            $error = 'The username or password is not correct.';
        }
    }
    $body = '<div class="narrow"><h1>Sign in</h1>' . take_flash()
      . ($error !== '' ? '<div class="flash flash-error" role="alert">' . esc($error) . '</div>' : '') . '
      <form method="post" action="' . esc(admin_url('login')) . '" class="stack">' . csrf_field() . '
        <label>Username<input name="user" value="' . esc($user) . '" autocomplete="username" required autofocus></label>
        <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
        <button type="submit">Sign in</button>
      </form>
      <p class="muted small">Forgotten the password? In your hosting File Manager, delete <code>countertop/private/data/admin.json</code> and <code>countertop/private/data/setup-started</code>, then open this page again to create a new account. Orders are not affected.</p></div>';
    admin_page($error !== '' ? 401 : 200, 'Sign in', $body, false);
}

function admin_logout(): void
{
    $_SESSION = [];
    session_regenerate_id(true);
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    flash('You have signed out.');
    redirect(admin_url('login'));
}

function admin_password(string $method): void
{
    $error = '';
    if ($method === 'POST') {
        $account = admin_account();
        $current = (string) ($_POST['current'] ?? '');
        $pass = (string) ($_POST['password'] ?? '');
        $confirm = (string) ($_POST['confirm'] ?? '');
        if (!password_verify($current, $account['hash'])) $error = 'The current password is not correct.';
        elseif (mb_strlen($pass) < MIN_PASSWORD_LENGTH) $error = 'The new password must be at least ' . MIN_PASSWORD_LENGTH . ' characters long.';
        elseif ($pass !== $confirm) $error = 'The two new passwords do not match.';
        else {
            save_admin_account($account['user'], $pass);
            admin_begin_session($account['user']);
            flash('Password changed. Any other signed-in browsers have been signed out.');
            redirect(admin_url());
            return;
        }
    }
    $body = '<p><a href="' . esc(admin_url()) . '">← All submissions</a></p><div class="narrow"><h1>Change password</h1>'
      . ($error !== '' ? '<div class="flash flash-error" role="alert">' . esc($error) . '</div>' : '') . '
      <form method="post" action="' . esc(admin_url('password')) . '" class="stack">' . csrf_field() . '
        <label>Current password<input type="password" name="current" autocomplete="current-password" required></label>
        <label>New password<input type="password" name="password" autocomplete="new-password" minlength="' . MIN_PASSWORD_LENGTH . '" required></label>
        <label>Repeat new password<input type="password" name="confirm" autocomplete="new-password" minlength="' . MIN_PASSWORD_LENGTH . '" required></label>
        <button type="submit">Change password</button>
      </form></div>';
    admin_page($error !== '' ? 400 : 200, 'Change password', $body);
}

// ====================================================================== Submissions

function find_row(string $reference): ?array
{
    return preg_match(REFERENCE_RE, $reference) ? App::store()->getByReference($reference) : null;
}

function admin_list(): void
{
    $store = App::store();
    $tz = App::timeZone();
    $search = mb_substr(js_trim((string) ($_GET['q'] ?? '')), 0, 100);
    $page = max(1, (int) ($_GET['page'] ?? 1));
    $perPage = 50;
    $rows = $store->list($search, $perPage + 1, ($page - 1) * $perPage);
    $hasNext = count($rows) > $perPage;
    $base = esc(admin_url());
    $q = $search !== '' ? '&q=' . rawurlencode($search) : '';
    $trs = '';
    foreach (array_slice($rows, 0, $perPage) as $r) {
        $pieces = (int) $r['piece_count'];
        $cutouts = (int) $r['cutout_count'];
        $trs .= '
            <tr>
              <td><a href="' . $base . '/submissions/' . esc($r['reference']) . '"><strong>' . esc($r['reference']) . '</strong></a></td>
              <td>' . esc(format_date_time($r['created_at'], $tz)) . '</td>
              <td>' . esc($r['client_name']) . ($r['company'] ? '<div class="muted">' . esc($r['company']) . '</div>' : '') . '</td>
              <td>' . esc(implode(', ', array_filter([$r['city'], $r['country']], fn ($v) => $v !== null && $v !== ''))) . '</td>
              <td>' . esc($r['product_name'] ?? '') . '</td>
              <td>' . $pieces . ' piece' . ($pieces === 1 ? '' : 's') . '<div class="muted">' . ($cutouts ? $cutouts . ' cutout' . ($cutouts === 1 ? '' : 's') : 'no cutouts') . '</div></td>
              <td><span class="pill status-' . esc($r['status']) . '">' . esc($r['status']) . '</span></td>
              <td>' . delivery_pill($r['email_status']) . '</td>
              <td>' . delivery_pill($r['webhook_status']) . '</td>
            </tr>';
    }
    if ($trs === '') $trs = '<tr><td colspan="9" class="muted">' . ($search !== '' ? 'No submissions match your search.' : 'No submissions yet.') . '</td></tr>';
    $setupHint = '';
    if (App::emailMissing()) {
        $setupHint = '<div class="flash flash-warn">Email notifications are not set up yet (missing: ' . esc(implode(', ', App::emailMissing())) . '). Orders are still saved here. <a href="' . $base . '/settings">Open settings</a></div>';
    }
    $body = take_flash() . $setupHint . '
      <div class="toolbar">
        <form method="get" action="' . $base . '" class="search">
          <input type="search" name="q" value="' . esc($search) . '" placeholder="Search reference, name, company, email, city, product" aria-label="Search submissions">
          <button type="submit">Search</button>
        </form>
        <div class="exports">
          <a href="' . $base . '/export/submissions.csv">Submissions CSV</a>
          <a href="' . $base . '/export/pieces.csv">Pieces CSV</a>
          <a href="' . $base . '/export/cutouts.csv">Cutouts CSV</a>
        </div>
      </div>
      <p class="muted">' . $store->count() . ' submission(s) in total.</p>
      <div class="table-wrap"><table class="list">
        <thead><tr><th>Reference</th><th>Submitted</th><th>Client</th><th>Location</th><th>Product</th><th>Pieces</th><th>Status</th><th>Email</th><th>Webhook</th></tr></thead>
        <tbody>
          ' . $trs . '
        </tbody>
      </table></div>
      <nav class="pager">
        ' . ($page > 1 ? '<a href="' . $base . '?page=' . ($page - 1) . esc($q) . '">← Newer</a>' : '<span></span>') . '
        ' . ($hasNext ? '<a href="' . $base . '?page=' . ($page + 1) . esc($q) . '">Older →</a>' : '') . '
      </nav>';
    admin_page(200, 'Submissions', $body);
}

function admin_detail(string $reference): void
{
    $row = find_row($reference);
    if (!$row) {
        admin_page(404, 'Not found', '<p>Submission not found.</p>');
        return;
    }
    $store = App::store();
    $tz = App::timeZone();
    $record = json_decode($row['record_json'], true);
    $files = $store->files((int) $row['id']);
    $sections = spec_sections($record, $tz);
    $base = esc(admin_url('submissions/' . $row['reference']));
    $options = '';
    foreach (STATUSES as $s) $options .= '<option value="' . $s . '"' . ($s === $row['status'] ? ' selected' : '') . ">$s</option>";
    $fileItems = '';
    foreach ($files as $f) {
        $fileItems .= '
        <li><a href="' . $base . '/files/' . (int) $f['id'] . '">' . esc($f['original_name']) . '</a>
          <span class="muted">' . esc($f['category']) . ($f['related_to'] ? ' · ' . esc($f['related_to']) : '') . ' · ' . format_bytes((int) $f['size']) . ' · ' . esc($f['mime']) . '</span></li>';
    }
    $body = take_flash() . '
      <p><a href="' . esc(admin_url()) . '">← All submissions</a></p>
      <div class="detail-head">
        <div>
          <div class="eyebrow">Reference</div>
          <h1>' . esc($row['reference']) . '</h1>
          <div class="muted">Submitted ' . esc(format_date_time($row['created_at'], $tz)) . '</div>
        </div>
        <div class="actions">
          ' . (stored_pdf_path($row) !== null ? '<a class="btn" href="' . $base . '/pdf">Download PDF</a>' : '<span class="muted">PDF not available</span>') . '
          <a class="btn ghost" href="' . $base . '/json">Download JSON</a>
        </div>
      </div>
      <div class="cards">
        <div class="card">
          <div class="eyebrow">Status</div>
          <form method="post" action="' . $base . '/status" class="inline">' . csrf_field() . '
            <select name="status" aria-label="Status">' . $options . '</select>
            <button type="submit">Update</button>
          </form>
        </div>
        <div class="card">
          <div class="eyebrow">Delivery</div>
          <div>Email: ' . delivery_pill($row['email_status']) . ' ' . ($row['email_error'] ? '<div class="err">' . esc($row['email_error']) . '</div>' : '') . '</div>
          <div style="margin-top:6px">Webhook: ' . delivery_pill($row['webhook_status']) . ' ' . ($row['webhook_error'] ? '<div class="err">' . esc($row['webhook_error']) . '</div>' : '') . '</div>
          <form method="post" action="' . $base . '/resend" style="margin-top:10px">' . csrf_field() . '<button type="submit">Resend notifications</button></form>
        </div>
        ' . (!empty($record['edgeProfile']['path']) ? '<div class="card center"><div class="eyebrow">Edge profile</div>' . edge_profile_svg($record, 150) . '<div>' . esc($record['edgeProfile']['name']) . '</div></div>' : '') . '
      </div>
      <div class="spec">' . render_sections(array_values(array_filter($sections, fn ($s) => $s['id'] !== 'files'))) . '</div>
      <h2 class="section">Uploaded files</h2>
      ' . ($files ? '<ul class="files">' . $fileItems . '</ul>' : '<p class="muted">No files uploaded.</p>');
    admin_page(200, $row['reference'], $body);
}

function admin_pdf(string $reference): void
{
    $row = find_row($reference);
    $pdf = $row ? stored_pdf_path($row) : null;
    if ($pdf === null) {
        send_text(404, 'PDF not found.');
        return;
    }
    send_download($pdf, "Artizia-Specification-{$row['reference']}.pdf", 'application/pdf');
}

function admin_json(string $reference): void
{
    $row = find_row($reference);
    if (!$row) {
        send_text(404, 'Not found.');
        return;
    }
    header("Content-Disposition: attachment; filename=\"{$row['reference']}.json\"");
    send_text(200, json_out(['submission' => json_decode($row['record_json']), 'rawForm' => json_decode($row['form_json'])], true), 'application/json; charset=utf-8');
}

function admin_file(string $reference, int $fileId): void
{
    $row = find_row($reference);
    if (!$row) {
        send_text(404, 'Not found.');
        return;
    }
    $file = array_find_first(App::store()->files((int) $row['id']), fn ($f) => (int) $f['id'] === $fileId);
    if (!$file) {
        send_text(404, 'File not found.');
        return;
    }
    $full = App::config()['data_dir'] . '/uploads/' . $row['reference'] . '/' . basename($file['stored_name']);
    if (!is_file($full)) {
        send_text(404, 'File missing on disk.');
        return;
    }
    send_download($full, $file['original_name'], $file['mime'], [
        'Content-Security-Policy' => "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
        'X-Content-Type-Options' => 'nosniff',
    ]);
}

function admin_set_status(string $reference): void
{
    $row = find_row($reference);
    $status = (string) ($_POST['status'] ?? '');
    if (!$row || !in_array($status, STATUSES, true)) {
        send_text(400, 'Invalid request.');
        return;
    }
    App::store()->setStatus((int) $row['id'], $status);
    redirect(admin_url('submissions/' . $row['reference']));
}

function admin_resend(string $reference): void
{
    $row = find_row($reference);
    if (!$row) {
        send_text(404, 'Not found.');
        return;
    }
    deliver_notifications((int) $row['id']);
    $after = App::store()->getById((int) $row['id']);
    $failed = $after['email_status'] === 'failed' || $after['webhook_status'] === 'failed';
    flash($failed ? 'Notifications sent again, but at least one channel failed — see the error below.' : 'Notifications sent again.', $failed ? 'error' : 'ok');
    redirect(admin_url('submissions/' . $row['reference']));
}

// ====================================================================== CSV exports

function csv_value(mixed $v): string
{
    if ($v === null) return '';
    if (is_bool($v)) return $v ? 'true' : 'false';
    if (is_float($v) || is_int($v)) return js_num_str($v);
    return (string) $v;
}

function csv_cell(mixed $v): string
{
    $s = csv_value($v);
    if (preg_match('/^[=+\-@\t\r]/', $s)) $s = "'$s"; // prevent spreadsheet formula injection
    return preg_match('/[",\n\r]/', $s) ? '"' . str_replace('"', '""', $s) . '"' : $s;
}

function send_csv(string $filename, array $header, array $rows): void
{
    $lines = [];
    foreach (array_merge([$header], $rows) as $r) $lines[] = implode(',', array_map(__NAMESPACE__ . '\csv_cell', $r));
    header("Content-Disposition: attachment; filename=\"$filename\"");
    send_text(200, "\u{FEFF}" . implode("\r\n", $lines) . "\r\n", 'text/csv; charset=utf-8');
}

function admin_export_submissions(): void
{
    $rows = array_reverse(App::store()->list('', 500));
    $header = ['reference', 'submitted_at', 'status', 'client_name', 'company', 'role', 'email', 'mobile', 'whatsapp',
        'address', 'city', 'state', 'country', 'preferred_contact', 'project_name', 'project_type', 'applications', 'project_stage',
        'expected_install_date', 'piece_count', 'installation_type', 'product_name', 'product_code', 'finish', 'slab_selection',
        'quantity', 'unit', 'total_area_sqm', 'cutouts_required', 'cutout_count', 'thickness', 'edge_profile', 'backsplash',
        'waterfall_edge', 'file_count', 'email_status', 'webhook_status'];
    $lines = array_map(function ($r) {
        $x = json_decode($r['record_json'], true);
        $c = $x['client'];
        $p = $x['project'];
        return [$r['reference'], $r['created_at'], $r['status'], $c['fullName'], $c['company'], $c['role'], $c['email'],
            $c['mobile']['e164'] ?? $c['mobile']['display'], $c['whatsapp']['e164'] ?? '', $c['address'], $c['city'],
            $c['state'], $c['country']['name'], $c['preferredContact'], $p['projectName'], $p['projectType'],
            implode('; ', $p['applications']), $p['stage'], $p['expectedInstallDate'], $p['pieceCount'] ?? '',
            $p['installationType'], $x['product']['name'], $x['product']['code'], $x['product']['finish'], $x['product']['slabSelection'], $x['product']['quantity'],
            $x['dimensions']['unit'], $x['dimensions']['totalAreaSqm'] ?? '', $x['cutouts']['required'] ? 'yes' : 'no', count($x['cutouts']['items']),
            $x['thickness']['display'], $x['edgeProfile']['name'], $x['fabrication']['backsplash'], $x['fabrication']['waterfallEdge'], count($x['files']),
            $r['email_status'], $r['webhook_status']];
    }, $rows);
    send_csv('artizia-submissions.csv', $header, $lines);
}

function admin_export_pieces(): void
{
    $header = ['reference', 'client_name', 'position', 'name', 'shape', 'unit', 'length_entered', 'length_mm', 'width_entered', 'width_mm', 'quantity', 'area_sqm', 'notes'];
    $rows = App::store()->query('
      SELECT s.reference, s.client_name, p.position, p.name, p.shape, p.unit, p.length_entered, p.length_mm,
             p.width_entered, p.width_mm, p.quantity, p.area_sqm, p.notes
      FROM submission_pieces p JOIN submissions s ON s.id = p.submission_id ORDER BY s.id, p.position');
    send_csv('artizia-pieces.csv', $header, array_map(fn ($r) => array_map(fn ($h) => $r[$h], $header), $rows));
}

function admin_export_cutouts(): void
{
    $header = ['reference', 'client_name', 'position', 'piece_position', 'piece_name', 'type_label', 'quantity', 'shape', 'unit',
        'length_entered', 'length_mm', 'width_entered', 'width_mm', 'diameter_entered', 'diameter_mm', 'reference_point',
        'x_entered', 'x_mm', 'y_entered', 'y_mm', 'notes', 'warnings'];
    $rows = App::store()->query('
      SELECT s.reference, s.client_name, c.position, c.piece_position, c.piece_name, c.type_label, c.quantity, c.shape, c.unit,
             c.length_entered, c.length_mm, c.width_entered, c.width_mm, c.diameter_entered, c.diameter_mm, c.reference_point,
             c.x_entered, c.x_mm, c.y_entered, c.y_mm, c.notes, c.warnings
      FROM submission_cutouts c JOIN submissions s ON s.id = c.submission_id ORDER BY s.id, c.position');
    send_csv('artizia-cutouts.csv', $header, array_map(fn ($r) => array_map(fn ($h) => $r[$h], $header), $rows));
}

// ====================================================================== Settings

const SIMPLE_EMAIL_RE = '/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/D';

function admin_settings(string $method): void
{
    $c = App::config();
    $errors = [];
    $values = [];
    foreach (App::EDITABLE as $k) $values[$k] = (string) ($c[$k] ?? '');
    if ($method === 'POST') {
        $in = fn (string $k) => js_trim(str_replace(["\r", "\n"], '', (string) ($_POST[$k] ?? '')));
        foreach (['time_zone', 'public_url', 'team_email', 'mail_from', 'smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user', 'webhook_url'] as $k) $values[$k] = $in($k);
        // Secrets: an empty box keeps the saved value; the "remove" tick clears it.
        foreach (['smtp_pass', 'webhook_secret'] as $k) {
            $new = (string) ($_POST[$k] ?? '');
            if (!empty($_POST["clear_$k"])) $values[$k] = '';
            elseif ($new !== '') $values[$k] = str_replace(["\r", "\n"], '', $new);
        }
        if (!in_array($values['time_zone'], \DateTimeZone::listIdentifiers(), true)) $errors[] = 'Choose a time zone from the list.';
        if ($values['public_url'] !== '' && !preg_match('#^https?://[^\s/]+(/\S*)?$#Di', $values['public_url'])) $errors[] = 'The public address must start with https://';
        foreach (array_filter(array_map('trim', explode(',', $values['team_email']))) as $e) {
            if (!preg_match(SIMPLE_EMAIL_RE, $e)) $errors[] = "\"$e\" is not a valid team email address.";
        }
        if ($values['mail_from'] !== '' && !preg_match(SIMPLE_EMAIL_RE, parse_address($values['mail_from'])['address'])) $errors[] = 'The sender must be an email address, optionally with a name: Artizia Orders <orders@example.com>';
        if ($values['smtp_host'] !== '' && !preg_match('/^[A-Za-z0-9.-]+$/D', $values['smtp_host'])) $errors[] = 'The SMTP server must be a host name such as smtp.hostinger.com';
        $port = (int) $values['smtp_port'];
        if ($port < 1 || $port > 65535 || (string) $port !== $values['smtp_port']) $errors[] = 'The SMTP port must be a number such as 465 or 587.';
        if (!in_array($values['smtp_secure'], ['auto', 'ssl', 'starttls', 'none'], true)) $errors[] = 'Choose a connection security option.';
        if ($values['webhook_url'] !== '' && !preg_match('#^https?://\S+$#Di', $values['webhook_url'])) $errors[] = 'The webhook address must start with https://';
        if (!$errors) {
            $values['smtp_port'] = $port;
            App::saveSettings($values);
            flash('Settings saved.');
            redirect(admin_url('settings'));
            return;
        }
    }
    admin_page($errors ? 400 : 200, 'Settings', settings_form($values, $errors));
}

function settings_form(array $v, array $errors): string
{
    $zones = '';
    foreach (\DateTimeZone::listIdentifiers() as $z) $zones .= '<option' . ($z === $v['time_zone'] ? ' selected' : '') . '>' . esc($z) . '</option>';
    $secureOptions = '';
    foreach (['auto' => 'Automatic (SSL on port 465, otherwise STARTTLS)', 'ssl' => 'SSL/TLS', 'starttls' => 'STARTTLS', 'none' => 'None (not recommended)'] as $k => $label) {
        $secureOptions .= '<option value="' . $k . '"' . ($k === $v['smtp_secure'] ? ' selected' : '') . '>' . esc($label) . '</option>';
    }
    $secret = function (string $name, string $label, string $help) use ($v): string {
        $saved = (string) $v[$name] !== '';
        return '<label>' . esc($label) . '<input type="password" name="' . $name . '" autocomplete="new-password" placeholder="' . ($saved ? '•••••••• (saved — leave empty to keep)' : '') . '"></label>'
            . ($saved ? '<label class="check"><input type="checkbox" name="clear_' . $name . '" value="1"> Remove the saved ' . esc(strtolower($label)) . '</label>' : '')
            . '<p class="hint">' . $help . '</p>';
    };
    $missing = App::emailMissing();
    $err = $errors ? '<div class="flash flash-error" role="alert">' . implode('<br>', array_map(__NAMESPACE__ . '\esc', $errors)) . '</div>' : '';
    return '<p><a href="' . esc(admin_url()) . '">← All submissions</a></p>' . take_flash() . $err . '
      <h1>Settings</h1>
      <p class="muted">Orders are always saved here first. These settings control who is told about new orders.</p>
      <form method="post" action="' . esc(admin_url('settings')) . '" class="settings">' . csrf_field() . '
        <fieldset><legend>Email notifications</legend>
          <p class="muted small">Status: ' . ($missing ? 'not set up (missing: ' . esc(implode(', ', $missing)) . ')' : 'ready') . '</p>
          <label>Team email address(es)<input name="team_email" value="' . esc($v['team_email']) . '" placeholder="orders@example.com, sales@example.com"></label>
          <p class="hint">Who receives each new order. Separate several addresses with commas.</p>
          <label>Sender<input name="mail_from" value="' . esc($v['mail_from']) . '" placeholder="Artizia Countertop Studio &lt;orders@example.com&gt;"></label>
          <p class="hint">Usually the same mailbox as the SMTP username below.</p>
          <div class="row">
            <label class="grow">SMTP server<input name="smtp_host" value="' . esc($v['smtp_host']) . '" placeholder="smtp.hostinger.com"></label>
            <label>Port<input name="smtp_port" value="' . esc($v['smtp_port']) . '" inputmode="numeric" size="6"></label>
          </div>
          <label>Connection security<select name="smtp_secure">' . $secureOptions . '</select></label>
          <label>SMTP username<input name="smtp_user" value="' . esc($v['smtp_user']) . '" autocomplete="off" placeholder="orders@example.com"></label>
          ' . $secret('smtp_pass', 'SMTP password', 'The password of that mailbox. It is stored on this server only and never shown again.') . '
        </fieldset>
        <fieldset><legend>Webhook (optional)</legend>
          <label>Webhook address<input name="webhook_url" value="' . esc($v['webhook_url']) . '" placeholder="https://script.google.com/macros/s/…/exec"></label>
          <p class="hint">Each new order is also sent here as JSON, e.g. to a Google Sheet, a CRM, Zapier or Make. Leave empty to turn off.</p>
          ' . $secret('webhook_secret', 'Webhook secret', 'Optional. Used to sign each request (X-Artizia-Signature header).') . '
        </fieldset>
        <fieldset><legend>General</legend>
          <label>Time zone<select name="time_zone">' . $zones . '</select></label>
          <p class="hint">Used for dates in emails, the PDF and this dashboard.</p>
          <label>Public address of the form (optional)<input name="public_url" value="' . esc($v['public_url']) . '" placeholder="https://example.com/countertop"></label>
          <p class="hint">Used for the “Open in admin dashboard” link in emails. Leave empty to use the address this page is opened with.</p>
        </fieldset>
        <button type="submit">Save settings</button>
      </form>
      <form method="post" action="' . esc(admin_url('settings/test-email')) . '" class="test-mail">' . csrf_field() . '
        <h2 class="section">Test email</h2>
        <p class="muted">Sends a short test message to the team address(es) with the saved settings.</p>
        <button type="submit"' . ($missing ? ' disabled' : '') . '>Send test email</button>
      </form>
      <p class="muted small" style="margin-top:28px"><a href="' . esc(admin_url('password')) . '">Change the admin password</a> · PHP edition ' . esc(VERSION) . '</p>';
}

function admin_test_email(): void
{
    $missing = App::emailMissing();
    if ($missing) {
        flash('Email is not set up yet (missing: ' . implode(', ', $missing) . ').', 'error');
        redirect(admin_url('settings'));
        return;
    }
    $c = App::config();
    try {
        send_mail($c, [
            'from' => (string) $c['mail_from'],
            'to' => App::teamEmails(),
            'subject' => 'Artizia Countertop Studio — test email',
            'text' => "This is a test message from the Artizia Countertop Studio admin.\n\nIf you can read it, new orders will reach this address.\n\nSent " . format_date_time(iso_now(), App::timeZone()) . '.',
            'html' => null,
        ]);
        flash('Test email sent to ' . implode(', ', App::teamEmails()) . '. Check the inbox (and the spam folder).');
    } catch (\Throwable $e) {
        App::log('[admin] test email failed: ' . $e->getMessage());
        flash('The test email could not be sent: ' . $e->getMessage(), 'error');
    }
    redirect(admin_url('settings'));
}

// ====================================================================== Layout

function delivery_pill(string $status): string
{
    $label = ['pending' => 'pending', 'sent' => 'sent', 'failed' => 'failed', 'not_configured' => 'not configured'][$status] ?? $status;
    return '<span class="pill d-' . esc($status) . '">' . esc($label) . '</span>';
}

function admin_page(int $status, string $title, string $body, bool $nav = true): void
{
    $b = App::basePath();
    $navHtml = '';
    if ($nav && admin_account() !== null && !empty($_SESSION['user'])) {
        $navHtml = '<nav class="top"><a href="' . esc(admin_url()) . '">Submissions</a><a href="' . esc(admin_url('settings')) . '">Settings</a>'
            . '<form method="post" action="' . esc(admin_url('logout')) . '">' . csrf_field() . '<button type="submit" class="link">Sign out</button></form></nav>';
    }
    $html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>' . esc($title) . ' · Artizia Admin</title>
<style>
  @font-face{font-family:\'openSans\';font-style:normal;font-display:swap;font-weight:300 800;src:url(' . $b . 'fonts/open-sans-latin-wght-normal.woff2) format(\'woff2-variations\');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
  @font-face{font-family:\'openSans\';font-style:normal;font-display:swap;font-weight:300 800;src:url(' . $b . 'fonts/open-sans-latin-ext-wght-normal.woff2) format(\'woff2-variations\');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
  @font-face{font-family:\'openSans Fallback\';src:local(\'Arial\'),local(\'Helvetica\'),local(\'Liberation Sans\');ascent-override:101.65%;descent-override:27.86%;line-gap-override:0%;size-adjust:105.14%}
  :root{--ink:#111111;--muted:#6b6b6b;--line:#e6e6e6;--band:#f5f5f5;--accent:#111111}
  *{box-sizing:border-box} body{margin:0;background:#fff;color:var(--ink);font:14px/1.55 openSans,"openSans Fallback",sans-serif}
  header{background:#fff;border-bottom:1px solid var(--line);padding:12px 24px;display:flex;align-items:center;gap:16px}
  header .brand{display:inline-flex;color:var(--ink);text-decoration:none;font-weight:700;letter-spacing:.2em}
  header .brand img{display:block;height:28px;width:auto}
  header .sub{color:var(--muted);font-size:13px;font-weight:600;padding-left:16px;border-left:1px solid var(--line)}
  nav.top{margin-left:auto;display:flex;align-items:center;gap:16px;font-size:13px} nav.top form{margin:0}
  button.link{background:none;border:0;color:var(--ink);padding:0;font-weight:400;text-decoration:underline;text-underline-offset:2px}
  button.link:hover{background:none;color:var(--ink)}
  main{max-width:1200px;margin:0 auto;padding:24px}
  a{color:var(--ink);text-underline-offset:2px} .muted{color:var(--muted)} .small{font-size:12px} h1{margin:2px 0 4px;font-size:24px;font-weight:700;letter-spacing:-.01em}
  .eyebrow{font-size:13px;font-weight:600;color:var(--muted)}
  .toolbar{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center}
  .search{display:flex;gap:8px;flex:1;min-width:280px} .search input{flex:1;padding:9px 12px;border:1px solid #cccccc;border-radius:6px;font:inherit}
  .search input:focus,select:focus,.stack input:focus,.settings input:focus{outline:none;border-color:var(--ink);box-shadow:0 0 0 3px rgba(0,0,0,.14)}
  button,.btn{background:#000;color:#fff;border:1px solid #000;border-radius:6px;padding:9px 16px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block}
  button:hover,.btn:hover{background:#2b2b2b;border-color:#2b2b2b;color:#fff}
  button:focus-visible,.btn:focus-visible{outline:2px solid #000;outline-offset:2px}
  button[disabled]{opacity:.45;cursor:not-allowed}
  .btn.ghost{background:#000;color:#fff}
  .exports a{margin-left:12px;font-size:13px}
  .table-wrap{overflow-x:auto;background:#fff;border:1px solid var(--line);border-radius:8px}
  table.list{width:100%;border-collapse:collapse} .list th{text-align:left;font-size:12px;font-weight:600;color:var(--muted);background:var(--band);padding:9px 10px}
  .list td{padding:10px;border-top:1px solid var(--line);vertical-align:top} .list td:first-child a{white-space:nowrap}
  .pill{display:inline-block;white-space:nowrap;padding:1px 8px;border-radius:999px;font-size:12px;background:var(--band);border:1px solid var(--line)}
  .d-sent{background:#ecfdf3;border-color:#abefc6;color:#067647} .d-failed{background:#fef3f2;border-color:#fecdca;color:#b42318}
  .d-not_configured{color:var(--muted)} .status-new{background:#000;border-color:#000;color:#fff}
  .pager{display:flex;justify-content:space-between;margin-top:14px}
  .detail-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:12px;margin-bottom:18px}
  .actions{display:flex;gap:8px;flex-wrap:wrap}
  .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-bottom:22px}
  .card{background:#fff;border:1px solid var(--line);border-radius:8px;padding:14px} .card.center{text-align:center}
  .inline{display:flex;gap:8px;margin-top:6px} select{padding:8px;border:1px solid #cccccc;border-radius:6px;font:inherit;background:#fff}
  .err{color:#b42318;font-size:12px;margin-top:2px;word-break:break-word}
  .spec{background:#fff;border:1px solid var(--line);border-radius:8px;padding:22px}
  h2.section{font-size:15px;font-weight:700;color:var(--ink);margin:26px 0 8px}
  .files{background:#fff;border:1px solid var(--line);border-radius:8px;padding:12px 12px 12px 30px} .files li{margin:6px 0} .files .muted{margin-left:8px;font-size:12px}
  .flash{border-radius:8px;padding:10px 14px;margin:0 0 16px;border:1px solid var(--line);background:var(--band)}
  .flash-ok{background:#ecfdf3;border-color:#abefc6;color:#067647} .flash-error{background:#fef3f2;border-color:#fecdca;color:#b42318}
  .flash-warn{background:#fffaeb;border-color:#fedf89;color:#93370d}
  .narrow{max-width:440px;margin:24px auto}
  .stack{display:grid;gap:14px;margin-top:18px} .stack label,.settings label{display:grid;gap:4px;font-weight:600;font-size:13px}
  .stack input,.settings input:not([type=checkbox]){padding:9px 12px;border:1px solid #cccccc;border-radius:6px;font:inherit;font-weight:400;width:100%}
  .settings{max-width:640px;display:grid;gap:18px;margin-top:16px} .settings select{width:100%;font-weight:400}
  fieldset{border:1px solid var(--line);border-radius:8px;padding:16px;display:grid;gap:10px;margin:0} legend{font-weight:700;padding:0 6px}
  .settings .row{display:flex;gap:12px} .settings .grow{flex:1}
  .settings label.check{display:flex;gap:8px;align-items:center;font-weight:400}
  .hint{margin:-6px 0 0;color:var(--muted);font-size:12px}
  .test-mail{max-width:640px} code{background:var(--band);padding:1px 5px;border-radius:4px;font-size:12px}
</style></head><body>
<header><a class="brand" href="' . esc(admin_url()) . '"><img src="' . $b . 'artizia-logo.png" alt="ARTIZIA" width="113" height="28"></a><span class="sub">Countertop Studio · Admin</span>' . $navHtml . '</header>
<main>' . $body . '</main></body></html>';
    send_text($status, $html, 'text/html; charset=utf-8');
}
