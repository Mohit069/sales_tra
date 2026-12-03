/**
 * Minimal, server-rendered admin dashboard for the Artizia team.
 * Protected by HTTP Basic Auth (ADMIN_USER / ADMIN_PASSWORD). Disabled when not configured.
 */
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { specSections, type SubmissionRecord } from '../../shared/spec';
import { formatDateTime } from '../../shared/spec';
import { formatBytes } from '../../shared/files';
import type { AppConfig } from '../config';
import type { DeliveryStatus, SubmissionRow, SubmissionStore } from '../db';
import type { Notifier } from '../services/notify';
import { REFERENCE_RE, safeEqual } from '../services/reference';
import { edgeProfileSvg, esc, renderSections } from '../services/specHtml';

const STATUSES = ['new', 'reviewed', 'contacted', 'quoted', 'closed'] as const;

export function adminRouter(config: AppConfig, store: SubmissionStore, notifier: Notifier): express.Router {
  const router = express.Router();

  router.use((req, res, next) => {
    if (!config.admin) {
      res.status(404).type('text/plain').send('The admin dashboard is not enabled. Set ADMIN_USER and ADMIN_PASSWORD to enable it.');
      return;
    }
    const header = req.get('authorization') ?? '';
    const [scheme, encoded] = header.split(' ');
    if (scheme === 'Basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const i = decoded.indexOf(':');
      const user = decoded.slice(0, i);
      const pass = decoded.slice(i + 1);
      const okUser = safeEqual(user, config.admin.user);
      const okPass = safeEqual(pass, config.admin.password);
      if (i > 0 && okUser && okPass) {
        res.set('Cache-Control', 'no-store');
        res.set('X-Robots-Tag', 'noindex, nofollow');
        return next();
      }
    }
    res.set('WWW-Authenticate', 'Basic realm="Artizia Admin", charset="UTF-8"');
    res.status(401).type('text/plain').send('Authentication required.');
  });

  /** Blocks cross-site form posts (browsers send Basic credentials automatically). */
  const sameOrigin = (req: Request, res: Response, next: NextFunction) => {
    const origin = req.get('origin') ?? req.get('referer') ?? '';
    try {
      if (origin && new URL(origin).host === req.get('host')) return next();
    } catch { /* fall through */ }
    res.status(403).type('text/plain').send('Request blocked: it did not come from this site.');
  };

  const findRow = (req: Request): SubmissionRow | undefined => {
    const ref = String(req.params.reference);
    return REFERENCE_RE.test(ref) ? store.getByReference(ref) : undefined;
  };

  router.get('/', (req, res) => {
    const search = String(req.query.q ?? '').trim().slice(0, 100);
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 50;
    const rows = store.list({ search: search || undefined, limit: perPage + 1, offset: (page - 1) * perPage });
    const hasNext = rows.length > perPage;
    const body = `
      <div class="toolbar">
        <form method="get" action="/admin" class="search">
          <input type="search" name="q" value="${esc(search)}" placeholder="Search reference, name, company, email, city, product" aria-label="Search submissions">
          <button type="submit">Search</button>
        </form>
        <div class="exports">
          <a href="/admin/export/submissions.csv">Submissions CSV</a>
          <a href="/admin/export/pieces.csv">Pieces CSV</a>
          <a href="/admin/export/cutouts.csv">Cutouts CSV</a>
        </div>
      </div>
      <p class="muted">${store.count()} submission(s) in total.</p>
      <div class="table-wrap"><table class="list">
        <thead><tr><th>Reference</th><th>Submitted</th><th>Client</th><th>Location</th><th>Product</th><th>Pieces</th><th>Status</th><th>Email</th><th>Webhook</th></tr></thead>
        <tbody>
          ${rows.slice(0, perPage).map((r) => `
            <tr>
              <td><a href="/admin/submissions/${esc(r.reference)}"><strong>${esc(r.reference)}</strong></a></td>
              <td>${esc(formatDateTime(r.created_at, config.timeZone))}</td>
              <td>${esc(r.client_name)}${r.company ? `<div class="muted">${esc(r.company)}</div>` : ''}</td>
              <td>${esc([r.city, r.country].filter(Boolean).join(', '))}</td>
              <td>${esc(r.product_name ?? '')}</td>
              <td>${r.piece_count} piece${r.piece_count === 1 ? '' : 's'}<div class="muted">${r.cutout_count ? `${r.cutout_count} cutout${r.cutout_count === 1 ? '' : 's'}` : 'no cutouts'}</div></td>
              <td><span class="pill status-${esc(r.status)}">${esc(r.status)}</span></td>
              <td>${deliveryPill(r.email_status)}</td>
              <td>${deliveryPill(r.webhook_status)}</td>
            </tr>`).join('') || '<tr><td colspan="9" class="muted">No submissions yet.</td></tr>'}
        </tbody>
      </table></div>
      <nav class="pager">
        ${page > 1 ? `<a href="/admin?page=${page - 1}${search ? `&q=${encodeURIComponent(search)}` : ''}">← Newer</a>` : '<span></span>'}
        ${hasNext ? `<a href="/admin?page=${page + 1}${search ? `&q=${encodeURIComponent(search)}` : ''}">Older →</a>` : ''}
      </nav>`;
    res.type('html').send(layout('Submissions', body));
  });

  router.get('/submissions/:reference', (req, res) => {
    const row = findRow(req);
    if (!row) return res.status(404).type('html').send(layout('Not found', '<p>Submission not found.</p>'));
    const record = JSON.parse(row.record_json) as SubmissionRecord;
    const files = store.files(row.id);
    const sections = specSections(record, { timeZone: config.timeZone });
    const body = `
      <p><a href="/admin">← All submissions</a></p>
      <div class="detail-head">
        <div>
          <div class="eyebrow">Reference</div>
          <h1>${esc(row.reference)}</h1>
          <div class="muted">Submitted ${esc(formatDateTime(row.created_at, config.timeZone))}</div>
        </div>
        <div class="actions">
          ${row.pdf_path ? `<a class="btn" href="/admin/submissions/${esc(row.reference)}/pdf">Download PDF</a>` : '<span class="muted">PDF not available</span>'}
          <a class="btn ghost" href="/admin/submissions/${esc(row.reference)}/json">Download JSON</a>
        </div>
      </div>
      <div class="cards">
        <div class="card">
          <div class="eyebrow">Status</div>
          <form method="post" action="/admin/submissions/${esc(row.reference)}/status" class="inline">
            <select name="status" aria-label="Status">${STATUSES.map((s) => `<option value="${s}"${s === row.status ? ' selected' : ''}>${s}</option>`).join('')}</select>
            <button type="submit">Update</button>
          </form>
        </div>
        <div class="card">
          <div class="eyebrow">Delivery</div>
          <div>Email: ${deliveryPill(row.email_status)} ${row.email_error ? `<div class="err">${esc(row.email_error)}</div>` : ''}</div>
          <div style="margin-top:6px">Webhook: ${deliveryPill(row.webhook_status)} ${row.webhook_error ? `<div class="err">${esc(row.webhook_error)}</div>` : ''}</div>
          <form method="post" action="/admin/submissions/${esc(row.reference)}/resend" style="margin-top:10px"><button type="submit">Resend notifications</button></form>
        </div>
        ${record.edgeProfile.path ? `<div class="card center"><div class="eyebrow">Edge profile</div>${edgeProfileSvg(record, 150)}<div>${esc(record.edgeProfile.name)}</div></div>` : ''}
      </div>
      <div class="spec">${renderSections(sections.filter((s) => s.id !== 'files'))}</div>
      <h2 class="section">Uploaded files</h2>
      ${files.length ? `<ul class="files">${files.map((f) => `
        <li><a href="/admin/submissions/${esc(row.reference)}/files/${f.id}">${esc(f.original_name)}</a>
          <span class="muted">${esc(f.category)}${f.related_to ? ` · ${esc(f.related_to)}` : ''} · ${formatBytes(f.size)} · ${esc(f.mime)}</span></li>`).join('')}</ul>` : '<p class="muted">No files uploaded.</p>'}`;
    res.type('html').send(layout(row.reference, body));
  });

  router.get('/submissions/:reference/pdf', (req, res) => {
    const row = findRow(req);
    if (!row?.pdf_path || !fs.existsSync(row.pdf_path)) return res.status(404).send('PDF not found.');
    res.download(row.pdf_path, `Artizia-Specification-${row.reference}.pdf`, { dotfiles: 'allow' });
  });

  router.get('/submissions/:reference/json', (req, res) => {
    const row = findRow(req);
    if (!row) return res.status(404).send('Not found.');
    res.set('Content-Disposition', `attachment; filename="${row.reference}.json"`);
    res.type('application/json').send(JSON.stringify({ submission: JSON.parse(row.record_json), rawForm: JSON.parse(row.form_json) }, null, 2));
  });

  router.get('/submissions/:reference/files/:fileId', (req, res) => {
    const row = findRow(req);
    if (!row) return res.status(404).send('Not found.');
    const file = store.files(row.id).find((f) => String(f.id) === req.params.fileId);
    if (!file) return res.status(404).send('File not found.');
    const full = path.join(config.dataDir, 'uploads', row.reference, file.stored_name);
    if (!fs.existsSync(full)) return res.status(404).send('File missing on disk.');
    res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.set('X-Content-Type-Options', 'nosniff');
    res.type(file.mime);
    res.download(full, file.original_name, { dotfiles: 'allow' });
  });

  router.post('/submissions/:reference/status', sameOrigin, express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
    const row = findRow(req);
    const status = String(req.body?.status ?? '');
    if (!row || !STATUSES.includes(status as (typeof STATUSES)[number])) return res.status(400).send('Invalid request.');
    store.setStatus(row.id, status);
    res.redirect(303, `/admin/submissions/${row.reference}`);
  });

  router.post('/submissions/:reference/resend', sameOrigin, async (req, res) => {
    const row = findRow(req);
    if (!row) return res.status(404).send('Not found.');
    await notifier.deliver(row.id);
    res.redirect(303, `/admin/submissions/${row.reference}`);
  });

  router.get('/export/submissions.csv', (_req, res) => {
    const rows = store.list({ limit: 500 }).reverse();
    const header = ['reference', 'submitted_at', 'status', 'client_name', 'company', 'role', 'email', 'mobile', 'whatsapp',
      'address', 'city', 'state', 'country', 'preferred_contact', 'project_name', 'project_type', 'applications', 'project_stage',
      'expected_install_date', 'piece_count', 'installation_type', 'product_name', 'product_code', 'finish', 'slab_selection',
      'quantity', 'unit', 'total_area_sqm', 'cutouts_required', 'cutout_count', 'thickness', 'edge_profile', 'backsplash',
      'waterfall_edge', 'file_count', 'email_status', 'webhook_status'];
    const lines = rows.map((r) => {
      const x = JSON.parse(r.record_json) as SubmissionRecord;
      return [r.reference, r.created_at, r.status, x.client.fullName, x.client.company, x.client.role, x.client.email,
        x.client.mobile.e164 ?? x.client.mobile.display, x.client.whatsapp?.e164 ?? '', x.client.address, x.client.city,
        x.client.state, x.client.country.name, x.client.preferredContact, x.project.projectName, x.project.projectType,
        x.project.applications.join('; '), x.project.stage, x.project.expectedInstallDate, x.project.pieceCount ?? '',
        x.project.installationType, x.product.name, x.product.code, x.product.finish, x.product.slabSelection, x.product.quantity,
        x.dimensions.unit, x.dimensions.totalAreaSqm ?? '', x.cutouts.required ? 'yes' : 'no', x.cutouts.items.length,
        x.thickness.display, x.edgeProfile.name, x.fabrication.backsplash, x.fabrication.waterfallEdge, x.files.length,
        r.email_status, r.webhook_status];
    });
    sendCsv(res, 'artizia-submissions.csv', header, lines);
  });

  router.get('/export/pieces.csv', (_req, res) => {
    const rows = store.db.prepare(`
      SELECT s.reference, s.client_name, p.position, p.name, p.shape, p.unit, p.length_entered, p.length_mm,
             p.width_entered, p.width_mm, p.quantity, p.area_sqm, p.notes
      FROM submission_pieces p JOIN submissions s ON s.id = p.submission_id ORDER BY s.id, p.position`).all() as Record<string, unknown>[];
    const header = ['reference', 'client_name', 'position', 'name', 'shape', 'unit', 'length_entered', 'length_mm', 'width_entered', 'width_mm', 'quantity', 'area_sqm', 'notes'];
    sendCsv(res, 'artizia-pieces.csv', header, rows.map((r) => header.map((h) => r[h] as string)));
  });

  router.get('/export/cutouts.csv', (_req, res) => {
    const rows = store.db.prepare(`
      SELECT s.reference, s.client_name, c.position, c.piece_position, c.piece_name, c.type_label, c.quantity, c.shape, c.unit,
             c.length_entered, c.length_mm, c.width_entered, c.width_mm, c.diameter_entered, c.diameter_mm, c.reference_point,
             c.x_entered, c.x_mm, c.y_entered, c.y_mm, c.notes, c.warnings
      FROM submission_cutouts c JOIN submissions s ON s.id = c.submission_id ORDER BY s.id, c.position`).all() as Record<string, unknown>[];
    const header = ['reference', 'client_name', 'position', 'piece_position', 'piece_name', 'type_label', 'quantity', 'shape', 'unit',
      'length_entered', 'length_mm', 'width_entered', 'width_mm', 'diameter_entered', 'diameter_mm', 'reference_point',
      'x_entered', 'x_mm', 'y_entered', 'y_mm', 'notes', 'warnings'];
    sendCsv(res, 'artizia-cutouts.csv', header, rows.map((r) => header.map((h) => r[h] as string)));
  });

  return router;
}

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // prevent spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function sendCsv(res: Response, filename: string, header: string[], rows: unknown[][]): void {
  const body = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  res.type('text/csv; charset=utf-8').send(`﻿${body}\r\n`);
}

