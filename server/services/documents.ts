import crypto from 'node:crypto';
import { all, get, json, run, tx } from '../db';
import { badRequest, conflict, forbidden, notFound } from '../http';
import { getSettings } from './settings';
import { computeDocument } from '../../shared/docmodel';
import { counterKey, formatDocNumber } from '../../shared/numbering';
import { displayStatus } from '../../shared/status';
import { formatMoney, todayISO, addDaysISO } from '../../shared/format';
import { tileLink } from '../../shared/qr';
import type { DocPayloadInput } from '../schemas';
import type {
  ClientSnapshot, DocItem, DocStatus, DocSummary, DocType, DocumentFull, RenderModel, ShareLink, User,
} from '../../shared/types';

/* ------------------------------------------------------------------ helpers */

export function logEvent(documentId: number, type: string, message: string, userId?: number | null) {
  run('INSERT INTO document_events (document_id, type, message, user_id) VALUES (?, ?, ?, ?)', [documentId, type, message, userId ?? null]);
}

const docLabel = (type: DocType) => (type === 'proforma' ? 'Proforma Invoice' : 'Final Invoice');

/** Next number in the configured format; skips any number already taken. */
function nextNumber(type: DocType, dateIso: string): string {
  const s = getSettings();
  const n = s.numbering;
  const key = counterKey(type, dateIso, n);
  const format = type === 'proforma' ? n.proformaFormat : n.invoiceFormat;
  for (let guard = 0; guard < 10000; guard++) {
    const seq = get<{ value: number }>(
      `INSERT INTO counters (key, value) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value`, [key],
    )!.value;
    const number = formatDocNumber(format, seq, dateIso, n);
    if (!get('SELECT 1 FROM documents WHERE number = ?', [number])) return number;
  }
  throw conflict('Could not allocate a document number — check the numbering settings');
}

/** What the next number will be (without using it) — shown in Settings. */
export function peekNextNumber(type: DocType, dateIso = todayISO()) {
  const n = getSettings().numbering;
  const key = counterKey(type, dateIso, n);
  const current = get<{ value: number }>('SELECT value FROM counters WHERE key = ?', [key])?.value ?? 0;
  return { key, next: current + 1, preview: formatDocNumber(type === 'proforma' ? n.proformaFormat : n.invoiceFormat, current + 1, dateIso, n) };
}

