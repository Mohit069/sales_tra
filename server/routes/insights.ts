import { Router, type Response } from 'express';
import { requireAuth } from '../auth';
import { all, get } from '../db';
import { notFound } from '../http';
import { listDocuments, rowToSummary } from '../services/documents';
import { financialYear, todayISO } from '../../shared/format';

export const insightsRouter = Router();

function periodRange(period: string, today = todayISO()): { from: string | null; to: string | null } {
  if (period === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (period === 'fy') {
    const fy = financialYear(today);
    return { from: `${fy.startYear}-04-01`, to: `${fy.startYear + 1}-03-31` };
  }
  return { from: null, to: null };
}

const range = (alias = 'd') => `(:from IS NULL OR ${alias}.issue_date >= :from) AND (:to IS NULL OR ${alias}.issue_date <= :to)`;

insightsRouter.get('/dashboard', requireAuth, (req, res) => {
  const today = todayISO();
  const period = String(req.query.period || 'fy');
  const { from, to } = periodRange(period, today);
  const p = { from, to, today };
  const k = get(`
    SELECT
      COUNT(CASE WHEN type='proforma' THEN 1 END) AS proformas,
      COALESCE(SUM(CASE WHEN type='proforma' AND status <> 'rejected' THEN grand_total END),0) AS quotation_value,
      COUNT(CASE WHEN type='proforma' AND status IN ('approved','converted') THEN 1 END) AS confirmed,
      COALESCE(SUM(CASE WHEN type='proforma' AND status IN ('approved','converted') THEN grand_total END),0) AS confirmed_value,
      COUNT(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN 1 END) AS invoices,
      COALESCE(SUM(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN grand_total END),0) AS invoiced_value
    FROM documents d WHERE ${range()}`, p)!;
  const pending = get(`
    SELECT COUNT(*) AS n, COALESCE(SUM(grand_total),0) AS v FROM documents
    WHERE type='proforma' AND status IN ('sent','viewed') AND (valid_until IS NULL OR valid_until >= :today)`, { today })!;
  const approvedNotConverted = get(`SELECT COUNT(*) AS n, COALESCE(SUM(grand_total),0) AS v FROM documents WHERE type='proforma' AND status='approved'`)!;
  const outstanding = get(`
    SELECT COUNT(*) AS n, COALESCE(SUM(grand_total - amount_paid),0) AS v,
      COUNT(CASE WHEN due_date IS NOT NULL AND due_date < :today THEN 1 END) AS overdue_n,
      COALESCE(SUM(CASE WHEN due_date IS NOT NULL AND due_date < :today THEN grand_total - amount_paid END),0) AS overdue_v
    FROM documents WHERE type='invoice' AND status IN ('issued','partially_paid')`, { today })!;
  const drafts = get(`SELECT COUNT(*) AS n FROM documents WHERE status = 'draft'`)!;
  const enquiries = get(`SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new'`)!;

  const recent = listDocuments({ limit: 8 }).rows;
  const recentClients = all(`
    SELECT c.id, c.name, c.client_type, c.phone, MAX(d.created_at) AS last_at, COUNT(d.id) AS docs
    FROM clients c LEFT JOIN documents d ON d.client_id = c.id
    WHERE c.archived = 0 GROUP BY c.id ORDER BY COALESCE(MAX(d.created_at), c.created_at) DESC LIMIT 6`);
  const topProducts = all(`
    SELECT i.product_id AS id, p.name, p.code, c.name AS collection,
      (SELECT thumb FROM product_images pi WHERE pi.product_id = i.product_id AND pi.deleted = 0
        ORDER BY CASE role WHEN 'slab' THEN 0 WHEN 'closeup' THEN 1 ELSE 2 END, sort_order LIMIT 1) AS thumb,
      COUNT(*) AS times, COUNT(DISTINCT d.client_id) AS clients
    FROM document_items i JOIN documents d ON d.id = i.document_id JOIN products p ON p.id = i.product_id
    LEFT JOIN collections c ON c.id = p.collection_id
    WHERE d.type = 'proforma' AND ${range()}
    GROUP BY i.product_id ORDER BY times DESC, p.name LIMIT 8`, p);
  const monthly = all(`
    SELECT substr(issue_date, 1, 7) AS month,
      COALESCE(SUM(CASE WHEN type='proforma' AND status <> 'rejected' THEN grand_total END),0) AS quoted,
      COALESCE(SUM(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN grand_total END),0) AS invoiced
    FROM documents WHERE issue_date >= date(:today, 'start of month', '-5 months')
    GROUP BY month ORDER BY month`, { today });

  res.json({
    period, from, to,
    kpis: {
      proformas: k.proformas, quotationValue: k.quotation_value, confirmed: k.confirmed, confirmedValue: k.confirmed_value,
      invoices: k.invoices, invoicedValue: k.invoiced_value, pending: pending.n, pendingValue: pending.v,
      awaitingConversion: approvedNotConverted.n, awaitingConversionValue: approvedNotConverted.v,
      outstanding: outstanding.v, outstandingCount: outstanding.n, overdue: outstanding.overdue_v, overdueCount: outstanding.overdue_n,
      drafts: drafts.n,
      newEnquiries: enquiries.n,
    },
    recent,
    recentClients: recentClients.map((c) => ({ id: c.id, name: c.name, clientType: c.client_type, phone: c.phone, lastAt: c.last_at, docs: c.docs })),
    topProducts,
    monthly,
  });
});

/* ---------------- reports ---------------- */

function reportData(name: string, from: string | null, to: string | null) {
  const p = { from, to, today: todayISO() };
  switch (name) {
    case 'products-quoted':
    case 'products-ordered': {
      const cond = name === 'products-quoted' ? `d.type = 'proforma'` : `d.type = 'invoice' AND d.status NOT IN ('draft','cancelled')`;
      return all(`
        SELECT i.name AS product, i.code, i.collection, i.unit,
          COUNT(*) AS lines, COUNT(DISTINCT d.id) AS documents, COUNT(DISTINCT d.client_id) AS clients,
          ROUND(SUM(i.quantity), 2) AS quantity, ROUND(SUM(i.net), 2) AS value,
          ROUND(SUM(i.net) / NULLIF(SUM(i.quantity), 0), 2) AS avg_rate
        FROM document_items i JOIN documents d ON d.id = i.document_id
        WHERE ${cond} AND ${range()}
        GROUP BY COALESCE(i.product_id, 'c:' || i.name), i.unit ORDER BY documents DESC, value DESC`, p);
    }
    case 'client-sales':
      return all(`
        SELECT json_extract(d.client, '$.name') AS client, c.client_type AS type,
          COUNT(CASE WHEN d.type='proforma' THEN 1 END) AS proformas,
          ROUND(COALESCE(SUM(CASE WHEN d.type='proforma' AND d.status <> 'rejected' THEN d.grand_total END),0),2) AS quoted,
          COUNT(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN 1 END) AS invoices,
          ROUND(COALESCE(SUM(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN d.grand_total END),0),2) AS invoiced,
          ROUND(COALESCE(SUM(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN d.amount_paid END),0),2) AS received,
          ROUND(COALESCE(SUM(CASE WHEN d.type='invoice' AND d.status IN ('issued','partially_paid') THEN d.grand_total - d.amount_paid END),0),2) AS outstanding
        FROM documents d LEFT JOIN clients c ON c.id = d.client_id
        WHERE ${range()} GROUP BY d.client_id ORDER BY invoiced DESC, quoted DESC`, p);
    case 'monthly':
      // months come from document dates AND payment dates, so a payment received in a later month is not lost
      return all(`
        WITH months AS (
          SELECT substr(d.issue_date, 1, 7) AS month FROM documents d WHERE ${range()}
          UNION
          SELECT substr(pm.date, 1, 7) FROM payments pm JOIN documents d ON d.id = pm.document_id
            WHERE d.status <> 'cancelled' AND (:from IS NULL OR pm.date >= :from) AND (:to IS NULL OR pm.date <= :to)
        )
        SELECT m.month,
          (SELECT COUNT(*) FROM documents d WHERE d.type='proforma' AND substr(d.issue_date,1,7) = m.month) AS proformas,
          (SELECT ROUND(COALESCE(SUM(d.grand_total),0),2) FROM documents d WHERE d.type='proforma' AND d.status <> 'rejected' AND substr(d.issue_date,1,7) = m.month) AS quoted,
          (SELECT COUNT(*) FROM documents d WHERE d.type='proforma' AND d.status = 'converted' AND substr(d.issue_date,1,7) = m.month) AS converted,
          (SELECT COUNT(*) FROM documents d WHERE d.type='invoice' AND d.status NOT IN ('draft','cancelled') AND substr(d.issue_date,1,7) = m.month) AS invoices,
          (SELECT ROUND(COALESCE(SUM(d.grand_total),0),2) FROM documents d WHERE d.type='invoice' AND d.status NOT IN ('draft','cancelled') AND substr(d.issue_date,1,7) = m.month) AS invoiced,
          (SELECT ROUND(COALESCE(SUM(pm.amount),0),2) FROM payments pm JOIN documents d ON d.id = pm.document_id WHERE d.status <> 'cancelled' AND substr(pm.date,1,7) = m.month) AS received
        FROM months m ORDER BY m.month DESC`, p);
    case 'pending':
      return all(`
        SELECT d.number, json_extract(d.client, '$.name') AS client, d.reference, d.issue_date, d.valid_until, d.status,
          ROUND(d.grand_total, 2) AS value, u.name AS salesperson
        FROM documents d LEFT JOIN users u ON u.id = d.salesperson_id
        WHERE d.type='proforma' AND d.status IN ('draft','sent','viewed','approved') AND ${range()}
        ORDER BY d.issue_date DESC`, p).map((r) => ({ ...r, status: r.status !== 'approved' && r.valid_until && r.valid_until < p.today ? 'expired' : r.status }));
    case 'converted':
      return all(`
        SELECT d.number AS proforma, d.issue_date AS proforma_date, json_extract(d.client, '$.name') AS client, ROUND(d.grand_total,2) AS proforma_value,
          substr(d.converted_at, 1, 10) AS converted_on, inv.number AS invoice, inv.status AS invoice_status, ROUND(inv.grand_total,2) AS invoice_value
        FROM documents d LEFT JOIN documents inv ON inv.source_document_id = d.id AND inv.status <> 'cancelled'
        WHERE d.type='proforma' AND d.status='converted' AND ${range()} ORDER BY d.converted_at DESC`, p);
    case 'outstanding':
      return all(`
        SELECT d.number, json_extract(d.client, '$.name') AS client, json_extract(d.client, '$.phone') AS phone, d.issue_date, d.due_date,
          ROUND(d.grand_total,2) AS total, ROUND(d.amount_paid,2) AS received, ROUND(d.grand_total - d.amount_paid,2) AS balance,
          CASE WHEN d.due_date IS NOT NULL AND d.due_date < :today THEN CAST(julianday(:today) - julianday(d.due_date) AS INTEGER) ELSE 0 END AS days_overdue
        FROM documents d WHERE d.type='invoice' AND d.status IN ('issued','partially_paid') AND ${range()}
        ORDER BY days_overdue DESC, d.issue_date`, p);
    case 'salespeople':
      return all(`
        SELECT COALESCE(u.name, '—') AS salesperson,
          COUNT(CASE WHEN d.type='proforma' THEN 1 END) AS proformas,
          ROUND(COALESCE(SUM(CASE WHEN d.type='proforma' AND d.status <> 'rejected' THEN d.grand_total END),0),2) AS quoted,
          COUNT(CASE WHEN d.type='proforma' AND d.status IN ('approved','converted') THEN 1 END) AS won,
          ROUND(100.0 * COUNT(CASE WHEN d.type='proforma' AND d.status IN ('approved','converted') THEN 1 END) / NULLIF(COUNT(CASE WHEN d.type='proforma' AND d.status <> 'draft' THEN 1 END),0), 1) AS win_rate,
          COUNT(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN 1 END) AS invoices,
          ROUND(COALESCE(SUM(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN d.grand_total END),0),2) AS invoiced
        FROM documents d LEFT JOIN users u ON u.id = d.salesperson_id
        WHERE ${range()} GROUP BY d.salesperson_id ORDER BY invoiced DESC, quoted DESC`, p);
    default:
      throw notFound('Unknown report');
  }
}

export const REPORTS = ['products-quoted', 'products-ordered', 'client-sales', 'monthly', 'pending', 'converted', 'outstanding', 'salespeople'];

insightsRouter.get('/reports/:name', requireAuth, (req, res) => {
  const name = String(req.params.name).replace(/\.csv$/, '');
  const from = typeof req.query.from === 'string' && req.query.from ? req.query.from : null;
  const to = typeof req.query.to === 'string' && req.query.to ? req.query.to : null;
  const rows = reportData(name, from, to);
  if (String(req.params.name).endsWith('.csv')) return sendCsv(res, `artizia-${name}${from ? `-${from}` : ''}${to ? `-to-${to}` : ''}.csv`, rows);
  res.json(rows);
});

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '﻿(no data)\r\n';
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = headers.map((h) => esc(h.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))).join(',');
  return '﻿' + [head, ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\r\n') + '\r\n';
}

