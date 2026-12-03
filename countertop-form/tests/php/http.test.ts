/**
 * The PHP edition over real HTTP: PHP's built-in server (with php/dev-router.php standing in for
 * .htaccess), a real SQLite database, a local SMTP server and a local webhook receiver.
 * Mirrors tests/api/submissions.test.ts, adds the admin sign-in/setup/settings flows, and checks
 * that the PHP answers are the same as the Node server's for the same requests.
 *
 * Needs PHP 8.1+ with pdo_sqlite (set PHP_BIN to its path if it is not on PATH); skipped otherwise.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { simpleParser, type ParsedMail } from 'mailparser';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FormData } from '../../shared/types';
import { createApp } from '../../server/app';
import { loadConfig } from '../../server/config';
import { TINY_PDF, TINY_PNG, validForm } from '../helpers';

const ROOT = path.resolve(__dirname, '../..');
const PHP = process.env.PHP_BIN || (process.platform === 'win32' && fs.existsSync('C:/xampp/php/php.exe') ? 'C:/xampp/php/php.exe' : 'php');
const hasPhp = (() => {
  const r = spawnSync(PHP, ['-r', 'echo extension_loaded("pdo_sqlite") && PHP_VERSION_ID >= 80100 ? "ok" : "no";'], { encoding: 'utf8' });
  return r.status === 0 && r.stdout === 'ok';
})();
const PREFIX = '/countertop';
const ADMIN = { user: 'artizia-admin', password: 'php-test-password-1' };

type Files = Record<string, { name: string; buf: Buffer; type: string }>;

interface PhpServer {
  url: string; // e.g. http://127.0.0.1:1234/countertop
  origin: string;
  dataDir: string;
  db: () => DatabaseSync;
  close: () => Promise<void>;
}

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

function copyDir(from: string, to: string, skip: (rel: string) => boolean = () => false, rel = '') {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from)) {
    const r = rel ? `${rel}/${entry}` : entry;
    if (skip(r)) continue;
    const a = path.join(from, entry);
    if (fs.statSync(a).isDirectory()) copyDir(a, path.join(to, entry), skip, r);
    else fs.copyFileSync(a, path.join(to, entry));
  }
}

/** Lays out <tmp>/site/countertop like the built folder (without the web form) and starts php -S. */
async function startPhp(settings: Record<string, unknown> = {}): Promise<PhpServer> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'artizia-php-'));
  const site = path.join(tmp, 'site');
  const folder = path.join(site, PREFIX.slice(1));
  copyDir(path.join(ROOT, 'php/public'), folder);
  copyDir(path.join(ROOT, 'php/private'), path.join(folder, 'private'), (r) => r === 'data' || r === 'config.php');
  fs.mkdirSync(path.join(folder, 'private/config'), { recursive: true });
  for (const f of ['catalogue.json', 'edge-profiles.json']) fs.copyFileSync(path.join(ROOT, 'config', f), path.join(folder, 'private/config', f));
  copyDir(path.join(ROOT, 'assets'), path.join(folder, 'private/assets'));
  fs.writeFileSync(path.join(folder, 'index.html'), '<!doctype html><title>form</title><div id="root"></div>');
  // A dot-folder with a space in the path, as in the Node tests.
  const dataDir = path.join(tmp, '.app data');
  const configFile = path.join(tmp, 'config.php');
  fs.writeFileSync(configFile, `<?php return json_decode(${JSON.stringify(JSON.stringify({
    data_dir: dataDir, min_fill_seconds: 2, rate_limit_max: 100, time_zone: 'Asia/Kolkata', ...settings,
  }))}, true);`);

  const port = await freePort();
  const child: ChildProcess = spawn(PHP, ['-d', 'display_errors=stderr', '-d', 'upload_max_filesize=20M', '-d', 'post_max_size=40M',
    '-S', `127.0.0.1:${port}`, '-t', site, path.join(ROOT, 'php/dev-router.php')], {
    env: { ...process.env, COUNTERTOP_CONFIG: configFile, COUNTERTOP_PREFIX: PREFIX },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr!.on('data', (c) => { stderr += c; });
  const origin = `http://127.0.0.1:${port}`;
  const until = Date.now() + 10000;
  for (;;) {
    try {
      if ((await fetch(`${origin}${PREFIX}/api/health`)).ok) break;
    } catch { /* not up yet */ }
    if (Date.now() > until) throw new Error(`php -S did not start: ${stderr}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  let db: DatabaseSync | null = null;
  return {
    url: origin + PREFIX,
    origin,
    dataDir,
    db: () => (db ??= new DatabaseSync(path.join(dataDir, 'submissions.db'), { readOnly: true })),
    close: async () => {
      db?.close();
      child.kill();
      await new Promise((r) => setTimeout(r, 200));
      // PHP errors and warnings must never appear (they would break JSON answers on the live site).
      const problems = stderr.split(/\r?\n/).filter((l) => /PHP (Warning|Notice|Deprecated|Fatal|Parse)|Stack trace/i.test(l));
      fs.rmSync(tmp, { recursive: true, force: true });
      expect(problems).toEqual([]);
    },
  };
}

function body(form: FormData, files: Files = {}, meta = { website: '', elapsedMs: 60000 }) {
  const fd = new globalThis.FormData();
  fd.append('payload', JSON.stringify({ form, meta }));
  for (const [id, f] of Object.entries(files)) fd.append(`file:${id}`, new Blob([new Uint8Array(f.buf)], { type: f.type }), f.name);
  return fd;
}

async function post(url: string, fd: globalThis.FormData) {
  const res = await fetch(`${url}/api/submissions`, { method: 'POST', body: fd });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

async function waitFor<T>(fn: () => T | undefined, ms = 10000): Promise<T> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Timed out waiting for condition');
}

function formWithFiles(): { form: FormData; files: Files } {
  const form = validForm();
  form.fabrication.drawingFiles = [{ id: 'f_plan', name: 'Kitchen plan.pdf', size: TINY_PDF.length, type: 'application/pdf' }];
  form.surface.referenceFiles = [{ id: 'f_ref', name: 'inspiration.png', size: TINY_PNG.length, type: 'image/png' }];
  return {
    form,
    files: {
      f_plan: { name: 'Kitchen plan.pdf', buf: TINY_PDF, type: 'application/pdf' },
      f_ref: { name: 'inspiration.png', buf: TINY_PNG, type: 'image/png' },
    },
  };
}

type Row = Record<string, any>;
const rowByRef = (s: PhpServer, ref: string) => s.db().prepare('SELECT * FROM submissions WHERE reference = ?').get(ref) as Row | undefined;

/** A tiny browser: keeps the session cookie and fills in the CSRF token. */
class Browser {
  cookie = '';
  csrf = '';
  constructor(readonly s: PhpServer) {}

  async get(p: string) {
    const res = await fetch(this.s.url + p, { headers: { Cookie: this.cookie }, redirect: 'manual' });
    this.keep(res);
    const text = await res.text();
    const m = /name="csrf" value="([^"]+)"/.exec(text);
    if (m) this.csrf = m[1];
    return { status: res.status, text, headers: res.headers };
  }

  async post(p: string, fields: Record<string, string>, extra: Record<string, string> = {}) {
    const res = await fetch(this.s.url + p, {
      method: 'POST',
      redirect: 'manual',
      headers: { Cookie: this.cookie, Origin: this.s.origin, 'Content-Type': 'application/x-www-form-urlencoded', ...extra },
      body: new URLSearchParams({ csrf: this.csrf, ...fields }).toString(),
    });
    this.keep(res);
    return { status: res.status, text: await res.text(), location: res.headers.get('location') ?? '' };
  }

  private keep(res: Response) {
    const set = res.headers.getSetCookie().find((c) => c.startsWith('ct_admin='));
    if (set) this.cookie = set.split(';')[0];
  }
}

// ---------------------------------------------------------------------------

describe.skipIf(!hasPhp)('PHP edition: submission workflow with email + webhook', () => {
  const mails: ParsedMail[] = [];
  const hooks: { headers: http.IncomingHttpHeaders; raw: string; url: string }[] = [];
  let smtp: SMTPServer;
  let hookServer: http.Server;
  let s: PhpServer;
  const smtpAuth: { user?: string; pass?: string }[] = [];

  beforeAll(async () => {
    smtp = new SMTPServer({
      authOptional: true,
      allowInsecureAuth: true,
      disabledCommands: ['STARTTLS'],
      logger: false,
      onAuth(auth, _session, cb) {
        smtpAuth.push({ user: auth.username, pass: auth.password ?? undefined });
        cb(null, { user: auth.username });
      },
      onData(stream, _session, cb) {
        simpleParser(stream).then((m) => { mails.push(m); cb(); }).catch(cb);
      },
    });
    await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', () => r()));
    const smtpPort = (smtp.server.address() as AddressInfo).port;

    hookServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        hooks.push({ headers: req.headers, raw, url: req.url ?? '' });
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
      });
    });
    await new Promise<void>((r) => hookServer.listen(0, '127.0.0.1', () => r()));
    const hookPort = (hookServer.address() as AddressInfo).port;

    s = await startPhp({
      smtp_host: '127.0.0.1',
      smtp_port: smtpPort,
      smtp_secure: 'none',
      smtp_user: 'forms@test.invalid',
      smtp_pass: 'smtp-pass-123',
      mail_from: 'Artizia Forms <forms@test.invalid>',
      team_email: 'team@test.invalid, sales@test.invalid',
      webhook_url: `http://127.0.0.1:${hookPort}/hook?token=abc`,
      webhook_secret: 'shh-secret',
      public_url: 'https://forms.test.invalid/countertop',
    });
  });

  afterAll(async () => {
    await s?.close();
    await new Promise<void>((r) => smtp.close(() => r()));
    await new Promise<void>((r) => hookServer.close(() => r()));
  });

  it('serves the same public config as the Node server, without secrets', async () => {
    const res = await fetch(`${s.url}/api/config`);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    const cfg = await res.json();
    expect(cfg.edgeProfiles).toHaveLength(17);
    expect(cfg.catalogue).toEqual({ finishes: [], thicknessesMm: [], products: [] });
    expect(JSON.stringify(cfg)).not.toMatch(/shh-secret|smtp-pass|SMTP/i);
    const node = createApp(loadConfig({ APP_ROOT: ROOT, DATA_DIR: path.join(s.dataDir, 'node') }), { log: () => {} });
    const server = await new Promise<http.Server>((r) => { const x = node.app.listen(0, '127.0.0.1', () => r(x)); });
    try {
      const nodeCfg = await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/config`)).json();
      expect(cfg).toEqual(nodeCfg);
    } finally {
      server.close();
      node.store.close();
    }
  });

  let reference = '';
  let downloadUrl = '';

  it('accepts a valid submission with files and stores every piece, cutout and file separately', async () => {
    const { form, files } = formWithFiles();
    const { status, json } = await post(s.url, body(form, files));
    expect(status).toBe(201);
    expect(json.reference).toMatch(/^ART-\d{6}-[0-9A-Z]{5}$/);
    expect(json.downloadUrl).toMatch(new RegExp(`^${PREFIX}/api/submissions/${json.reference}/pdf\\?token=`));
    reference = json.reference;
    downloadUrl = json.downloadUrl;

    const row = rowByRef(s, reference)!;
    expect(row.client_name).toBe('Priya Sharma');
    expect(row.piece_count).toBe(2);
    expect(row.cutout_count).toBe(2);
    const pieces = s.db().prepare('SELECT * FROM submission_pieces WHERE submission_id = ? ORDER BY position').all(row.id) as Row[];
    expect(pieces.map((p) => [p.name, p.length_mm, p.width_mm])).toEqual([['Main Kitchen Counter', 3000, 600], ['Kitchen Island', 1800, 900]]);
    const cutouts = s.db().prepare('SELECT * FROM submission_cutouts WHERE submission_id = ? ORDER BY position').all(row.id) as Row[];
    expect(cutouts.map((c) => [c.type, c.reference_point, c.x_mm, c.y_mm, c.length_mm, c.width_mm])).toEqual([
      ['sink', 'centre', 900, 300, 800, 450],
      ['hob', 'front-left', 2100, 55, 560, 490],
    ]);
    const stored = s.db().prepare('SELECT * FROM submission_files WHERE submission_id = ? ORDER BY id').all(row.id) as Row[];
    expect(stored.map((f) => [f.category, f.original_name, f.mime])).toEqual([
      ['surface-reference', 'inspiration.png', 'image/png'],
      ['technical-drawing', 'Kitchen plan.pdf', 'application/pdf'],
    ]);
    for (const f of stored) {
      const buf = fs.readFileSync(path.join(s.dataDir, 'uploads', reference, f.stored_name));
      expect(buf.length).toBe(f.size);
      expect(crypto.createHash('sha256').update(buf).digest('hex')).toBe(f.sha256);
    }
    expect(fs.readFileSync(row.pdf_path).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('stores the same record as the Node edition would', async () => {
    const row = rowByRef(s, reference)!;
    const { buildSubmissionRecord } = await import('../../shared/spec');
    const { EDGE_PROFILES } = await import('../helpers');
    const php = JSON.parse(row.record_json);
    const { form } = formWithFiles();
    const expected = buildSubmissionRecord(form, { catalogue: { finishes: [], thicknessesMm: [], products: [] }, edgeProfiles: EDGE_PROFILES, reference, submittedAt: php.submittedAt });
    expect(php).toEqual(JSON.parse(JSON.stringify(expected)));
    expect(JSON.parse(row.form_json)).toEqual(form);
  });

  it('lets the client download their PDF only with the right token', async () => {
    const ok = await fetch(`${s.origin}${downloadUrl}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('application/pdf');
    expect(ok.headers.get('content-disposition')).toContain(`Artizia-Specification-${reference}.pdf`);
    expect(Buffer.from(await ok.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    const bad = await fetch(`${s.url}/api/submissions/${reference}/pdf?token=wrong`);
    expect(bad.status).toBe(404);
    expect((await bad.json()).message).toBe('This specification sheet is not available.');
  });

  it('emails the team with the PDF and uploads attached, logging in to SMTP', async () => {
    const mail = await waitFor(() => mails.find((m) => m.subject?.includes(reference)));
    expect(mail.subject).toBe(`New countertop specification ${reference} — Priya Sharma (Mumbai)`);
    const to = Array.isArray(mail.to) ? mail.to.flatMap((a) => a.value) : mail.to!.value;
    expect(to.map((a) => a.address)).toEqual(['team@test.invalid', 'sales@test.invalid']);
    expect(mail.from?.value[0]).toEqual({ name: 'Artizia Forms', address: 'forms@test.invalid' });
    expect(mail.replyTo?.value[0]).toEqual({ name: 'Priya Sharma', address: 'priya@example.com' });
    expect(mail.attachments.map((a) => a.filename).sort()).toEqual([`Artizia-Specification-${reference}.pdf`, 'Kitchen plan.pdf', 'inspiration.png'].sort());
    const plan = mail.attachments.find((a) => a.filename === 'Kitchen plan.pdf')!;
    expect(plan.content.equals(TINY_PDF)).toBe(true);
    expect(mail.html).toContain('Main Kitchen Counter');
    expect(mail.html).toContain(`https://forms.test.invalid/countertop/admin/submissions/${reference}`);
    expect(mail.text).toContain('X — from left edge: 900 mm');
    expect(smtpAuth.at(-1)).toEqual({ user: 'forms@test.invalid', pass: 'smtp-pass-123' });
    const row = await waitFor(() => { const r = rowByRef(s, reference)!; return r.email_status === 'sent' ? r : undefined; });
    expect(row.email_error).toBeNull();
    expect(row.email_sent_at).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it('posts a signed JSON webhook (e.g. for Google Sheets)', async () => {
    const hook = await waitFor(() => hooks.find((h) => h.raw.includes(reference)));
    expect(hook.url).toBe('/hook?token=abc');
    const expected = `sha256=${crypto.createHmac('sha256', 'shh-secret').update(hook.raw).digest('hex')}`;
    expect(hook.headers['x-artizia-signature']).toBe(expected);
    expect(hook.headers['x-artizia-event']).toBe('submission.created');
    const payload = JSON.parse(hook.raw);
    expect(payload.event).toBe('submission.created');
    expect(payload.adminUrl).toBe(`https://forms.test.invalid/countertop/admin/submissions/${reference}`);
    expect(payload.submission.reference).toBe(reference);
    expect(payload.submission.cutouts.items).toHaveLength(2);
    await waitFor(() => rowByRef(s, reference)!.webhook_status === 'sent' || undefined);
  });

  it('rejects bad submissions with the same answers as the Node server', async () => {
    const node = createApp(loadConfig({ APP_ROOT: ROOT, DATA_DIR: path.join(s.dataDir, 'node2'), MIN_FILL_SECONDS: '2', RATE_LIMIT_MAX: '100' }), { log: () => {} });
    const server = await new Promise<http.Server>((r) => { const x = node.app.listen(0, '127.0.0.1', () => r(x)); });
    const nodeUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const cases: [string, () => globalThis.FormData][] = [
        ['missing fields', () => {
          const form = validForm();
          form.contact.email = '';
          form.dimensions.pieces[0].length = { main: '', inches: '' };
          form.edge.profileId = '';
          return body(form);
        }],
        ['wrong shape', () => { const fd = new globalThis.FormData(); fd.append('payload', '{"form":{"contact":42}}'); return fd; }],
        ['not json', () => { const fd = new globalThis.FormData(); fd.append('payload', 'not json'); return fd; }],
        ['honeypot', () => body(validForm(), {}, { website: 'http://spam.example', elapsedMs: 60000 })],
        ['too fast', () => body(validForm(), {}, { website: '', elapsedMs: 500 })],
        ['fake pdf', () => {
          const form = validForm();
          form.fabrication.drawingFiles = [{ id: 'f_bad', name: 'plan.pdf', size: 20, type: 'application/pdf' }];
          return body(form, { f_bad: { name: 'plan.pdf', buf: Buffer.from('<html>evil</html>'), type: 'application/pdf' } });
        }],
        ['png named .pdf', () => {
          const form = validForm();
          form.fabrication.drawingFiles = [{ id: 'f_x', name: 'plan.pdf', size: TINY_PNG.length, type: 'application/pdf' }];
          return body(form, { f_x: { name: 'plan.pdf', buf: TINY_PNG, type: 'application/pdf' } });
        }],
        ['missing file', () => {
          const form = validForm();
          form.fabrication.drawingFiles = [{ id: 'f_bad', name: 'plan.pdf', size: 20, type: 'application/pdf' }];
          return body(form);
        }],
        ['extra file', () => body(validForm(), { f_x: { name: 'x.png', buf: TINY_PNG, type: 'image/png' } })],
        ['empty file', () => {
          const form = validForm();
          form.fabrication.drawingFiles = [{ id: 'f_e', name: 'empty.pdf', size: 1, type: 'application/pdf' }];
          return body(form, { f_e: { name: 'empty.pdf', buf: Buffer.alloc(0), type: 'application/pdf' } });
        }],
      ];
      for (const [name, make] of cases) {
        const [php, nodeRes] = [await post(s.url, make()), await post(nodeUrl, make())];
        expect({ name, ...php }).toEqual({ name, ...nodeRes });
      }
    } finally {
      server.close();
      node.store.close();
    }
  });

  it('answers unknown API addresses with JSON 404 and never serves the private folder', async () => {
    const res = await fetch(`${s.url}/api/nope`);
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('not_found');
    for (const p of ['/private/config/catalogue.json', '/private/bootstrap.php', '/private/data/submissions.db', '/private']) {
      expect((await fetch(s.url + p)).status).toBe(403);
    }
    // Any other address shows the web form (single-page app).
    const page = await fetch(`${s.url}/some/deep/link`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<div id="root">');
  });

  describe('admin dashboard', () => {
    const b = () => new Browser(s);
    let admin: Browser;

    it('sends the first visitor to setup, then creates the account', async () => {
      admin = b();
      const first = await admin.get('/admin');
      expect(first.status).toBe(303);
      expect(first.headers.get('location')).toBe(`${PREFIX}/admin/setup`);
      const setup = await admin.get('/admin/setup');
      expect(setup.status).toBe(200);
      expect(setup.text).toContain('Create the admin account');
      const short = await admin.post('/admin/setup', { user: ADMIN.user, password: 'short', confirm: 'short' });
      expect(short.status).toBe(200);
      expect(short.text).toContain('at least 10 characters');
      const done = await admin.post('/admin/setup', { user: ADMIN.user, password: ADMIN.password, confirm: ADMIN.password });
      expect(done.status).toBe(303);
      expect(done.location).toBe(`${PREFIX}/admin/settings`);
      const stored = JSON.parse(fs.readFileSync(path.join(s.dataDir, 'admin.json'), 'utf8'));
      expect(stored.user).toBe(ADMIN.user);
      expect(JSON.stringify(stored)).not.toContain(ADMIN.password);
      // Setup is closed once the account exists.
      expect((await b().get('/admin/setup')).status).toBe(303);
    });

    it('requires signing in and throttles password guessing', async () => {
      const anon = b();
      const list = await anon.get('/admin');
      expect(list.status).toBe(303);
      expect(list.headers.get('location')).toBe(`${PREFIX}/admin/login`);
      expect((await anon.get(`/admin/submissions/${reference}/pdf`)).status).toBe(303);
      expect((await fetch(`${s.url}/admin/export/submissions.csv`, { redirect: 'manual' })).status).toBe(303);
      await anon.get('/admin/login');
      const wrong = await anon.post('/admin/login', { user: ADMIN.user, password: 'nope' });
      expect(wrong.status).toBe(401);
      expect(wrong.text).toContain('not correct');
      const guesser = b();
      await guesser.get('/admin/login');
      for (let i = 0; i < 8; i++) await guesser.post('/admin/login', { user: ADMIN.user, password: `guess-${i}` });
      const blocked = await guesser.post('/admin/login', { user: ADMIN.user, password: ADMIN.password });
      expect(blocked.text).toContain('Too many unsuccessful sign-in attempts');
    });

    it('signs in and shows submissions, details, files, PDF and CSV exports', async () => {
      // Clear the sign-in throttle left by the previous test (every request here comes from 127.0.0.1).
      const db = new DatabaseSync(path.join(s.dataDir, 'submissions.db'));
      db.exec("DELETE FROM request_hits WHERE bucket = 'login-fail'");
      db.close();
      admin = b();
      await admin.get('/admin/login');
      const ok = await admin.post('/admin/login', { user: ADMIN.user, password: ADMIN.password });
      expect(ok.status).toBe(303);
      expect(ok.location).toBe(`${PREFIX}/admin`);
      const list = await admin.get('/admin');
      expect(list.status).toBe(200);
      expect(list.headers.get('cache-control')).toBe('no-store');
      expect(list.text).toContain(reference);
      expect(list.text).toContain('1 submission(s) in total.');
      const search = await admin.get('/admin?q=priya%25');
      expect(search.text).toContain('No submissions match your search.');
      expect((await admin.get('/admin?q=Mumbai')).text).toContain(reference);
      const detail = await admin.get(`/admin/submissions/${reference}`);
      expect(detail.text).toContain('Priya Sharma');
      expect(detail.text).toContain('Cutout Dimensions &amp; Positions');
      expect(detail.text).toContain('<svg');
      const fileRows = s.db().prepare('SELECT id FROM submission_files ORDER BY id').all() as Row[];
      const file = await fetch(`${s.url}/admin/submissions/${reference}/files/${fileRows[1].id}`, { headers: { Cookie: admin.cookie } });
      expect(file.status).toBe(200);
      expect(file.headers.get('content-security-policy')).toContain('sandbox');
      expect(Buffer.from(await file.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
      const pdf = await fetch(`${s.url}/admin/submissions/${reference}/pdf`, { headers: { Cookie: admin.cookie } });
      expect(pdf.headers.get('content-type')).toBe('application/pdf');
      const json = await (await fetch(`${s.url}/admin/submissions/${reference}/json`, { headers: { Cookie: admin.cookie } })).json();
      expect(json.submission.reference).toBe(reference);
      expect(json.rawForm.contact.fullName).toBe('Priya Sharma');
      const csvBytes = Buffer.from(await (await fetch(`${s.url}/admin/export/cutouts.csv`, { headers: { Cookie: admin.cookie } })).arrayBuffer());
      expect([...csvBytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM, so Excel reads UTF-8
      const csv = csvBytes.toString('utf8');
      expect(csv).toContain(`${reference},Priya Sharma,1,1,Main Kitchen Counter,Sink`);
      const subs = await (await fetch(`${s.url}/admin/export/submissions.csv`, { headers: { Cookie: admin.cookie } })).text();
      expect(subs.split('\r\n')[0]).toMatch(/^reference,submitted_at,status,client_name/);
      expect(subs).toContain(`${reference},`);
      expect(subs).toContain(",'+919876543210,"); // a leading + is neutralised so spreadsheets don't run it as a formula
      // The same database read by the Node edition gives byte-identical exports.
      const node = createApp(loadConfig({ APP_ROOT: ROOT, DATA_DIR: s.dataDir, ADMIN_USER: 'n', ADMIN_PASSWORD: 'node-password-123', TIMEZONE: 'Asia/Kolkata' }), { log: () => {} });
      const server = await new Promise<http.Server>((r) => { const x = node.app.listen(0, '127.0.0.1', () => r(x)); });
      try {
        const auth = { Authorization: `Basic ${Buffer.from('n:node-password-123').toString('base64')}` };
        const nodeUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        for (const name of ['submissions', 'pieces', 'cutouts']) {
          const fromNode = Buffer.from(await (await fetch(`${nodeUrl}/admin/export/${name}.csv`, { headers: auth })).arrayBuffer());
          const fromPhp = Buffer.from(await (await fetch(`${s.url}/admin/export/${name}.csv`, { headers: { Cookie: admin.cookie } })).arrayBuffer());
          expect(fromPhp.toString('utf8')).toBe(fromNode.toString('utf8'));
        }
      } finally {
        server.close();
        node.store.close();
      }
      const pieces = await (await fetch(`${s.url}/admin/export/pieces.csv`, { headers: { Cookie: admin.cookie } })).text();
      expect(pieces).toContain(`${reference},Priya Sharma,1,Main Kitchen Counter,rectangular,mm,3000 mm,3000,600 mm,600,1,1.8,`);
    });

    it('refuses cross-site and token-less posts, accepts its own forms', async () => {
      const evil = await admin.post(`/admin/submissions/${reference}/status`, { status: 'closed' }, { Origin: 'https://evil.example' });
      expect(evil.status).toBe(403);
      const noToken = await fetch(`${s.url}/admin/submissions/${reference}/status`, {
        method: 'POST', redirect: 'manual',
        headers: { Cookie: admin.cookie, Origin: s.origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'status=closed',
      });
      expect(noToken.status).toBe(403);
      expect(rowByRef(s, reference)!.status).toBe('new');
      const same = await admin.post(`/admin/submissions/${reference}/status`, { status: 'reviewed' });
      expect(same.status).toBe(303);
      expect(rowByRef(s, reference)!.status).toBe('reviewed');
      const bad = await admin.post(`/admin/submissions/${reference}/status`, { status: 'deleted' });
      expect(bad.status).toBe(400);
    });

    it('resends notifications on request', async () => {
      const before = mails.length;
      const res = await admin.post(`/admin/submissions/${reference}/resend`, {});
      expect(res.status).toBe(303);
      await waitFor(() => (mails.length > before ? true : undefined));
      expect((await admin.get(`/admin/submissions/${reference}`)).text).toContain('Notifications sent again.');
    });

    it('saves settings without ever showing the saved passwords, and sends a test email', async () => {
      const page = await admin.get('/admin/settings');
      expect(page.status).toBe(200);
      expect(page.text).not.toContain('smtp-pass-123');
      expect(page.text).not.toContain('shh-secret');
      const invalid = await admin.post('/admin/settings', {
        team_email: 'not-an-email', mail_from: 'x', smtp_host: '127.0.0.1', smtp_port: '0', smtp_secure: 'auto', smtp_user: '', time_zone: 'Mars/Base', public_url: '', webhook_url: 'ftp://x',
      });
      expect(invalid.status).toBe(400);
      expect(invalid.text).toContain('is not a valid team email address');
      expect(invalid.text).toContain('Choose a time zone from the list.');
      const smtpPort = (smtp.server.address() as AddressInfo).port;
      const saved = await admin.post('/admin/settings', {
        team_email: 'owner@test.invalid', mail_from: 'Orders <orders@test.invalid>', smtp_host: '127.0.0.1', smtp_port: String(smtpPort),
        smtp_secure: 'none', smtp_user: 'orders@test.invalid', smtp_pass: '', time_zone: 'Europe/London',
        public_url: 'https://forms.test.invalid/countertop', webhook_url: '', webhook_secret: '',
      });
      expect(saved.status).toBe(303);
      const file = JSON.parse(fs.readFileSync(path.join(s.dataDir, 'settings.json'), 'utf8'));
      expect(file.smtp_pass).toBe('smtp-pass-123'); // an empty box keeps the saved password
      expect(file.team_email).toBe('owner@test.invalid');
      expect(file.smtp_port).toBe(smtpPort);
      const before = mails.length;
      const test = await admin.post('/admin/settings/test-email', {});
      expect(test.status).toBe(303);
      const mail = await waitFor(() => mails.slice(before).find((m) => m.subject === 'Artizia Countertop Studio — test email'));
      expect((Array.isArray(mail.to) ? mail.to[0] : mail.to!).value[0].address).toBe('owner@test.invalid');
      expect((await admin.get('/admin/settings')).text).toContain('Test email sent to owner@test.invalid');
      // Dates now follow the new time zone.
      expect((await admin.get('/admin')).text).toMatch(/GMT|UTC|BST/);
    });

    it('changes the password and signs out other sessions', async () => {
      const other = b();
      await other.get('/admin/login');
      expect((await other.post('/admin/login', { user: ADMIN.user, password: ADMIN.password })).status).toBe(303);
      await admin.get('/admin/password');
      const wrong = await admin.post('/admin/password', { current: 'nope', password: 'another-password-2', confirm: 'another-password-2' });
      expect(wrong.text).toContain('current password is not correct');
      const ok = await admin.post('/admin/password', { current: ADMIN.password, password: 'another-password-2', confirm: 'another-password-2' });
      expect(ok.status).toBe(303);
      expect((await admin.get('/admin')).status).toBe(200);
      expect((await other.get('/admin')).status).toBe(303);
      await admin.get('/admin');
      const out = await admin.post('/admin/logout', {});
      expect(out.status).toBe(303);
      expect((await admin.get('/admin')).status).toBe(303);
    });
  });
});

describe.skipIf(!hasPhp)('PHP edition: delivery failures and limits', () => {
  it('keeps the submission and records the failure when SMTP is unreachable', async () => {
    const s = await startPhp({ smtp_host: '127.0.0.1', smtp_port: 1, mail_from: 'a@test.invalid', team_email: 'b@test.invalid' });
    try {
      const { status, json } = await post(s.url, body(validForm()));
      expect(status).toBe(201);
      const row = await waitFor(() => { const r = rowByRef(s, json.reference); return r && r.email_status !== 'pending' ? r : undefined; }, 20000);
      expect(row.email_status).toBe('failed');
      expect(row.email_error).toContain('Could not connect');
      expect(row.webhook_status).toBe('not_configured');
    } finally {
      await s.close();
    }
  });

  it('marks email as not configured when settings are missing', async () => {
    const s = await startPhp({});
    try {
      const { json } = await post(s.url, body(validForm()));
      const row = await waitFor(() => { const r = rowByRef(s, json.reference); return r && r.email_status !== 'pending' ? r : undefined; });
      expect(row.email_status).toBe('not_configured');
      expect(row.email_error).toBe('Missing: SMTP server, sender address, team email');
    } finally {
      await s.close();
    }
  });

  it('records a webhook that reports an error in its JSON answer', async () => {
    const hook = http.createServer((_req, res) => res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok": false, "error": "sheet missing"}'));
    await new Promise<void>((r) => hook.listen(0, '127.0.0.1', () => r()));
    const s = await startPhp({ webhook_url: `http://127.0.0.1:${(hook.address() as AddressInfo).port}/` });
    try {
      const { json } = await post(s.url, body(validForm()));
      const row = await waitFor(() => { const r = rowByRef(s, json.reference); return r && r.webhook_status !== 'pending' ? r : undefined; });
      expect(row.webhook_status).toBe('failed');
      expect(row.webhook_error).toContain('sheet missing');
    } finally {
      await s.close();
      hook.close();
    }
  });

  for (const mode of ['ssl', 'starttls'] as const) {
    it(`sends email over an encrypted connection (${mode}) with a login, as with smtp.hostinger.com`, async () => {
      const got: ParsedMail[] = [];
      const logins: string[] = [];
      let secured = false;
      const server = new SMTPServer({
        secure: mode === 'ssl', // smtp-server brings its own self-signed certificate
        logger: false,
        onAuth(auth, session, cb) {
          logins.push(`${auth.method}:${auth.username}:${auth.password}`);
          secured = Boolean(session.secure);
          cb(null, { user: auth.username });
        },
        onData(stream, _session, cb) { simpleParser(stream).then((m) => { got.push(m); cb(); }).catch(cb); },
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
      const s = await startPhp({
        smtp_host: '127.0.0.1', smtp_port: (server.server.address() as AddressInfo).port, smtp_secure: mode,
        smtp_user: 'orders@test.invalid', smtp_pass: 'pä55 wörd', smtp_allow_invalid_cert: true,
        mail_from: 'orders@test.invalid', team_email: 'team@test.invalid',
      });
      try {
        const form = validForm();
        form.contact.fullName = 'Zoë Ångström-Nørgaard';
        const { json } = await post(s.url, body(form));
        const mail = await waitFor(() => got.find((m) => m.subject?.includes(json.reference)));
        expect(mail.subject).toBe(`New countertop specification ${json.reference} — Zoë Ångström-Nørgaard (Mumbai)`);
        expect(mail.replyTo?.value[0].name).toBe('Zoë Ångström-Nørgaard');
        expect(logins).toEqual(['PLAIN:orders@test.invalid:pä55 wörd']);
        expect(secured).toBe(true);
        await waitFor(() => rowByRef(s, json.reference)?.email_status === 'sent' || undefined);
      } finally {
        await s.close();
        await new Promise<void>((r) => server.close(() => r()));
      }
    });
  }

  it('refuses an invalid mail server certificate unless told otherwise', async () => {
    const server = new SMTPServer({ secure: true, logger: false, authOptional: true });
    server.on('error', () => {}); // the refused handshake is the point of this test
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const s = await startPhp({
      smtp_host: '127.0.0.1', smtp_port: (server.server.address() as AddressInfo).port, smtp_secure: 'ssl',
      mail_from: 'orders@test.invalid', team_email: 'team@test.invalid',
    });
    try {
      const { json } = await post(s.url, body(validForm()));
      const row = await waitFor(() => { const r = rowByRef(s, json.reference); return r && r.email_status !== 'pending' ? r : undefined; }, 20000);
      expect(row.email_status).toBe('failed');
      expect(row.email_error).toContain('Could not connect');
    } finally {
      await s.close();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  it('enforces file size limits and rate limits', async () => {
    const s = await startPhp({ max_file_mb: 1, rate_limit_max: 3 });
    try {
      const form = validForm();
      const big = Buffer.concat([TINY_PDF, Buffer.alloc(1024 * 1024 + 10)]);
      form.fabrication.drawingFiles = [{ id: 'f_big', name: 'big.pdf', size: 900000, type: 'application/pdf' }];
      const tooBig = await post(s.url, body(form, { f_big: { name: 'big.pdf', buf: big, type: 'application/pdf' } }));
      expect(tooBig.status).toBe(413);
      expect(tooBig.json.message).toBe('Each file must be 1 MB or smaller.');
      await post(s.url, body(validForm()));
      await post(s.url, body(validForm()));
      const limited = await post(s.url, body(validForm()));
      expect(limited.status).toBe(429);
      expect(limited.json.error).toBe('rate_limited');
      const cfg = await (await fetch(`${s.url}/api/config`)).json();
      expect(cfg.uploads.maxFileMb).toBe(1);
    } finally {
      await s.close();
    }
  });
});