export function setNextNumber(type: DocType, next: number, dateIso = todayISO()) {
  if (!Number.isInteger(next) || next < 1) throw badRequest('Next number must be 1 or more');
  const key = counterKey(type, dateIso, getSettings().numbering);
  run(`INSERT INTO counters (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [key, next - 1]);
  return peekNextNumber(type, dateIso);
}

function clientSnapshot(clientId: number): ClientSnapshot {
  const c = get<Record<string, any>>('SELECT * FROM clients WHERE id = ?', [clientId]);
  if (!c) throw badRequest('The selected client no longer exists');
  return {
    name: c.name,
    contactPerson: c.contact_person,
    phone: c.phone,
    email: c.email,
    billingAddress: c.billing_address,
    shippingAddress: c.shipping_same ? c.billing_address : c.shipping_address,
    gstin: c.gstin,
    state: c.state,
    stateCode: c.state_code,
    country: c.country,
  };
}

/** Image paths come from the database only — never from the browser. */
function resolveItemImages(item: DocPayloadInput['items'][number]) {
  let main: Record<string, any> | undefined;
  if (item.imageId) main = get('SELECT * FROM product_images WHERE id = ?', [item.imageId]);
  if (main && item.productId && main.product_id !== item.productId) main = undefined;
  if (!main && item.productId) {
    main = get(
      `SELECT * FROM product_images WHERE product_id = ? AND deleted = 0
       ORDER BY CASE role WHEN 'closeup' THEN 0 WHEN 'slab' THEN 1 ELSE 2 END, sort_order, id LIMIT 1`, [item.productId]);
  }
  let slab: Record<string, any> | undefined;
  if (item.productId) {
    slab = get(
      `SELECT * FROM product_images WHERE product_id = ? AND deleted = 0
       ORDER BY CASE role WHEN 'slab' THEN 0 WHEN 'closeup' THEN 1 ELSE 2 END, sort_order, id LIMIT 1`, [item.productId]);
  }
  return {
    imageId: main?.id ?? null,
    imageThumb: main?.thumb ?? null,
    imageSwatch: main?.swatch ?? null,
    imagePrint: (slab ?? main)?.print ?? null,
  };
}

function writeItems(documentId: number, payload: DocPayloadInput, totals: ReturnType<typeof computeDocument>['totals']) {
  const s = getSettings();
  run('DELETE FROM document_items WHERE document_id = ?', [documentId]);
  payload.items.forEach((it, i) => {
    const img = resolveItemImages(it);
    const t = totals.lines[i];
    run(
      `INSERT INTO document_items (document_id, position, product_id, is_custom, name, code, collection, image_id, image_thumb, image_swatch,
         image_print, size, thickness, finish, hsn_code, quantity, unit, slabs, rate, discount_type, discount_value, tax_rate, note,
         gross, discount, net, taxable, tax, total)
       VALUES (:doc, :pos, :pid, :custom, :name, :code, :coll, :imgId, :thumb, :swatch, :print, :size, :thick, :finish, :hsn, :qty, :unit,
         :slabs, :rate, :dtype, :dval, :tax, :note, :gross, :discount, :net, :taxable, :taxAmt, :total)`,
      {
        doc: documentId, pos: i, pid: it.productId, custom: it.isCustom || !it.productId, name: it.name, code: it.code, coll: it.collection,
        imgId: img.imageId, thumb: img.imageThumb, swatch: img.imageSwatch, print: img.imagePrint,
        size: it.size, thick: it.thickness, finish: it.finish, hsn: it.hsnCode ?? s.tax.defaultHsn ?? null,
        qty: it.quantity, unit: it.unit, slabs: it.slabs, rate: it.rate, dtype: it.discountType, dval: it.discountValue, tax: it.taxRate,
        note: it.note, gross: t.gross, discount: t.discount, net: t.net, taxable: t.taxable, taxAmt: t.tax, total: t.total,
      },
    );
  });
}

function writeDocumentFields(documentId: number, input: DocPayloadInput, snapshot: ClientSnapshot) {
  const s = getSettings();
  // place of supply defaults to the client's state — resolve it BEFORE calculating tax
  const payload: DocPayloadInput = {
    ...input,
    placeOfSupply: input.placeOfSupply ?? snapshot.state ?? null,
    placeOfSupplyCode: input.placeOfSupplyCode ?? snapshot.stateCode ?? null,
  };
  const { treatment, totals } = computeDocument({ ...payload, client: snapshot } as any, s);
  run(
    `UPDATE documents SET client_id=:clientId, client=:client, issue_date=:issueDate, valid_until=:validUntil, due_date=:dueDate,
       reference=:reference, place_of_supply=:pos, place_of_supply_code=:posCode, tax_mode=:taxMode, treatment=:treatment,
       currency=:currency, additional_discount_type=:adType, additional_discount_value=:adValue, charges=:charges,
       advance_amount=:advance, round_off=:roundOff, payment_terms=:paymentTerms, delivery_terms=:deliveryTerms, notes=:notes,
       terms=:terms, internal_notes=:internalNotes, show_showcase=:showShowcase, show_bank=:showBank, salesperson_id=COALESCE(:salesperson, salesperson_id),
       totals=:totals, subtotal=:subtotal, taxable_total=:taxable, tax_total=:taxTotal, grand_total=:grand, updated_at=datetime('now')
     WHERE id=:id`,
    {
      id: documentId, clientId: payload.clientId, client: JSON.stringify(snapshot), issueDate: payload.issueDate,
      validUntil: payload.validUntil, dueDate: payload.dueDate, reference: payload.reference,
      pos: payload.placeOfSupply, posCode: payload.placeOfSupplyCode,
      taxMode: payload.taxMode, treatment, currency: payload.currency, adType: payload.additionalDiscountType,
      adValue: payload.additionalDiscountValue, charges: JSON.stringify(payload.charges), advance: payload.advanceAmount,
      roundOff: payload.roundOff, paymentTerms: payload.paymentTerms, deliveryTerms: payload.deliveryTerms, notes: payload.notes,
      terms: payload.terms, internalNotes: payload.internalNotes, showShowcase: payload.showShowcase, showBank: payload.showBank,
      salesperson: payload.salespersonId, totals: JSON.stringify(totals), subtotal: totals.subtotal, taxable: totals.taxableTotal,
      taxTotal: totals.taxTotal, grand: totals.grandTotal,
    },
  );
  writeItems(documentId, payload, totals);
  refreshAmountPaid(documentId);
}

/** amount_paid = advance + recorded payments; invoice status follows it. */
export function refreshAmountPaid(documentId: number) {
  const d = get<Record<string, any>>('SELECT id, type, status, grand_total, advance_amount FROM documents WHERE id = ?', [documentId]);
  if (!d) return;
  const paid = get<{ s: number }>('SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE document_id = ?', [documentId])!.s;
  const amountPaid = Math.round((Number(d.advance_amount || 0) + paid) * 100) / 100;
  let status: string = d.status;
  if (d.type === 'invoice' && ['issued', 'partially_paid', 'paid'].includes(d.status)) {
    if (d.grand_total > 0 && amountPaid >= d.grand_total - 0.005) status = 'paid';
    else if (amountPaid > 0) status = 'partially_paid';
    else status = 'issued';
  }
  run(
    `UPDATE documents SET amount_paid = :paid, status = :status,
       paid_at = CASE WHEN :status = 'paid' THEN COALESCE(paid_at, datetime('now')) ELSE NULL END
     WHERE id = :id`,
    { id: documentId, paid: amountPaid, status },
  );
}

function isEditable(d: { type: string; status: string }, user?: User): boolean {
  if (d.type === 'proforma') return d.status !== 'converted';
  if (d.status === 'draft') return true;
  return user?.role === 'admin' && d.status !== 'cancelled';
}

/* ------------------------------------------------------------------ read */

const SUMMARY_SELECT = `
  SELECT d.*, u.name AS salesperson_name,
    (SELECT COUNT(*) FROM document_items i WHERE i.document_id = d.id) AS item_count,
    src.number AS source_number
  FROM documents d
  LEFT JOIN users u ON u.id = d.salesperson_id
  LEFT JOIN documents src ON src.id = d.source_document_id`;

export function rowToSummary(r: Record<string, any>, today = todayISO()): DocSummary {
  const client = json<ClientSnapshot>(r.client, { name: '' });
  let convertedTo: DocSummary['convertedTo'] = null;
  if (r.type === 'proforma' && r.status === 'converted') {
    const inv = get<Record<string, any>>(
      `SELECT id, number, status FROM documents WHERE source_document_id = ? ORDER BY (status = 'cancelled'), id DESC LIMIT 1`, [r.id]);
    if (inv) convertedTo = { id: inv.id, number: inv.number, status: inv.status };
  }
  return {
    id: r.id,
    type: r.type,
    number: r.number,
    status: r.status,
    displayStatus: displayStatus(r.type, r.status, { validUntil: r.valid_until, dueDate: r.due_date }, today),
    clientId: r.client_id,
    clientName: client.name || '—',
    clientPhone: client.phone ?? null,
    reference: r.reference,
    issueDate: r.issue_date,
    validUntil: r.valid_until,
    dueDate: r.due_date,
    currency: r.currency,
    grandTotal: r.grand_total,
    amountPaid: r.amount_paid,
    balance: Math.round((r.grand_total - r.amount_paid) * 100) / 100,
    itemCount: r.item_count ?? 0,
    salesperson: r.salesperson_name ?? null,
    salespersonId: r.salesperson_id,
    sourceDocumentId: r.source_document_id,
    sourceNumber: r.source_number ?? null,
    convertedTo,
    convertedAt: r.converted_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export interface ListFilters {
  type?: DocType;
  status?: string;
  q?: string;
  clientId?: number;
  salespersonId?: number;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export function listDocuments(f: ListFilters): { rows: DocSummary[]; total: number } {
  const today = todayISO();
  const where: string[] = ['1=1'];
  const p: Record<string, unknown> = { today };
  if (f.type) { where.push('d.type = :type'); p.type = f.type; }
  if (f.clientId) { where.push('d.client_id = :clientId'); p.clientId = f.clientId; }
  if (f.salespersonId) { where.push('d.salesperson_id = :sp'); p.sp = f.salespersonId; }
  if (f.from) { where.push('d.issue_date >= :from'); p.from = f.from; }
  if (f.to) { where.push('d.issue_date <= :to'); p.to = f.to; }
  const expired = `(d.type = 'proforma' AND d.status IN ('draft','sent','viewed') AND d.valid_until IS NOT NULL AND d.valid_until < :today)`;
  const overdue = `(d.type = 'invoice' AND d.status IN ('issued','partially_paid') AND d.due_date IS NOT NULL AND d.due_date < :today)`;
  switch (f.status) {
    case undefined: case '': case 'all': break;
    case 'expired': where.push(expired); break;
    case 'overdue': where.push(overdue); break;
    case 'unpaid': where.push(`d.type = 'invoice' AND d.status IN ('issued','partially_paid')`); break;
    case 'pending': where.push(`d.type = 'proforma' AND d.status IN ('sent','viewed') AND NOT ${expired}`); break;
    case 'draft': case 'sent': case 'viewed':
      where.push(`d.status = :status AND NOT ${expired}`); p.status = f.status; break;
    default: where.push('d.status = :status'); p.status = f.status;
  }
  if (f.q) {
    where.push(`(d.number LIKE :q OR json_extract(d.client, '$.name') LIKE :q OR json_extract(d.client, '$.phone') LIKE :q
      OR json_extract(d.client, '$.contactPerson') LIKE :q OR d.reference LIKE :q
      OR EXISTS (SELECT 1 FROM document_items i WHERE i.document_id = d.id AND (i.name LIKE :q OR i.code LIKE :q)))`);
    p.q = `%${f.q.trim()}%`;
  }
  const sqlWhere = where.join(' AND ');
  const total = get<{ n: number }>(`SELECT COUNT(*) AS n FROM documents d WHERE ${sqlWhere}`, p)!.n;
  const rows = all(`${SUMMARY_SELECT} WHERE ${sqlWhere} ORDER BY d.created_at DESC, d.id DESC LIMIT :limit OFFSET :offset`,
    { ...p, limit: Math.min(f.limit ?? 50, 500), offset: f.offset ?? 0 });
  return { rows: rows.map((r) => rowToSummary(r, today)), total };
}

function rowToItem(r: Record<string, any>): DocItem {
  return {
    id: r.id,
    productId: r.product_id,
    isCustom: !!r.is_custom,
    name: r.name,
    code: r.code,
    collection: r.collection,
    imageId: r.image_id,
    imageThumb: r.image_thumb,
    imageSwatch: r.image_swatch,
    imagePrint: r.image_print,
    size: r.size,
    thickness: r.thickness,
    finish: r.finish,
    hsnCode: r.hsn_code,
    quantity: r.quantity,
    unit: r.unit,
    slabs: r.slabs,
    rate: r.rate,
    discountType: r.discount_type,
    discountValue: r.discount_value,
    taxRate: r.tax_rate,
    note: r.note,
  };
}

export function shareUrl(token: string, origin: string) {
  return `${origin}/p/${token}`;
}

export function loadDocument(id: number, user?: User, origin = ''): DocumentFull {
  const r = get<Record<string, any>>(
    `SELECT d.*, sp.name AS salesperson_name, cb.name AS created_by_name FROM documents d
     LEFT JOIN users sp ON sp.id = d.salesperson_id LEFT JOIN users cb ON cb.id = d.created_by WHERE d.id = ?`, [id]);
  if (!r) throw notFound('Document not found');
  const today = todayISO();
  const items = all('SELECT * FROM document_items WHERE document_id = ? ORDER BY position, id', [id]).map(rowToItem);
  const client = json<ClientSnapshot>(r.client, { name: '' });
  const payload = {
    items, additionalDiscountType: r.additional_discount_type, additionalDiscountValue: r.additional_discount_value,
    charges: json(r.charges, []), taxMode: r.tax_mode, advanceAmount: r.advance_amount, roundOff: !!r.round_off,
    placeOfSupplyCode: r.place_of_supply_code, client,
  };
  const { treatment, totals } = computeDocument(payload as any, getSettings());
  const payments = all(
    `SELECT p.*, u.name AS user_name FROM payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.document_id = ? ORDER BY p.date, p.id`, [id],
  ).map((p) => ({ id: p.id, date: p.date, amount: p.amount, method: p.method, reference: p.reference, note: p.note, createdBy: p.user_name, createdAt: p.created_at }));
  const paymentsTotal = Math.round(payments.reduce((a, p) => a + p.amount, 0) * 100) / 100;
  const src = r.source_document_id
    ? get<Record<string, any>>('SELECT id, number, issue_date, status FROM documents WHERE id = ?', [r.source_document_id]) : undefined;
  const derived = all('SELECT id, number, status, type, valid_until, due_date, created_at FROM documents WHERE source_document_id = ? ORDER BY id', [id])
    .map((d) => ({ id: d.id, number: d.number, status: d.status, displayStatus: displayStatus(d.type, d.status, { validUntil: d.valid_until, dueDate: d.due_date }, today), createdAt: d.created_at }));
  const events = all(
    `SELECT e.*, u.name AS user_name FROM document_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.document_id = ? ORDER BY e.id DESC`, [id],
  ).map((e) => ({ id: e.id, type: e.type, message: e.message, user: e.user_name, createdAt: e.created_at }));
  const shareLinks: ShareLink[] = all(
    `SELECT s.*, u.name AS user_name FROM share_links s LEFT JOIN users u ON u.id = s.created_by WHERE s.document_id = ? ORDER BY s.id DESC`, [id],
  ).map((s) => ({
    id: s.id, token: s.token, url: shareUrl(s.token, origin), createdAt: s.created_at, expiresAt: s.expires_at, revokedAt: s.revoked_at,
    viewCount: s.view_count, lastViewedAt: s.last_viewed_at, createdBy: s.user_name,
  }));

  return {
    id: r.id,
    type: r.type,
    number: r.number,
    status: r.status,
    displayStatus: displayStatus(r.type, r.status, { validUntil: r.valid_until, dueDate: r.due_date }, today),
    clientId: r.client_id,
    client,
    issueDate: r.issue_date,
    validUntil: r.valid_until,
    dueDate: r.due_date,
    reference: r.reference,
    placeOfSupply: r.place_of_supply,
    placeOfSupplyCode: r.place_of_supply_code,
    taxMode: r.tax_mode,
    currency: r.currency,
    additionalDiscountType: r.additional_discount_type,
    additionalDiscountValue: r.additional_discount_value,
    charges: json(r.charges, []),
    advanceAmount: r.advance_amount,
    roundOff: !!r.round_off,
    paymentTerms: r.payment_terms,
    deliveryTerms: r.delivery_terms,
    notes: r.notes,
    terms: r.terms,
    internalNotes: r.internal_notes,
    showShowcase: !!r.show_showcase,
    showBank: !!r.show_bank,
    salespersonId: r.salesperson_id,
    items,
    totals,
    treatment,
    amountPaid: r.amount_paid,
    paymentsTotal,
    balanceDue: Math.round((totals.grandTotal - r.advance_amount - paymentsTotal) * 100) / 100,
    salesperson: r.salesperson_name,
    createdBy: r.created_by_name,
    sourceDocument: src ? { id: src.id, number: src.number, issueDate: src.issue_date, status: src.status } : null,
    derivedDocuments: derived,
    payments,
    events,
    shareLinks,
    sentAt: r.sent_at,
    approvedAt: r.approved_at,
    convertedAt: r.converted_at,
    issuedAt: r.issued_at,
    cancelledAt: r.cancelled_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    editable: isEditable(r as any, user),
  };
}

/* ------------------------------------------------------------------ write */

export function createDocument(type: DocType, payload: DocPayloadInput, user: User): number {
  if (!payload.items.length) throw badRequest('Add at least one product before saving');
  return tx(() => {
    const snapshot = clientSnapshot(payload.clientId);
    const number = type === 'proforma' ? nextNumber('proforma', payload.issueDate) : null;
    const id = run(
      `INSERT INTO documents (type, number, status, client_id, issue_date, salesperson_id, created_by) VALUES (?, ?, 'draft', ?, ?, ?, ?)`,
      [type, number, payload.clientId, payload.issueDate, payload.salespersonId ?? user.id, user.id],
    ).id;
    writeDocumentFields(id, { ...payload, salespersonId: payload.salespersonId ?? user.id }, snapshot);
    logEvent(id, 'created', `${docLabel(type)}${number ? ' ' + number : ''} created`, user.id);
    return id;
  });
}

export function updateDocument(id: number, payload: DocPayloadInput, user: User) {
  if (!payload.items.length) throw badRequest('A document needs at least one product');
  tx(() => {
    const d = get<Record<string, any>>('SELECT id, type, status, number FROM documents WHERE id = ?', [id]);
    if (!d) throw notFound('Document not found');
    if (!isEditable(d as any, user)) {
      throw forbidden(d.type === 'proforma'
        ? 'This Proforma Invoice has been converted and is locked. Duplicate it to make a revised quotation.'
        : 'Issued invoices are locked. Ask an administrator to make changes.');
    }
    writeDocumentFields(id, payload, clientSnapshot(payload.clientId));
    logEvent(id, 'edited', d.type === 'invoice' && d.status !== 'draft' ? 'Issued invoice edited by administrator' : 'Document updated', user.id);
  });
}

const PROFORMA_MANUAL: DocStatus[] = ['draft', 'sent', 'approved', 'rejected'];

export function setStatus(id: number, status: string, user: User, note?: string | null) {
  tx(() => {
    const d = get<Record<string, any>>('SELECT * FROM documents WHERE id = ?', [id]);
    if (!d) throw notFound('Document not found');
    if (d.type === 'proforma') {
      if (d.status === 'converted') throw conflict('This Proforma Invoice is already converted to a Final Invoice');
      if (!PROFORMA_MANUAL.includes(status as DocStatus)) throw badRequest('That status cannot be set by hand');
      const stamp = ({ sent: 'sent_at', approved: 'approved_at', rejected: 'rejected_at' } as Record<string, string>)[status];
      run(`UPDATE documents SET status = ?, ${stamp ? `${stamp} = datetime('now'),` : ''} updated_at = datetime('now') WHERE id = ?`, [status, id]);
    } else {
      if (status === 'cancelled') {
        if (d.status === 'draft') throw badRequest('Delete a draft invoice instead of cancelling it');
        run(`UPDATE documents SET status = 'cancelled', cancelled_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`, [id]);
      } else if (status === 'reinstate') {
        if (user.role !== 'admin') throw forbidden('Only an administrator can reinstate a cancelled invoice');
        if (d.status !== 'cancelled') throw badRequest('Only cancelled invoices can be reinstated');
        run(`UPDATE documents SET status = 'issued', cancelled_at = NULL, updated_at = datetime('now') WHERE id = ?`, [id]);
        refreshAmountPaid(id);
      } else {
        throw badRequest('Invoice status follows payments automatically');
      }
    }
    const label = status === 'reinstate' ? 'Reinstated' : status.charAt(0).toUpperCase() + status.slice(1);
    logEvent(id, 'status', `Marked as ${label}${note ? ` — ${note}` : ''}`, user.id);
  });
}

/**
 * One-click conversion: copies EVERYTHING from the PI into a new Final Invoice
 * (draft, so final adjustments are possible before issuing). The PI itself is
 * never modified apart from its status → Converted.
 */
export function convertToInvoice(id: number, user: User, opts: { markApproved?: boolean } = {}): number {
  return tx(() => {
    const pi = get<Record<string, any>>('SELECT * FROM documents WHERE id = ?', [id]);
    if (!pi) throw notFound('Proforma Invoice not found');
    if (pi.type !== 'proforma') throw badRequest('Only a Proforma Invoice can be converted');
    const existing = get<Record<string, any>>(`SELECT id, number FROM documents WHERE source_document_id = ? AND status <> 'cancelled' ORDER BY id DESC LIMIT 1`, [id]);
    if (existing) throw conflict(`Already converted${existing.number ? ` to ${existing.number}` : ''}`, { invoiceId: existing.id });
    if (pi.status !== 'approved' && pi.status !== 'converted') {
      if (!opts.markApproved) throw conflict('This Proforma Invoice is not marked as approved yet', { needsApproval: true });
      run(`UPDATE documents SET status = 'approved', approved_at = datetime('now') WHERE id = ?`, [id]);
      logEvent(id, 'status', 'Marked as Approved', user.id);
    }
    const s = getSettings();
    const today = todayISO();
    const cols = `client_id, client, reference, place_of_supply, place_of_supply_code, tax_mode, treatment, currency,
      additional_discount_type, additional_discount_value, charges, advance_amount, round_off, payment_terms, delivery_terms,
      notes, terms, internal_notes, show_bank, totals, subtotal, taxable_total, tax_total, grand_total, salesperson_id`;
    const invId = run(
      `INSERT INTO documents (type, number, status, issue_date, due_date, show_showcase, source_document_id, created_by, ${cols})
       SELECT 'invoice', NULL, 'draft', :today, :due, 0, id, :uid, ${cols} FROM documents WHERE id = :id`,
      { id, today, due: s.defaults.invoiceDueDays > 0 ? addDaysISO(today, s.defaults.invoiceDueDays) : null, uid: user.id },
    ).id;
    // invoice-specific terms/notes replace the PI's only when the PI had none and defaults exist
    if (!pi.terms && s.defaults.invoiceTerms) run('UPDATE documents SET terms = ? WHERE id = ?', [s.defaults.invoiceTerms, invId]);
    if (!pi.notes && s.defaults.invoiceNotes) run('UPDATE documents SET notes = ? WHERE id = ?', [s.defaults.invoiceNotes, invId]);
    run(
      `INSERT INTO document_items (document_id, position, product_id, is_custom, name, code, collection, image_id, image_thumb, image_swatch,
         image_print, size, thickness, finish, hsn_code, quantity, unit, slabs, rate, discount_type, discount_value, tax_rate, note,
         gross, discount, net, taxable, tax, total)
       SELECT :inv, position, product_id, is_custom, name, code, collection, image_id, image_thumb, image_swatch, image_print, size,
         thickness, finish, hsn_code, quantity, unit, slabs, rate, discount_type, discount_value, tax_rate, note, gross, discount, net,
         taxable, tax, total
       FROM document_items WHERE document_id = :id ORDER BY position, id`,
      { inv: invId, id },
    );
    refreshAmountPaid(invId);
    run(`UPDATE documents SET status = 'converted', converted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`, [id]);
    logEvent(id, 'converted', 'Converted to Final Invoice (draft created)', user.id);
    logEvent(invId, 'created', `Final Invoice created from Proforma Invoice ${pi.number}`, user.id);
    return invId;
  });
}

export function issueInvoice(id: number, user: User, issueDate?: string | null): string {
  return tx(() => {
    const d = get<Record<string, any>>('SELECT * FROM documents WHERE id = ?', [id]);
    if (!d) throw notFound('Invoice not found');
    if (d.type !== 'invoice') throw badRequest('Only Final Invoices are issued');
    if (d.status !== 'draft') throw conflict('This invoice has already been issued');
    const count = get<{ n: number }>('SELECT COUNT(*) AS n FROM document_items WHERE document_id = ?', [id])!.n;
    if (!count) throw badRequest('Add at least one product before issuing');
    const date = issueDate || d.issue_date || todayISO();
    const number = nextNumber('invoice', date);
    let due = d.due_date;
    const s = getSettings();
    if (!due && s.defaults.invoiceDueDays > 0) due = addDaysISO(date, s.defaults.invoiceDueDays);
    run(
      `UPDATE documents SET number = ?, status = 'issued', issue_date = ?, due_date = ?, issued_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
      [number, date, due, id],
    );
    refreshAmountPaid(id);
    logEvent(id, 'issued', `Final Invoice ${number} issued`, user.id);
    if (d.source_document_id) logEvent(d.source_document_id, 'converted', `Final Invoice ${number} issued`, user.id);
    return number;
  });
}

