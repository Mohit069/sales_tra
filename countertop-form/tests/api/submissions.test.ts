/**
 * End-to-end API tests against a real HTTP server, a real SQLite database,
 * a local SMTP server (catches emails) and a local webhook receiver.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { simpleParser, type ParsedMail } from 'mailparser';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FormData } from '../../shared/types';
import { createApp, type AppContext } from '../../server/app';
import { loadConfig, type AppConfig } from '../../server/config';
import { TINY_PDF, TINY_PNG, validForm } from '../helpers';

const ROOT = path.resolve(__dirname, '../..');
const ADMIN = { user: 'artizia-admin', password: 'test-password-12345' };

interface Running { ctx: AppContext; url: string; config: AppConfig; close: () => Promise<void> }

async function start(env: Record<string, string>): Promise<Running> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'artizia-test-'));
  // A dot-folder with a space in the path: regression guard for file downloads (Express refuses dot paths by default).
  const dataDir = path.join(tmp, '.app data');
  const config = loadConfig({ APP_ROOT: ROOT, DATA_DIR: dataDir, MIN_FILL_SECONDS: '2', RATE_LIMIT_MAX: '100', ...env });
  const ctx = createApp(config, { log: () => {} });
  const server = await new Promise<http.Server>((resolve) => {
    const s = ctx.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    ctx, url, config,
    close: () => new Promise((resolve) => server.close(() => { ctx.store.close(); fs.rmSync(tmp, { recursive: true, force: true }); resolve(); })),
  };
}

function body(form: FormData, files: Record<string, { name: string; buf: Buffer; type: string }> = {}, meta = { website: '', elapsedMs: 60000 }) {
  const fd = new globalThis.FormData();
  fd.append('payload', JSON.stringify({ form, meta }));
  for (const [id, f] of Object.entries(files)) fd.append(`file:${id}`, new Blob([new Uint8Array(f.buf)], { type: f.type }), f.name);
  return fd;
}

async function post(url: string, fd: globalThis.FormData) {
  const res = await fetch(`${url}/api/submissions`, { method: 'POST', body: fd });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

async function waitFor<T>(fn: () => T | undefined, ms = 8000): Promise<T> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Timed out waiting for condition');
}

function formWithFiles(): { form: FormData; files: Record<string, { name: string; buf: Buffer; type: string }> } {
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

// ---------------------------------------------------------------------------

describe('submission workflow with email + webhook', () => {
  const mails: ParsedMail[] = [];
  const hooks: { headers: http.IncomingHttpHeaders; raw: string }[] = [];
  let smtp: SMTPServer;
  let hookServer: http.Server;
  let app: Running;

  beforeAll(async () => {
    smtp = new SMTPServer({
      authOptional: true,
      disabledCommands: ['STARTTLS'],
      logger: false,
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
        hooks.push({ headers: req.headers, raw });
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
      });
    });
    await new Promise<void>((r) => hookServer.listen(0, '127.0.0.1', () => r()));
    const hookPort = (hookServer.address() as AddressInfo).port;

    app = await start({
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtpPort),
      SMTP_SECURE: 'false',
      MAIL_FROM: 'Artizia Forms <forms@test.invalid>',
      TEAM_EMAIL: 'team@test.invalid, sales@test.invalid',
      WEBHOOK_URL: `http://127.0.0.1:${hookPort}/hook?token=abc`,
      WEBHOOK_SECRET: 'shh-secret',
      ADMIN_USER: ADMIN.user,
      ADMIN_PASSWORD: ADMIN.password,
      PUBLIC_BASE_URL: 'https://forms.test.invalid',
      TIMEZONE: 'Asia/Kolkata',
    });
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((r) => smtp.close(() => r()));
    await new Promise<void>((r) => hookServer.close(() => r()));
  });

  it('serves public config without secrets', async () => {
    const res = await fetch(`${app.url}/api/config`);
    const cfg = await res.json();
    expect(cfg.edgeProfiles).toHaveLength(17);
    expect(cfg.edgeProfiles.map((p: { id: string }) => p.id)).not.toContain('profile-18');
    expect(cfg.catalogue).toEqual({ finishes: [], thicknessesMm: [], products: [] });
    expect(JSON.stringify(cfg)).not.toMatch(/shh-secret|test-password|SMTP/i);
  });

  let reference = '';
  let downloadUrl = '';

  it('accepts a valid submission with files and stores every piece, cutout and file separately', async () => {
    const { form, files } = formWithFiles();
    const { status, json } = await post(app.url, body(form, files));
    expect(status).toBe(201);
    expect(json.reference).toMatch(/^ART-\d{6}-[0-9A-Z]{5}$/);
    reference = json.reference;
    downloadUrl = json.downloadUrl;

    const row = app.ctx.store.getByReference(reference)!;
    expect(row.client_name).toBe('Priya Sharma');
    expect(row.piece_count).toBe(2);
    expect(row.cutout_count).toBe(2);
    const pieces = app.ctx.store.pieces(row.id);
    expect(pieces.map((p) => [p.name, p.length_mm, p.width_mm])).toEqual([['Main Kitchen Counter', 3000, 600], ['Kitchen Island', 1800, 900]]);
    const cutouts = app.ctx.store.cutouts(row.id);
    expect(cutouts.map((c) => [c.type, c.reference_point, c.x_mm, c.y_mm, c.length_mm, c.width_mm])).toEqual([
      ['sink', 'centre', 900, 300, 800, 450],
      ['hob', 'front-left', 2100, 55, 560, 490],
    ]);
    const stored = app.ctx.store.files(row.id);
    expect(stored.map((f) => [f.category, f.original_name, f.mime])).toEqual([
      ['surface-reference', 'inspiration.png', 'image/png'],
      ['technical-drawing', 'Kitchen plan.pdf', 'application/pdf'],
    ]);
    for (const f of stored) {
      expect(fs.readFileSync(path.join(app.config.dataDir, 'uploads', reference, f.stored_name)).length).toBe(f.size);
    }
    expect(fs.readFileSync(row.pdf_path!).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('lets the client download their PDF only with the right token', async () => {
    const ok = await fetch(`${app.url}${downloadUrl}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('application/pdf');
    expect(ok.headers.get('content-disposition')).toContain(`Artizia-Specification-${reference}.pdf`);
    const bad = await fetch(`${app.url}/api/submissions/${reference}/pdf?token=wrong`);
    expect(bad.status).toBe(404);
  });

  it('emails the team with the PDF and uploads attached', async () => {
    const mail = await waitFor(() => mails.find((m) => m.subject?.includes(reference)));
    expect(mail.subject).toBe(`New countertop specification ${reference} — Priya Sharma (Mumbai)`);
    const to = Array.isArray(mail.to) ? mail.to.flatMap((a) => a.value) : mail.to!.value;
    expect(to.map((a) => a.address)).toEqual(['team@test.invalid', 'sales@test.invalid']);
    expect(mail.replyTo?.value[0].address).toBe('priya@example.com');
    expect(mail.attachments.map((a) => a.filename).sort()).toEqual([`Artizia-Specification-${reference}.pdf`, 'Kitchen plan.pdf', 'inspiration.png'].sort());
    expect(mail.html).toContain('Main Kitchen Counter');
    expect(mail.html).toContain('https://forms.test.invalid/admin/submissions/');
    expect(mail.text).toContain('X — from left edge: 900 mm');
    const row = await waitFor(() => { const r = app.ctx.store.getByReference(reference)!; return r.email_status === 'sent' ? r : undefined; });
    expect(row.email_error).toBeNull();
  });

  it('posts a signed JSON webhook (e.g. for Google Sheets)', async () => {
    const hook = await waitFor(() => hooks.find((h) => h.raw.includes(reference)));
    const expected = `sha256=${crypto.createHmac('sha256', 'shh-secret').update(hook.raw).digest('hex')}`;
    expect(hook.headers['x-artizia-signature']).toBe(expected);
    const payload = JSON.parse(hook.raw);
    expect(payload.event).toBe('submission.created');
    expect(payload.submission.reference).toBe(reference);
    expect(payload.submission.cutouts.items).toHaveLength(2);
    await waitFor(() => app.ctx.store.getByReference(reference)!.webhook_status === 'sent' || undefined);
  });

  it('rejects missing required fields with field-level issues', async () => {
    const form = validForm();
    form.contact.email = '';
    form.dimensions.pieces[0].length = { main: '', inches: '' };
    form.edge.profileId = '';
    const { status, json } = await post(app.url, body(form));
    expect(status).toBe(400);
    expect(json.error).toBe('validation');
    expect(json.issues.map((i: { path: string }) => i.path)).toEqual(['contact.email', 'dimensions.pieces.0.length', 'edge.profileId']);
  });

  it('rejects malformed payloads', async () => {
    const fd = new globalThis.FormData();
    fd.append('payload', '{"form":{"contact":42}}');
    expect((await post(app.url, fd)).status).toBe(400);
    const fd2 = new globalThis.FormData();
    fd2.append('payload', 'not json');
    expect((await post(app.url, fd2)).json.error).toBe('bad_request');
  });

  it('blocks spam: honeypot and impossibly fast submissions', async () => {
    const trap = await post(app.url, body(validForm(), {}, { website: 'http://spam.example', elapsedMs: 60000 }));
    expect(trap.status).toBe(400);
    expect(trap.json.error).toBe('spam');
    const fast = await post(app.url, body(validForm(), {}, { website: '', elapsedMs: 500 }));
    expect(fast.json.error).toBe('spam');
  });

  it('validates uploaded files by content, not by name', async () => {
    const form = validForm();
    form.fabrication.drawingFiles = [{ id: 'f_bad', name: 'plan.pdf', size: 20, type: 'application/pdf' }];
    const fake = await post(app.url, body(form, { f_bad: { name: 'plan.pdf', buf: Buffer.from('<html>evil</html>'), type: 'application/pdf' } }));
    expect(fake.status).toBe(415);
    const missing = await post(app.url, body(form));
    expect(missing.status).toBe(400);
    expect(missing.json.message).toContain('did not arrive');
    const extra = await post(app.url, body(validForm(), { f_x: { name: 'x.png', buf: TINY_PNG, type: 'image/png' } }));
    expect(extra.status).toBe(400);
    expect(extra.json.message).toContain('not referenced');
  });

  it('protects the admin dashboard and shows submissions to the team', async () => {
    expect((await fetch(`${app.url}/admin`)).status).toBe(401);
    const wrong = await fetch(`${app.url}/admin`, { headers: { Authorization: `Basic ${Buffer.from(`${ADMIN.user}:nope`).toString('base64')}` } });
    expect(wrong.status).toBe(401);
    const auth = { Authorization: `Basic ${Buffer.from(`${ADMIN.user}:${ADMIN.password}`).toString('base64')}` };
    const list = await fetch(`${app.url}/admin`, { headers: auth });
    expect(list.status).toBe(200);
    expect(await list.text()).toContain(reference);
    const detail = await (await fetch(`${app.url}/admin/submissions/${reference}`, { headers: auth })).text();
    expect(detail).toContain('Priya Sharma');
    expect(detail).toContain('Cutout Dimensions &amp; Positions');
    const fileId = app.ctx.store.files(app.ctx.store.getByReference(reference)!.id)[1].id;
    const file = await fetch(`${app.url}/admin/submissions/${reference}/files/${fileId}`, { headers: auth });
    expect(file.status).toBe(200);
    expect(Buffer.from(await file.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    const adminPdf = await fetch(`${app.url}/admin/submissions/${reference}/pdf`, { headers: auth });
    expect(adminPdf.headers.get('content-type')).toBe('application/pdf');
    const csv = await (await fetch(`${app.url}/admin/export/cutouts.csv`, { headers: auth })).text();
    expect(csv).toContain(`${reference},Priya Sharma,1,1,Main Kitchen Counter,Sink`);
    // Cross-site POSTs are refused even with valid credentials.
    const csrf = await fetch(`${app.url}/admin/submissions/${reference}/status`, {
      method: 'POST', headers: { ...auth, Origin: 'https://evil.example', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'status=closed',
    });
    expect(csrf.status).toBe(403);
    const same = await fetch(`${app.url}/admin/submissions/${reference}/status`, {
      method: 'POST', redirect: 'manual', headers: { ...auth, Origin: app.url, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'status=reviewed',
    });
    expect(same.status).toBe(303);
    expect(app.ctx.store.getByReference(reference)!.status).toBe('reviewed');
  });
});

describe('delivery failures and limits', () => {
  it('keeps the submission and records the failure when SMTP is unreachable', async () => {
    const app = await start({ SMTP_HOST: '127.0.0.1', SMTP_PORT: '1', MAIL_FROM: 'a@test.invalid', TEAM_EMAIL: 'b@test.invalid' });
    try {
      const { status, json } = await post(app.url, body(validForm()));
      expect(status).toBe(201);
      const row = await waitFor(() => { const r = app.ctx.store.getByReference(json.reference)!; return r.email_status !== 'pending' ? r : undefined; }, 15000);
      expect(row.email_status).toBe('failed');
      expect(row.email_error).toBeTruthy();
      expect(row.webhook_status).toBe('not_configured');
    } finally {
      await app.close();
    }
  });

  it('marks email as not configured when SMTP settings are missing', async () => {
    const app = await start({});
    try {
      const { json } = await post(app.url, body(validForm()));
      const row = await waitFor(() => { const r = app.ctx.store.getByReference(json.reference)!; return r.email_status !== 'pending' ? r : undefined; });
      expect(row.email_status).toBe('not_configured');
      expect(row.email_error).toContain('SMTP_HOST');
      expect((await fetch(`${app.url}/admin`)).status).toBe(404); // admin disabled without credentials
    } finally {
      await app.close();
    }
  });

  it('enforces file size limits and rate limits', async () => {
    const app = await start({ MAX_FILE_MB: '1', RATE_LIMIT_MAX: '3' });
    try {
      const form = validForm();
      const big = Buffer.concat([TINY_PDF, Buffer.alloc(1024 * 1024 + 10)]);
      form.fabrication.drawingFiles = [{ id: 'f_big', name: 'big.pdf', size: 900000, type: 'application/pdf' }];
      const tooBig = await post(app.url, body(form, { f_big: { name: 'big.pdf', buf: big, type: 'application/pdf' } }));
      expect(tooBig.status).toBe(413);
      await post(app.url, body(validForm()));
      await post(app.url, body(validForm()));
      const limited = await post(app.url, body(validForm()));
      expect(limited.status).toBe(429);
      expect(limited.json.error).toBe('rate_limited');
    } finally {
      await app.close();
    }
  });
});
