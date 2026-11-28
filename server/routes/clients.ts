import { Router } from 'express';
import { requireAdmin, requireAuth } from '../auth';
import { all, get, run } from '../db';
import { badRequest, idParam, notFound, parse } from '../http';
import { ClientSchema } from '../schemas';
import { listDocuments } from '../services/documents';
import { stateByCode, stateByName, validateGstin } from '../../shared/states';
import type { Client } from '../../shared/types';

export const clientsRouter = Router();

export function rowToClient(r: Record<string, any>): Client {
  return {
    id: r.id,
    name: r.name,
    contactPerson: r.contact_person,
    phone: r.phone,
    email: r.email,
    billingAddress: r.billing_address,
    shippingAddress: r.shipping_address,
    shippingSame: !!r.shipping_same,
    gstin: r.gstin,
    state: r.state,
    stateCode: r.state_code,
    country: r.country,
    clientType: r.client_type,
    notes: r.notes,
    archived: !!r.archived,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function normalise(c: ReturnType<typeof ClientSchema.parse>) {
  const g = validateGstin(c.gstin);
  if (c.gstin && !g.ok && !g.stateCode) throw badRequest(g.message || 'GSTIN looks wrong');
  // fill state ↔ code from each other (or from the GSTIN prefix)
  let state = c.state, code = c.stateCode;
  if (state && !code) code = stateByName(state)?.code ?? null;
  if (code && !state) state = stateByCode(code)?.name ?? null;
  if (!state && !code && g.stateCode) { code = g.stateCode; state = stateByCode(code)?.name ?? null; }
  return { ...c, state, stateCode: code, shippingAddress: c.shippingSame ? null : c.shippingAddress };
}

const params = (c: ReturnType<typeof normalise>) => ({
  name: c.name, contact: c.contactPerson, phone: c.phone, email: c.email, billing: c.billingAddress, shipping: c.shippingAddress,
  same: c.shippingSame, gstin: c.gstin, state: c.state, code: c.stateCode, country: c.country, type: c.clientType, notes: c.notes,
});

clientsRouter.get('/clients', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim();
  const type = String(req.query.type || '').trim();
  const where = ['c.archived = 0'];
  const p: Record<string, unknown> = {};
  if (q) {
    where.push('(c.name LIKE :q OR c.contact_person LIKE :q OR c.phone LIKE :q OR c.email LIKE :q OR c.gstin LIKE :q)');
    p.q = `%${q}%`;
  }
  if (type) { where.push('c.client_type = :type'); p.type = type; }
  const rows = all(
    `SELECT c.*,
       (SELECT COUNT(*) FROM documents d WHERE d.client_id = c.id) AS doc_count,
       (SELECT COALESCE(SUM(grand_total),0) FROM documents d WHERE d.client_id = c.id AND d.type = 'invoice' AND d.status NOT IN ('draft','cancelled')) AS invoiced,
       (SELECT COALESCE(SUM(grand_total - amount_paid),0) FROM documents d WHERE d.client_id = c.id AND d.type = 'invoice' AND d.status IN ('issued','partially_paid')) AS outstanding,
       (SELECT MAX(created_at) FROM documents d WHERE d.client_id = c.id) AS last_activity
     FROM clients c WHERE ${where.join(' AND ')}
     ORDER BY COALESCE((SELECT MAX(created_at) FROM documents d WHERE d.client_id = c.id), c.updated_at) DESC
     LIMIT :limit`,
    { ...p, limit: Math.min(Number(req.query.limit) || 200, 1000) },
  );
  res.json(rows.map((r) => ({ ...rowToClient(r), docCount: r.doc_count, invoiced: r.invoiced, outstanding: r.outstanding, lastActivity: r.last_activity })));
});

clientsRouter.post('/clients', requireAuth, (req, res) => {
  const c = normalise(parse(ClientSchema, req.body));
  const id = run(
    `INSERT INTO clients (name, contact_person, phone, email, billing_address, shipping_address, shipping_same, gstin, state, state_code, country, client_type, notes, created_by)
     VALUES (:name, :contact, :phone, :email, :billing, :shipping, :same, :gstin, :state, :code, :country, :type, :notes, :uid)`,
    { ...params(c), uid: req.user!.id },
  ).id;
  res.status(201).json(rowToClient(get('SELECT * FROM clients WHERE id = ?', [id])!));
});

clientsRouter.put('/clients/:id', requireAuth, (req, res) => {
  const id = idParam(req);
  const c = normalise(parse(ClientSchema, req.body));
  const r = run(
    `UPDATE clients SET name=:name, contact_person=:contact, phone=:phone, email=:email, billing_address=:billing, shipping_address=:shipping,
       shipping_same=:same, gstin=:gstin, state=:state, state_code=:code, country=:country, client_type=:type, notes=:notes, updated_at=datetime('now')
     WHERE id=:id`, { ...params(c), id });
  if (!r.changes) throw notFound('Client not found');
  res.json(rowToClient(get('SELECT * FROM clients WHERE id = ?', [id])!));
});

clientsRouter.delete('/clients/:id', requireAdmin, (req, res) => {
  const id = idParam(req);
  const n = get<{ n: number }>('SELECT COUNT(*) AS n FROM documents WHERE client_id = ?', [id])!.n;
  if (n) run(`UPDATE clients SET archived = 1, updated_at = datetime('now') WHERE id = ?`, [id]);
  else run('DELETE FROM clients WHERE id = ?', [id]);
  res.json({ ok: true, archived: n > 0 });
});

/** Client profile: details, documents, products bought/quoted with last prices, totals. */
clientsRouter.get('/clients/:id', requireAuth, (req, res) => {
  const id = idParam(req);
  const row = get('SELECT * FROM clients WHERE id = ?', [id]);
  if (!row) throw notFound('Client not found');
  const docs = listDocuments({ clientId: id, limit: 500 }).rows;
  const stats = get(
    `SELECT
       COALESCE(SUM(CASE WHEN type='proforma' THEN grand_total END),0) AS quoted,
       COUNT(CASE WHEN type='proforma' THEN 1 END) AS proformas,
       COUNT(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN 1 END) AS invoices,
       COALESCE(SUM(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN grand_total END),0) AS invoiced,
       COALESCE(SUM(CASE WHEN type='invoice' AND status NOT IN ('draft','cancelled') THEN amount_paid END),0) AS received,
       COALESCE(SUM(CASE WHEN type='invoice' AND status IN ('issued','partially_paid') THEN grand_total - amount_paid END),0) AS outstanding,
       COUNT(CASE WHEN type='proforma' AND status = 'converted' THEN 1 END) AS converted
     FROM documents WHERE client_id = ?`, [id]);
  const products = all(
    `SELECT i.product_id, i.name, i.code, i.collection, i.image_thumb, i.unit,
       COUNT(*) AS times, SUM(i.quantity) AS total_qty,
       SUM(CASE WHEN d.type='invoice' AND d.status NOT IN ('draft','cancelled') THEN i.quantity ELSE 0 END) AS ordered_qty,
       (SELECT i2.rate FROM document_items i2 JOIN documents d2 ON d2.id = i2.document_id
         WHERE d2.client_id = :id AND (i2.product_id = i.product_id OR (i.product_id IS NULL AND i2.name = i.name))
         ORDER BY d2.issue_date DESC, d2.id DESC LIMIT 1) AS last_rate,
       (SELECT i2.unit FROM document_items i2 JOIN documents d2 ON d2.id = i2.document_id
         WHERE d2.client_id = :id AND (i2.product_id = i.product_id OR (i.product_id IS NULL AND i2.name = i.name))
         ORDER BY d2.issue_date DESC, d2.id DESC LIMIT 1) AS last_unit,
       MAX(d.issue_date) AS last_date
     FROM document_items i JOIN documents d ON d.id = i.document_id
     WHERE d.client_id = :id
     GROUP BY COALESCE(i.product_id, 'c:' || i.name)
     ORDER BY last_date DESC`, { id });
  res.json({
    client: rowToClient(row),
    stats,
    documents: docs,
    products: products.map((p) => ({
      productId: p.product_id, name: p.name, code: p.code, collection: p.collection, imageThumb: p.image_thumb,
      times: p.times, totalQty: p.total_qty, orderedQty: p.ordered_qty, lastRate: p.last_rate, lastUnit: p.last_unit, lastDate: p.last_date,
    })),
  });
});
