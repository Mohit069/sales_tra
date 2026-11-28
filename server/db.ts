import type { DatabaseSync as DatabaseSyncT, SQLInputValue } from 'node:sqlite';
import { config } from './config';
import { MIGRATIONS } from './migrations';

// loaded at runtime (not a static import) so config.ts can silence the experimental warning first
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
export const db: DatabaseSyncT = new DatabaseSync(config.dbFile);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA synchronous = NORMAL;
`);

type Params = Record<string, unknown> | unknown[] | undefined;

type Prepared = { s: ReturnType<DatabaseSyncT['prepare']>; names: Set<string> };
const cache = new Map<string, Prepared>();
function prepared(sql: string): Prepared {
  let p = cache.get(sql);
  if (!p) {
    // node:sqlite rejects unknown named parameters, so remember which ones the SQL uses
    const names = new Set([...sql.matchAll(/[:@$]([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]));
    p = { s: db.prepare(sql), names };
    cache.set(sql, p);
  }
  return p;
}

/** node:sqlite only accepts null/number/bigint/string/bytes — normalise the rest. */
function clean(v: unknown): SQLInputValue {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' || typeof v === 'bigint' || v instanceof Uint8Array) return v as SQLInputValue;
  if (v instanceof Date) return v.toISOString();
  return JSON.stringify(v);
}

function bind(p: Prepared, params: Params): any[] {
  if (params === undefined) return [];
  if (Array.isArray(params)) return params.map(clean);
  const o: Record<string, SQLInputValue> = {};
  for (const [k, v] of Object.entries(params)) if (p.names.has(k)) o[k] = clean(v);
  return [o];
}

export function all<T = Record<string, any>>(sql: string, params?: Params): T[] {
  const p = prepared(sql);
  return p.s.all(...bind(p, params)) as T[];
}
export function get<T = Record<string, any>>(sql: string, params?: Params): T | undefined {
  const p = prepared(sql);
  return p.s.get(...bind(p, params)) as T | undefined;
}
export function run(sql: string, params?: Params): { changes: number; id: number } {
  const p = prepared(sql);
  const r = p.s.run(...bind(p, params));
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
}

let depth = 0;
/** Run fn in a transaction (nested calls join the outer one). */
export function tx<T>(fn: () => T): T {
  if (depth > 0) {
    depth++;
    try { return fn(); } finally { depth--; }
  }
  db.exec('BEGIN IMMEDIATE');
  depth = 1;
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    depth = 0;
  }
}

export const json = <T>(v: unknown, fallback: T): T => {
  if (v === null || v === undefined || v === '') return fallback;
  try { return JSON.parse(String(v)) as T; } catch { return fallback; }
};

export function migrate() {
  const current = Number((get<{ user_version: number }>('PRAGMA user_version')?.user_version) ?? 0);
  for (let v = current; v < MIGRATIONS.length; v++) {
    tx(() => {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
    console.log(`[db] migrated to schema v${v + 1}`);
  }
}
