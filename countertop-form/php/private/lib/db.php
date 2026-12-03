<?php
/**
 * SQLite storage (PDO). Same tables as server/db.ts, so the data of both editions is
 * interchangeable: one row per submission, plus one row per piece, cutout and uploaded file.
 * Two extra tables support the PHP edition: request counters (rate limiting, login throttling).
 */
declare(strict_types=1);

namespace Countertop;

const SCHEMA_SQL = <<<'SQL'
CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  client_name TEXT NOT NULL,
  company TEXT,
  email TEXT NOT NULL,
  mobile TEXT,
  city TEXT,
  country TEXT,
  product_name TEXT,
  piece_count INTEGER NOT NULL DEFAULT 0,
  cutout_count INTEGER NOT NULL DEFAULT 0,
  edge_profile TEXT,
  thickness TEXT,
  record_json TEXT NOT NULL,
  form_json TEXT NOT NULL,
  pdf_path TEXT,
  download_token TEXT NOT NULL,
  email_status TEXT NOT NULL DEFAULT 'pending',
  email_error TEXT,
  email_sent_at TEXT,
  webhook_status TEXT NOT NULL DEFAULT 'pending',
  webhook_error TEXT,
  webhook_sent_at TEXT,
  ip_hash TEXT,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_submissions_created ON submissions(created_at);

CREATE TABLE IF NOT EXISTS submission_pieces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  client_piece_id TEXT NOT NULL,
  name TEXT NOT NULL,
  shape TEXT NOT NULL,
  unit TEXT NOT NULL,
  length_entered TEXT,
  length_mm REAL,
  width_entered TEXT,
  width_mm REAL,
  quantity INTEGER NOT NULL,
  area_sqm REAL,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_pieces_submission ON submission_pieces(submission_id);

CREATE TABLE IF NOT EXISTS submission_cutouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  client_cutout_id TEXT NOT NULL,
  piece_position INTEGER,
  piece_name TEXT,
  type TEXT NOT NULL,
  type_label TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  shape TEXT NOT NULL,
  unit TEXT NOT NULL,
  length_entered TEXT,
  length_mm REAL,
  width_entered TEXT,
  width_mm REAL,
  diameter_entered TEXT,
  diameter_mm REAL,
  reference_point TEXT NOT NULL,
  x_entered TEXT,
  x_mm REAL,
  y_entered TEXT,
  y_mm REAL,
  notes TEXT,
  warnings TEXT
);
CREATE INDEX IF NOT EXISTS idx_cutouts_submission ON submission_cutouts(submission_id);

CREATE TABLE IF NOT EXISTS submission_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  client_file_id TEXT NOT NULL,
  category TEXT NOT NULL,
  related_to TEXT,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_files_submission ON submission_files(submission_id);

