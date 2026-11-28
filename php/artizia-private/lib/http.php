<?php
/* Requests, responses, routing and HTTP errors. */

class HttpError extends Exception
{
    public int $status;
    public $details;

    public function __construct(int $status, string $message, $details = null)
    {
        parent::__construct($message);
        $this->status = $status;
        $this->details = $details;
    }
}

function bad_request(string $m, $d = null): HttpError { return new HttpError(400, $m, $d); }
function not_found(string $m = 'Not found'): HttpError { return new HttpError(404, $m); }
function forbidden(string $m = 'You do not have permission to do that'): HttpError { return new HttpError(403, $m); }
function conflict(string $m, $d = null): HttpError { return new HttpError(409, $m, $d); }

final class Request
{
    public string $method = 'GET';
    public string $path = '/';
    public array $query = [];
    /** @var mixed decoded JSON body (assoc arrays) or $_POST for multipart */
    public $body = [];
    public array $params = [];
    public ?array $user = null;
    private array $headers = [];

    public static function fromGlobals(): self
    {
        $r = new self();
        $r->method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
        $uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
        $uri = rawurldecode($uri);
        $pos = strpos($uri, '/api/');
        $path = $pos === false ? ($uri === '/api' ? '/' : $uri) : substr($uri, $pos + 4);
        if (str_ends_with($path, '/index.php')) $path = '/';
        $r->path = '/' . trim($path, '/');
        $r->query = $_GET;
        foreach ($_SERVER as $k => $v) {
            if (str_starts_with($k, 'HTTP_')) $r->headers[strtolower(str_replace('_', '-', substr($k, 5)))] = $v;
        }
        if (isset($_SERVER['CONTENT_TYPE'])) $r->headers['content-type'] = $_SERVER['CONTENT_TYPE'];
        $type = strtolower($r->headers['content-type'] ?? '');
        if (str_contains($type, 'multipart/form-data') || str_contains($type, 'application/x-www-form-urlencoded')) {
            $r->body = $_POST;
        } else {
            $raw = file_get_contents('php://input');
            if ($raw !== '' && $raw !== false) {
                $decoded = json_decode($raw, true);
                if ($decoded === null && json_last_error() !== JSON_ERROR_NONE) throw new HttpError(400, 'Malformed JSON');
                $r->body = $decoded ?? [];
            }
        }
        if (!is_array($r->body)) $r->body = [];
        return $r;
    }

    public function header(string $name): ?string
    {
        return $this->headers[strtolower($name)] ?? null;
    }

    public function cookie(string $name): ?string
    {
        $v = $_COOKIE[$name] ?? null;
        return is_string($v) ? $v : null;
    }

    public function ip(): string
    {
        return (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    }

    public function isHttps(): bool
    {
        if (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off') return true;
        if (strtolower($this->header('x-forwarded-proto') ?? '') === 'https') return true;
        return (int)($_SERVER['SERVER_PORT'] ?? 0) === 443;
    }

    /** Public origin for share links: config public_url, else the current host. */
    public function origin(): string
    {
        $configured = rtrim((string)cfg('public_url', ''), '/');
        if ($configured) return $configured;
        $host = $this->header('host') ?? ($_SERVER['SERVER_NAME'] ?? 'localhost');
        return ($this->isHttps() ? 'https' : 'http') . '://' . $host;
    }

    public function q(string $key, $default = null)
    {
        $v = $this->query[$key] ?? $default;
        return is_array($v) ? $default : $v;
    }

    public function b(string $key, $default = null)
    {
        return is_array($this->body) && array_key_exists($key, $this->body) ? $this->body[$key] : $default;
    }

    /** Positive integer path parameter (":id"). */
    public function id(string $name = 'id'): int
    {
        $v = $this->params[$name] ?? '';
        if (!preg_match('/^[1-9][0-9]{0,15}$/', (string)$v)) throw bad_request("Invalid $name");
        return (int)$v;
    }
}

final class Router
{
    private static array $routes = [];

    public static function add(string $method, string $pattern, callable $handler): void
    {
        $names = [];
        $regex = preg_replace_callback('#:([A-Za-z_][A-Za-z0-9_]*)#', function ($m) use (&$names) {
            $names[] = $m[1];
            return '([^/]+)';
        }, $pattern);
        self::$routes[] = [$method, '#^' . $regex . '$#', $names, $handler];
    }

    public static function dispatch(Request $req): void
    {
        foreach (self::$routes as [$method, $regex, $names, $handler]) {
            if ($method !== $req->method) continue;
            if (!preg_match($regex, $req->path, $m)) continue;
            foreach ($names as $i => $n) $req->params[$n] = $m[$i + 1];
            $handler($req);
            return;
        }
        throw new HttpError(404, 'Not found');
    }
}

function route(string $method, string $pattern, callable $handler): void
{
    Router::add($method, $pattern, $handler);
}

function json_encode_app($data): string
{
    return json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
}

function json_out($data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode_app($data);
}

/** Decode a JSON column; empty / invalid → $fallback. */
function json_col($v, $fallback)
{
    if ($v === null || $v === '') return $fallback;
    $d = json_decode((string)$v, true);
    return ($d === null && json_last_error() !== JSON_ERROR_NONE) ? $fallback : $d;
}

/** Strings from forms: trim, empty → null. */
function str_or_null($v): ?string
{
    if ($v === null || is_array($v)) return null;
    $s = trim((string)$v);
    return $s === '' ? null : $s;
}

function send_file_download(string $path, string $downloadName, string $type = 'application/octet-stream'): void
{
    header('Content-Type: ' . $type);
    header('Content-Disposition: attachment; filename="' . $downloadName . '"');
    header('Content-Length: ' . filesize($path));
    readfile($path);
}