function deliveryPill(status: DeliveryStatus): string {
  const label: Record<DeliveryStatus, string> = { pending: 'pending', sent: 'sent', failed: 'failed', not_configured: 'not configured' };
  return `<span class="pill d-${status}">${label[status] ?? status}</span>`;
}

function layout(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} · Artizia Admin</title>
<style>
  @font-face{font-family:'openSans';font-style:normal;font-display:swap;font-weight:300 800;src:url(/fonts/open-sans-latin-wght-normal.woff2) format('woff2-variations');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
  @font-face{font-family:'openSans';font-style:normal;font-display:swap;font-weight:300 800;src:url(/fonts/open-sans-latin-ext-wght-normal.woff2) format('woff2-variations');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
  @font-face{font-family:'openSans Fallback';src:local('Arial'),local('Helvetica'),local('Liberation Sans');ascent-override:101.65%;descent-override:27.86%;line-gap-override:0%;size-adjust:105.14%}
  :root{--ink:#111111;--muted:#6b6b6b;--line:#e6e6e6;--band:#f5f5f5;--accent:#111111}
  *{box-sizing:border-box} body{margin:0;background:#fff;color:var(--ink);font:14px/1.55 openSans,"openSans Fallback",sans-serif}
  header{background:#fff;border-bottom:1px solid var(--line);padding:12px 24px;display:flex;align-items:center;gap:16px}
  header .brand{display:inline-flex;color:var(--ink);text-decoration:none;font-weight:700;letter-spacing:.2em}
  header .brand img{display:block;height:28px;width:auto}
  header .sub{color:var(--muted);font-size:13px;font-weight:600;padding-left:16px;border-left:1px solid var(--line)}
  main{max-width:1200px;margin:0 auto;padding:24px}
  a{color:var(--ink);text-underline-offset:2px} .muted{color:var(--muted)} h1{margin:2px 0 4px;font-size:24px;font-weight:700;letter-spacing:-.01em}
  .eyebrow{font-size:13px;font-weight:600;color:var(--muted)}
  .toolbar{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center}
  .search{display:flex;gap:8px;flex:1;min-width:280px} .search input{flex:1;padding:9px 12px;border:1px solid #cccccc;border-radius:6px;font:inherit}
  .search input:focus,select:focus{outline:none;border-color:var(--ink);box-shadow:0 0 0 3px rgba(0,0,0,.14)}
  button,.btn{background:#000;color:#fff;border:1px solid #000;border-radius:6px;padding:9px 16px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block}
  button:hover,.btn:hover{background:#2b2b2b;border-color:#2b2b2b;color:#fff}
  button:focus-visible,.btn:focus-visible{outline:2px solid #000;outline-offset:2px}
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
</style></head><body>
<header><a class="brand" href="/admin"><img src="/artizia-logo.png" alt="ARTIZIA" width="113" height="28"></a><span class="sub">Countertop Studio · Admin</span></header>
<main>${body}</main></body></html>`;
}
