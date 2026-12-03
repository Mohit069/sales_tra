/**
 * SQLite persistence using Node's built-in `node:sqlite` (no native build step).
 * Every submission is stored as:
 *   - one row in `submissions` (key fields + the full structured record as JSON),
 *   - one row per countertop piece in `submission_pieces`,
 *   - one row per cutout in `submission_cutouts`,
 *   - one row per uploaded file in `submission_files`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SubmissionRecord } from '../shared/spec';
import type { FormData } from '../shared/types';

export type DeliveryStatus = 'pending' | 'sent' | 'failed' | 'not_configured';

export interface StoredFile {
  clientFileId: string;
  category: string;
  relatedTo: string | null;
  originalName: string;
  storedName: string;
  mime: string;
  size: number;
  sha256: string;
}

export interface SubmissionRow {
  id: number;
  reference: string;
  created_at: string;
  status: string;
  client_name: string;
  company: string | null;
  email: string;
  mobile: string | null;
  city: string | null;
  country: string | null;
  product_name: string | null;
  piece_count: number;
  cutout_count: number;
  edge_profile: string | null;
  thickness: string | null;
  record_json: string;
  form_json: string;
  pdf_path: string | null;
  download_token: string;
  email_status: DeliveryStatus;
  email_error: string | null;
  email_sent_at: string | null;
  webhook_status: DeliveryStatus;
  webhook_error: string | null;
  webhook_sent_at: string | null;
}

export interface FileRow {
  id: number;
  submission_id: number;
  client_file_id: string;
  category: string;
  related_to: string | null;
  original_name: string;
  stored_name: string;
  mime: string;
  size: number;
  sha256: string;
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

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
`;

export class SubmissionStore {
  readonly db: DatabaseSync;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(path.join(dataDir, 'submissions.db'));
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  referenceExists(reference: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM submissions WHERE reference = ?').get(reference));
  }

  insertSubmission(args: {
    record: SubmissionRecord;
    form: FormData;
    files: StoredFile[];
    downloadToken: string;
    ipHash: string | null;
    userAgent: string | null;
  }): number {
    const { record, form, files } = args;
    const db = this.db;
    db.exec('BEGIN');
    try {
      const res = db.prepare(`
        INSERT INTO submissions (reference, created_at, client_name, company, email, mobile, city, country,
          product_name, piece_count, cutout_count, edge_profile, thickness, record_json, form_json,
          download_token, ip_hash, user_agent)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        record.reference!, record.submittedAt!, record.client.fullName, record.client.company || null,
        record.client.email, record.client.mobile.e164 ?? record.client.mobile.display, record.client.city,
        record.client.country.name, record.product.name, record.dimensions.pieces.length,
        record.cutouts.items.length, record.edgeProfile.name, record.thickness.display,
        JSON.stringify(record), JSON.stringify(form), args.downloadToken, args.ipHash, args.userAgent,
      );
      const submissionId = Number(res.lastInsertRowid);

      const insPiece = db.prepare(`
        INSERT INTO submission_pieces (submission_id, position, client_piece_id, name, shape, unit,
          length_entered, length_mm, width_entered, width_mm, quantity, area_sqm, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const pc of record.dimensions.pieces) {
        insPiece.run(submissionId, pc.index, pc.id, pc.name, pc.shape, record.dimensions.unit,
          pc.length?.entered ?? null, pc.length?.mm ?? null, pc.width?.entered ?? null, pc.width?.mm ?? null,
          pc.quantity, pc.areaSqm, pc.notes || null);
      }

      const insCutout = db.prepare(`
        INSERT INTO submission_cutouts (submission_id, position, client_cutout_id, piece_position, piece_name,
          type, type_label, quantity, shape, unit, length_entered, length_mm, width_entered, width_mm,
          diameter_entered, diameter_mm, reference_point, x_entered, x_mm, y_entered, y_mm, notes, warnings)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const ct of record.cutouts.items) {
        insCutout.run(submissionId, ct.index, ct.id, ct.pieceIndex, ct.pieceName || null, ct.type, ct.typeLabel,
          ct.quantity, ct.shape, record.dimensions.unit,
          ct.length?.entered ?? null, ct.length?.mm ?? null, ct.width?.entered ?? null, ct.width?.mm ?? null,
          ct.diameter?.entered ?? null, ct.diameter?.mm ?? null, ct.reference,
          ct.x?.entered ?? null, ct.x?.mm ?? null, ct.y?.entered ?? null, ct.y?.mm ?? null,
          ct.notes || null, ct.warnings.length ? ct.warnings.join(' | ') : null);
      }

      const insFile = db.prepare(`
        INSERT INTO submission_files (submission_id, client_file_id, category, related_to, original_name,
          stored_name, mime, size, sha256)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const f of files) {
        insFile.run(submissionId, f.clientFileId, f.category, f.relatedTo, f.originalName, f.storedName, f.mime, f.size, f.sha256);
      }
      db.exec('COMMIT');
      return submissionId;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  setPdfPath(id: number, pdfPath: string): void {
    this.db.prepare('UPDATE submissions SET pdf_path = ? WHERE id = ?').run(pdfPath, id);
  }

  setDelivery(id: number, channel: 'email' | 'webhook', status: DeliveryStatus, error: string | null): void {
    const sentAt = status === 'sent' ? new Date().toISOString() : null;
    const sql = channel === 'email'
      ? 'UPDATE submissions SET email_status = ?, email_error = ?, email_sent_at = COALESCE(?, email_sent_at) WHERE id = ?'
      : 'UPDATE submissions SET webhook_status = ?, webhook_error = ?, webhook_sent_at = COALESCE(?, webhook_sent_at) WHERE id = ?';
    this.db.prepare(sql).run(status, error, sentAt, id);
  }

  setStatus(id: number, status: string): void {
    this.db.prepare('UPDATE submissions SET status = ? WHERE id = ?').run(status, id);
  }

  getByReference(reference: string): SubmissionRow | undefined {
    return this.db.prepare('SELECT * FROM submissions WHERE reference = ?').get(reference) as SubmissionRow | undefined;
  }

  getById(id: number): SubmissionRow | undefined {
    return this.db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as SubmissionRow | undefined;
  }

  list(opts: { search?: string; limit?: number; offset?: number } = {}): SubmissionRow[] {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500);
    const offset = Math.max(opts.offset ?? 0, 0);
    if (opts.search) {
      const q = `%${opts.search.replace(/[%_]/g, (m) => `\\${m}`)}%`;
      return this.db.prepare(`
        SELECT * FROM submissions
        WHERE reference LIKE ? ESCAPE '\\' OR client_name LIKE ? ESCAPE '\\' OR company LIKE ? ESCAPE '\\'
          OR email LIKE ? ESCAPE '\\' OR city LIKE ? ESCAPE '\\' OR product_name LIKE ? ESCAPE '\\'
        ORDER BY id DESC LIMIT ? OFFSET ?
      `).all(q, q, q, q, q, q, limit, offset) as unknown as SubmissionRow[];
    }
    return this.db.prepare('SELECT * FROM submissions ORDER BY id DESC LIMIT ? OFFSET ?').all(limit, offset) as unknown as SubmissionRow[];
  }

  count(): number {
    return Number((this.db.prepare('SELECT COUNT(*) AS n FROM submissions').get() as { n: number }).n);
  }

  files(submissionId: number): FileRow[] {
    return this.db.prepare('SELECT * FROM submission_files WHERE submission_id = ? ORDER BY id').all(submissionId) as unknown as FileRow[];
  }

  pieces(submissionId: number): Record<string, unknown>[] {
    return this.db.prepare('SELECT * FROM submission_pieces WHERE submission_id = ? ORDER BY position').all(submissionId) as Record<string, unknown>[];
  }

  cutouts(submissionId: number): Record<string, unknown>[] {
    return this.db.prepare('SELECT * FROM submission_cutouts WHERE submission_id = ? ORDER BY position').all(submissionId) as Record<string, unknown>[];
  }
}
