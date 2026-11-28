<?php
/* SQLite through PDO. Kept to SQL that works on old SQLite builds too (no RETURNING, no JSON functions required). */

final class DB
{
    private static ?PDO $pdo = null;
    private static int $depth = 0;
    private static array $names = [];
    private static ?bool $json = null;

    public static function file(): string
    {
        return data_dir() . '/artizia.db';
    }

    public static function isOpen(): bool
    {
        return self::$pdo !== null;
    }

    public static function pdo(): PDO
    {
        if (self::$pdo) return self::$pdo;
        if (!in_array('sqlite', PDO::getAvailableDrivers(), true)) {
            throw new HttpError(500, 'The PHP SQLite extension (pdo_sqlite) is not enabled on this hosting. Enable it in hPanel → Advanced → PHP Configuration → Extensions.');
        }
        $pdo = new PDO('sqlite:' . self::file(), null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_STRINGIFY_FETCHES => false,
            PDO::ATTR_TIMEOUT => 10,
        ]);
        $pdo->exec('PRAGMA foreign_keys = ON');
        $pdo->exec('PRAGMA busy_timeout = 10000');
        self::$pdo = $pdo;
        return $pdo;
    }

    /** Only bind the named parameters the SQL actually uses (PDO rejects extras). */
    private static function bind(PDOStatement $st, string $sql, array $params): void
    {
        if (!$params) return;
        if (array_is_list($params)) {
            foreach ($params as $i => $v) self::bindOne($st, $i + 1, $v);
            return;
        }
        if (!isset(self::$names[$sql])) {
            preg_match_all('/(?<![:\w]):([A-Za-z_][A-Za-z0-9_]*)/', $sql, $m);
            self::$names[$sql] = array_flip($m[1]);
        }
        foreach ($params as $k => $v) {
            if (isset(self::$names[$sql][$k])) self::bindOne($st, ':' . $k, $v);
        }
    }

    private static function bindOne(PDOStatement $st, $key, $v): void
    {
        if ($v === null) $st->bindValue($key, null, PDO::PARAM_NULL);
        elseif (is_bool($v)) $st->bindValue($key, $v ? 1 : 0, PDO::PARAM_INT);
        elseif (is_int($v)) $st->bindValue($key, $v, PDO::PARAM_INT);
        elseif (is_float($v)) $st->bindValue($key, is_finite($v) ? json_encode($v) : null, is_finite($v) ? PDO::PARAM_STR : PDO::PARAM_NULL);
        elseif (is_array($v) || is_object($v)) $st->bindValue($key, json_encode_app($v), PDO::PARAM_STR);
        else $st->bindValue($key, (string)$v, PDO::PARAM_STR);
    }

    private static function stmt(string $sql, array $params): PDOStatement
    {
        $st = self::pdo()->prepare($sql);
        self::bind($st, $sql, $params);
        $st->execute();
        return $st;
    }

    public static function all(string $sql, array $params = []): array
    {
        return self::stmt($sql, $params)->fetchAll();
    }

    public static function get(string $sql, array $params = []): ?array
    {
        $row = self::stmt($sql, $params)->fetch();
        return $row === false ? null : $row;
    }

    public static function value(string $sql, array $params = [])
    {
        $row = self::stmt($sql, $params)->fetch(PDO::FETCH_NUM);
        return $row === false ? null : $row[0];
    }

    /** @return array{changes:int,id:int} */
    public static function run(string $sql, array $params = []): array
    {
        $st = self::stmt($sql, $params);
        return ['changes' => $st->rowCount(), 'id' => (int)self::pdo()->lastInsertId()];
    }

    public static function exec(string $sql): void
    {
        self::pdo()->exec($sql);
    }

    /** Run $fn in a transaction (nested calls join the outer one). */
    public static function tx(callable $fn)
    {
        if (self::$depth > 0) {
            self::$depth++;
            try { return $fn(); } finally { self::$depth--; }
        }
        self::pdo()->exec('BEGIN IMMEDIATE');
        self::$depth = 1;
        try {
            $r = $fn();
            self::pdo()->exec('COMMIT');
            return $r;
        } catch (Throwable $e) {
            try { self::pdo()->exec('ROLLBACK'); } catch (Throwable $_) { /* already rolled back */ }
            throw $e;
        } finally {
            self::$depth = 0;
        }
    }

    public static function sqliteVersion(): string
    {
        return (string)self::value('SELECT sqlite_version()');
    }

    /** JSON1 is optional — used for nicer search when present. */
    public static function hasJson(): bool
    {
        if (self::$json === null) {
            try { self::$json = self::value("SELECT json_extract('{\"a\":1}', '\$.a')") == 1; } catch (Throwable $e) { self::$json = false; }
        }
        return self::$json;
    }

    public static function migrate(): void
    {
        $migrations = require APP_DIR . '/lib/migrations.php';
        $current = (int)self::value('PRAGMA user_version');
        for ($v = $current; $v < count($migrations); $v++) {
            self::tx(function () use ($migrations, $v) {
                self::exec($migrations[$v]);
                self::exec('PRAGMA user_version = ' . ($v + 1));
            });
        }
    }
}

/**
 * Atomic counter (works on any SQLite version): increments $key and returns the new value.
 * Must be called inside DB::tx (BEGIN IMMEDIATE holds the write lock).
 */
function counter_next(string $key): int
{
    $r = DB::run('UPDATE counters SET value = value + 1 WHERE key = ?', [$key]);
    if (!$r['changes']) DB::run('INSERT INTO counters (key, value) VALUES (?, 1)', [$key]);
    return (int)DB::value('SELECT value FROM counters WHERE key = ?', [$key]);
}

function counter_set(string $key, int $value): void
{
    $r = DB::run('UPDATE counters SET value = ? WHERE key = ?', [$value, $key]);
    if (!$r['changes']) DB::run('INSERT INTO counters (key, value) VALUES (?, ?)', [$key, $value]);
}

function settings_row_set(string $key, string $value): void
{
    $r = DB::run("UPDATE settings SET value = ?, updated_at = datetime('now') WHERE key = ?", [$value, $key]);
    if (!$r['changes']) DB::run("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))", [$key, $value]);
}

/** SQL expression for a field of the JSON client snapshot when JSON1 exists (for WHERE clauses). */
function client_json_like(string $col, array $fields): string
{
    if (DB::hasJson()) {
        return '(' . implode(' OR ', array_map(fn ($f) => "json_extract($col, '\$.$f') LIKE :q", $fields)) . ')';
    }
    return "$col LIKE :q";
}

function client_name_of($json): ?string
{
    $c = json_col($json, []);
    return is_array($c) ? ($c['name'] ?? null) : null;
}