export function duplicateDocument(id: number, user: User): number {
  const src = loadDocument(id, user);
  const s = getSettings();
  const today = todayISO();
  return createDocument('proforma', {
    ...src,
    clientId: src.clientId!,
    issueDate: today,
    validUntil: addDaysISO(today, s.defaults.proformaValidityDays),
    dueDate: null,
    showShowcase: src.type === 'proforma' ? src.showShowcase : s.defaults.showShowcase,
    salespersonId: user.id,
    items: src.items.map((i) => ({ ...i, slabs: i.slabs ?? null })),
  } as DocPayloadInput, user);
}

export function deleteDocument(id: number, user: User) {
  tx(() => {
    const d = get<Record<string, any>>('SELECT * FROM documents WHERE id = ?', [id]);
    if (!d) throw notFound('Document not found');
    const allowed = d.status === 'draft' || (user.role === 'admin' && d.type === 'proforma' && d.status !== 'converted');
    if (!allowed) throw forbidden(d.type === 'invoice' ? 'Issued invoices cannot be deleted — cancel the invoice instead' : 'Only draft Proforma Invoices can be deleted');
    run('DELETE FROM documents WHERE id = ?', [id]);
    if (d.source_document_id) {
      const others = get<{ n: number }>(`SELECT COUNT(*) AS n FROM documents WHERE source_document_id = ? AND status <> 'cancelled'`, [d.source_document_id])!.n;
      if (!others) {
        run(`UPDATE documents SET status = 'approved', converted_at = NULL WHERE id = ? AND status = 'converted'`, [d.source_document_id]);
        logEvent(d.source_document_id, 'status', 'Draft Final Invoice deleted — Proforma Invoice back to Approved', user.id);
      }
    }
  });
}