CREATE TABLE IF NOT EXISTS request_hits (
  bucket TEXT NOT NULL,
  key TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_request_hits ON request_hits(bucket, key, at);
SQL;

final class Store
{
    public readonly \PDO $db;

    public function __construct(string $dataDir)
    {
        if (!is_dir($dataDir)) mkdir($dataDir, 0755, true);
        $this->db = new \PDO('sqlite:' . $dataDir . '/submissions.db', null, null, [
            \PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION,
            \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC,
            \PDO::ATTR_TIMEOUT => 10,
        ]);
        $this->db->exec('PRAGMA journal_mode = WAL');
        $this->db->exec('PRAGMA foreign_keys = ON');
        $this->db->exec('PRAGMA busy_timeout = 10000');
        $this->db->exec(SCHEMA_SQL);
    }

    public function referenceExists(string $reference): bool
    {
        $st = $this->db->prepare('SELECT 1 FROM submissions WHERE reference = ?');
        $st->execute([$reference]);
        return (bool) $st->fetchColumn();
    }

    /** @param array{record:array,form:array,files:array,downloadToken:string,ipHash:?string,userAgent:?string} $a */
    public function insertSubmission(array $a): int
    {
        $r = $a['record'];
        $db = $this->db;
        $db->beginTransaction();
        try {
            $db->prepare('
                INSERT INTO submissions (reference, created_at, client_name, company, email, mobile, city, country,
                  product_name, piece_count, cutout_count, edge_profile, thickness, record_json, form_json,
                  download_token, ip_hash, user_agent)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ')->execute([
                $r['reference'], $r['submittedAt'], $r['client']['fullName'], $r['client']['company'] !== '' ? $r['client']['company'] : null,
                $r['client']['email'], $r['client']['mobile']['e164'] ?? $r['client']['mobile']['display'], $r['client']['city'],
                $r['client']['country']['name'], $r['product']['name'], count($r['dimensions']['pieces']),
                count($r['cutouts']['items']), $r['edgeProfile']['name'], $r['thickness']['display'],
                json_out($r), json_out($a['form']), $a['downloadToken'], $a['ipHash'], $a['userAgent'],
            ]);
            $id = (int) $db->lastInsertId();

            $insPiece = $db->prepare('
                INSERT INTO submission_pieces (submission_id, position, client_piece_id, name, shape, unit,
                  length_entered, length_mm, width_entered, width_mm, quantity, area_sqm, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ');
            foreach ($r['dimensions']['pieces'] as $pc) {
                $insPiece->execute([$id, $pc['index'], $pc['id'], $pc['name'], $pc['shape'], $r['dimensions']['unit'],
                    $pc['length']['entered'] ?? null, $pc['length']['mm'] ?? null, $pc['width']['entered'] ?? null, $pc['width']['mm'] ?? null,
                    $pc['quantity'], $pc['areaSqm'], $pc['notes'] !== '' ? $pc['notes'] : null]);
            }

            $insCutout = $db->prepare('
                INSERT INTO submission_cutouts (submission_id, position, client_cutout_id, piece_position, piece_name,
                  type, type_label, quantity, shape, unit, length_entered, length_mm, width_entered, width_mm,
                  diameter_entered, diameter_mm, reference_point, x_entered, x_mm, y_entered, y_mm, notes, warnings)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ');
            foreach ($r['cutouts']['items'] as $ct) {
                $insCutout->execute([$id, $ct['index'], $ct['id'], $ct['pieceIndex'], $ct['pieceName'] !== '' ? $ct['pieceName'] : null,
                    $ct['type'], $ct['typeLabel'], $ct['quantity'], $ct['shape'], $r['dimensions']['unit'],
                    $ct['length']['entered'] ?? null, $ct['length']['mm'] ?? null, $ct['width']['entered'] ?? null, $ct['width']['mm'] ?? null,
                    $ct['diameter']['entered'] ?? null, $ct['diameter']['mm'] ?? null, $ct['reference'],
                    $ct['x']['entered'] ?? null, $ct['x']['mm'] ?? null, $ct['y']['entered'] ?? null, $ct['y']['mm'] ?? null,
                    $ct['notes'] !== '' ? $ct['notes'] : null, $ct['warnings'] ? implode(' | ', $ct['warnings']) : null]);
            }

            $insFile = $db->prepare('
                INSERT INTO submission_files (submission_id, client_file_id, category, related_to, original_name,
                  stored_name, mime, size, sha256)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ');
            foreach ($a['files'] as $f) {
                $insFile->execute([$id, $f['clientFileId'], $f['category'], $f['relatedTo'], $f['originalName'], $f['storedName'], $f['mime'], $f['size'], $f['sha256']]);
            }
            $db->commit();
            return $id;
        } catch (\Throwable $e) {
            $db->rollBack();
            throw $e;
        }
    }

    public function setPdfPath(int $id, string $path): void
    {
        $this->db->prepare('UPDATE submissions SET pdf_path = ? WHERE id = ?')->execute([$path, $id]);
    }

    public function setDelivery(int $id, string $channel, string $status, ?string $error): void
    {
        $sentAt = $status === 'sent' ? iso_now() : null;
        $sql = $channel === 'email'
            ? 'UPDATE submissions SET email_status = ?, email_error = ?, email_sent_at = COALESCE(?, email_sent_at) WHERE id = ?'
            : 'UPDATE submissions SET webhook_status = ?, webhook_error = ?, webhook_sent_at = COALESCE(?, webhook_sent_at) WHERE id = ?';
        $this->db->prepare($sql)->execute([$status, $error, $sentAt, $id]);
    }

    public function setStatus(int $id, string $status): void
    {
        $this->db->prepare('UPDATE submissions SET status = ? WHERE id = ?')->execute([$status, $id]);
    }

    public function getByReference(string $reference): ?array
    {
        $st = $this->db->prepare('SELECT * FROM submissions WHERE reference = ?');
        $st->execute([$reference]);
        return $st->fetch() ?: null;
    }

    public function getById(int $id): ?array
    {
        $st = $this->db->prepare('SELECT * FROM submissions WHERE id = ?');
        $st->execute([$id]);
        return $st->fetch() ?: null;
    }

    public function list(string $search = '', int $limit = 50, int $offset = 0): array
    {
        $limit = min(max($limit, 1), 500);
        $offset = max($offset, 0);
        if ($search !== '') {
            $q = '%' . preg_replace('/[%_\\\\]/', '\\\\$0', $search) . '%';
            $st = $this->db->prepare("
                SELECT * FROM submissions
                WHERE reference LIKE :q ESCAPE '\\' OR client_name LIKE :q ESCAPE '\\' OR company LIKE :q ESCAPE '\\'
                  OR email LIKE :q ESCAPE '\\' OR city LIKE :q ESCAPE '\\' OR product_name LIKE :q ESCAPE '\\'
                ORDER BY id DESC LIMIT :limit OFFSET :offset
            ");
            $st->bindValue(':q', $q);
        } else {
            $st = $this->db->prepare('SELECT * FROM submissions ORDER BY id DESC LIMIT :limit OFFSET :offset');
        }
        $st->bindValue(':limit', $limit, \PDO::PARAM_INT);
        $st->bindValue(':offset', $offset, \PDO::PARAM_INT);
        $st->execute();
        return $st->fetchAll();
    }

    public function count(): int
    {
        return (int) $this->db->query('SELECT COUNT(*) FROM submissions')->fetchColumn();
    }

    public function files(int $submissionId): array
    {
        $st = $this->db->prepare('SELECT * FROM submission_files WHERE submission_id = ? ORDER BY id');
        $st->execute([$submissionId]);
        return $st->fetchAll();
    }

    public function query(string $sql, array $params = []): array
    {
        $st = $this->db->prepare($sql);
        $st->execute($params);
        return $st->fetchAll();
    }

    /**
     * Records a hit and returns how many hits this key has in the window (including this one).
     * Used for the submission rate limit and for throttling admin logins.
     */
    public function hit(string $bucket, string $key, int $windowSeconds, bool $record = true): int
    {
        $now = time();
        $this->db->prepare('DELETE FROM request_hits WHERE bucket = ? AND at < ?')->execute([$bucket, $now - $windowSeconds]);
        if ($record) $this->db->prepare('INSERT INTO request_hits (bucket, key, at) VALUES (?, ?, ?)')->execute([$bucket, $key, $now]);
        $st = $this->db->prepare('SELECT COUNT(*) FROM request_hits WHERE bucket = ? AND key = ? AND at >= ?');
        $st->execute([$bucket, $key, $now - $windowSeconds]);
        return (int) $st->fetchColumn();
    }

    public function clearHits(string $bucket, string $key): void
    {
        $this->db->prepare('DELETE FROM request_hits WHERE bucket = ? AND key = ?')->execute([$bucket, $key]);
    }
}