export function sendCsv(res: Response, filename: string, rows: Record<string, unknown>[]) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(toCsv(rows));
}

/* ---------------- global search ---------------- */

insightsRouter.get('/search', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ documents: [], clients: [], products: [] });
  const like = `%${q}%`;
  const documents = listDocuments({ q, limit: 8 }).rows;
  const clients = all(`SELECT id, name, contact_person, phone, client_type, state FROM clients
    WHERE archived = 0 AND (name LIKE :q OR contact_person LIKE :q OR phone LIKE :q OR email LIKE :q OR gstin LIKE :q) ORDER BY name LIMIT 6`, { q: like });
  const products = all(`SELECT p.id, p.name, p.code, c.name AS collection,
      (SELECT thumb FROM product_images pi WHERE pi.product_id = p.id AND pi.deleted = 0 ORDER BY CASE role WHEN 'slab' THEN 0 WHEN 'closeup' THEN 1 ELSE 2 END, sort_order LIMIT 1) AS thumb
    FROM products p LEFT JOIN collections c ON c.id = p.collection_id
    WHERE p.archived = 0 AND (p.name LIKE :q OR p.code LIKE :q OR c.name LIKE :q) ORDER BY p.name LIMIT 6`, { q: like });
  res.json({
    documents,
    clients: clients.map((c) => ({ id: c.id, name: c.name, contactPerson: c.contact_person, phone: c.phone, clientType: c.client_type, state: c.state })),
    products,
  });
});

export { rowToSummary };