export function addPayment(id: number, p: { date: string; amount: number; method: string | null; reference: string | null; note: string | null }, user: User) {
  tx(() => {
    const d = get<Record<string, any>>('SELECT * FROM documents WHERE id = ?', [id]);
    if (!d) throw notFound('Document not found');
    if (d.type !== 'invoice') throw badRequest('Payments are recorded against Final Invoices. Use "Advance received" on a Proforma Invoice.');
    if (d.status === 'draft') throw badRequest('Issue the invoice before recording payments');
    if (d.status === 'cancelled') throw badRequest('This invoice is cancelled');
    run('INSERT INTO payments (document_id, date, amount, method, reference, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, p.date, p.amount, p.method, p.reference, p.note, user.id]);
    refreshAmountPaid(id);
    logEvent(id, 'payment', `Payment of ${formatMoney(p.amount, d.currency)} recorded${p.method ? ` (${p.method})` : ''}`, user.id);
  });
}

export function deletePayment(id: number, paymentId: number, user: User) {
  tx(() => {
    const p = get<Record<string, any>>('SELECT p.*, d.currency FROM payments p JOIN documents d ON d.id = p.document_id WHERE p.id = ? AND p.document_id = ?', [paymentId, id]);
    if (!p) throw notFound('Payment not found');
    run('DELETE FROM payments WHERE id = ?', [paymentId]);
    refreshAmountPaid(id);
    logEvent(id, 'payment', `Payment of ${formatMoney(p.amount, p.currency)} dated ${p.date} removed`, user.id);
  });
}

/* ------------------------------------------------------------------ sharing */

export function createShareLink(id: number, user: User, days: number | null): ShareLink {
  const d = get('SELECT id, status, type FROM documents WHERE id = ?', [id]);
  if (!d) throw notFound('Document not found');
  const token = crypto.randomBytes(24).toString('base64url');
  const r = run(
    `INSERT INTO share_links (document_id, token, created_by, expires_at) VALUES (?, ?, ?, ${days ? `datetime('now', '+${Math.min(365, Math.max(1, Math.floor(days)))} days')` : 'NULL'})`,
    [id, token, user.id],
  );
  logEvent(id, 'shared', `Client link created${days ? ` (valid ${days} days)` : ''}`, user.id);
  const s = get<Record<string, any>>('SELECT * FROM share_links WHERE id = ?', [r.id])!;
  return { id: s.id, token, url: '', createdAt: s.created_at, expiresAt: s.expires_at, revokedAt: null, viewCount: 0, lastViewedAt: null };
}

export function revokeShareLink(id: number, linkId: number, user: User) {
  const r = run(`UPDATE share_links SET revoked_at = datetime('now') WHERE id = ? AND document_id = ? AND revoked_at IS NULL`, [linkId, id]);
  if (!r.changes) throw notFound('Link not found or already revoked');
  logEvent(id, 'shared', 'Client link revoked', user.id);
}

/** Resolves a public token; records the view and moves Sent → Viewed. */
export function documentIdForToken(token: string, countView: boolean): number {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw notFound('This link is not valid');
  const s = get<Record<string, any>>('SELECT * FROM share_links WHERE token = ?', [token]);
  if (!s || s.revoked_at) throw notFound('This link is no longer active. Please ask Artizia for a new one.');
  if (s.expires_at && Date.parse(String(s.expires_at).replace(' ', 'T') + 'Z') < Date.now()) throw notFound('This link has expired. Please ask Artizia for a new one.');
  if (countView) {
    run(`UPDATE share_links SET view_count = view_count + 1, last_viewed_at = datetime('now') WHERE id = ?`, [s.id]);
    const d = get<Record<string, any>>('SELECT id, status, type FROM documents WHERE id = ?', [s.document_id]);
    if (d && d.type === 'proforma' && d.status === 'sent') {
      run(`UPDATE documents SET status = 'viewed' WHERE id = ?`, [d.id]);
      logEvent(d.id, 'viewed', 'Opened by the client (share link)', null);
    } else if (d && s.view_count === 0) {
      logEvent(d.id, 'viewed', 'Opened by the client (share link)', null);
    }
  }
  return s.document_id;
}

/* ------------------------------------------------------------------ render model */

/** Client-safe model for the HTML preview, PDF and public page (no internal notes, events, payments). */
export function buildRenderModel(doc: DocumentFull): RenderModel {
  const s = getSettings();
  const { internalNotes: _i, events: _e, shareLinks: _s, payments: _p, createdBy: _c, ...safe } = doc;
  const seen = new Set<number>();
  const showcase: RenderModel['showcase'] = [];
  for (const it of doc.items) {
    if (!it.productId || seen.has(it.productId)) continue;
    seen.add(it.productId);
    const p = get<Record<string, any>>('SELECT description, visualizer_url, view360_url FROM products WHERE id = ?', [it.productId]);
    showcase.push({
      productId: it.productId, name: it.name, code: it.code, collection: it.collection, finish: it.finish, thickness: it.thickness,
      slab: it.imagePrint, closeup: it.imageSwatch, description: p?.description ?? null,
      tileUrl: tileLink({ visualizerUrl: p?.visualizer_url, view360Url: p?.view360_url }),
    });
  }
  return { doc: safe as RenderModel['doc'], company: s.company, bank: s.bank, units: s.units, showcase };
}
