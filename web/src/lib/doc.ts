import { computeDocument } from '@shared/docmodel';
import { addDaysISO, todayISO } from '@shared/format';
import { displayStatus } from '@shared/status';
import { round, slabArea } from '@shared/units';
import { tileLink } from '@shared/qr';
import type { Client, ClientSnapshot, DocItem, DocPayload, DocStatus, DocType, DocumentFull, Product, RenderModel, Settings, User } from '@shared/types';

export interface EditorDoc extends DocPayload {
  id: number | null;
  type: DocType;
  number: string | null;
  status: DocStatus;
  sourceDocument: DocumentFull['sourceDocument'];
}

export function snapshotOf(c: Client): ClientSnapshot {
  return {
    name: c.name, contactPerson: c.contactPerson, phone: c.phone, email: c.email, billingAddress: c.billingAddress,
    shippingAddress: c.shippingSame ? c.billingAddress : c.shippingAddress, gstin: c.gstin, state: c.state, stateCode: c.stateCode, country: c.country,
  };
}

export function itemFromProduct(p: Product, s: Settings): DocItem {
  const close = p.images.find((i) => i.role === 'closeup') ?? p.images[0];
  const slab = p.images.find((i) => i.role === 'slab') ?? p.images[0];
  const unit = p.defaultUnit || s.defaults.unit || 'sqft';
  const area = slabArea(p.slabSize, unit);
  return {
    productId: p.id,
    isCustom: false,
    name: p.name,
    code: p.code,
    collection: p.collection,
    imageId: close?.id ?? null,
    imageThumb: close?.thumb ?? null,
    imageSwatch: close?.swatch ?? null,
    imagePrint: slab?.print ?? null,
    size: p.slabSize,
    thickness: p.thicknesses[0] ?? null,
    finish: p.finishes[0] ?? null,
    hsnCode: p.hsnCode || s.tax.defaultHsn || null,
    quantity: area ? round(area, 2) : 1,
    unit,
    slabs: area ? 1 : null,
    rate: p.defaultPrice ?? 0,
    discountType: 'percent',
    discountValue: 0,
    taxRate: s.tax.defaultRate,
    note: null,
  };
}

export function customItem(s: Settings): DocItem {
  return {
    productId: null, isCustom: true, name: '', code: null, collection: null, imageId: null, imageThumb: null, imageSwatch: null, imagePrint: null,
    size: null, thickness: null, finish: null, hsnCode: s.tax.defaultHsn || null, quantity: 1, unit: 'nos', slabs: null, rate: 0,
    discountType: 'percent', discountValue: 0, taxRate: s.tax.defaultRate, note: null,
  };
}

export function newDoc(type: DocType, s: Settings, me: User | null | undefined): EditorDoc {
  const today = todayISO();
  return {
    id: null, type, number: null, status: 'draft', sourceDocument: null,
    clientId: null,
    client: { name: '' },
    issueDate: today,
    validUntil: type === 'proforma' ? addDaysISO(today, s.defaults.proformaValidityDays || 15) : null,
    dueDate: type === 'invoice' && s.defaults.invoiceDueDays > 0 ? addDaysISO(today, s.defaults.invoiceDueDays) : null,
    reference: null,
    placeOfSupply: null,
    placeOfSupplyCode: null,
    taxMode: 'auto',
    currency: s.defaults.currency || 'INR',
    additionalDiscountType: 'percent',
    additionalDiscountValue: 0,
    charges: [],
    advanceAmount: 0,
    roundOff: s.tax.roundOff,
    paymentTerms: s.defaults.paymentTerms || null,
    deliveryTerms: s.defaults.deliveryTerms || null,
    notes: (type === 'proforma' ? s.defaults.proformaNotes : s.defaults.invoiceNotes) || null,
    terms: (type === 'proforma' ? s.defaults.proformaTerms : s.defaults.invoiceTerms) || null,
    internalNotes: null,
    showShowcase: type === 'proforma' ? s.defaults.showShowcase : false,
    showBank: s.defaults.showBank,
    salespersonId: me?.id ?? null,
    items: [],
  };
}

export function fromFull(d: DocumentFull): EditorDoc {
  return {
    id: d.id, type: d.type, number: d.number, status: d.status, sourceDocument: d.sourceDocument,
    clientId: d.clientId, client: d.client, issueDate: d.issueDate, validUntil: d.validUntil, dueDate: d.dueDate, reference: d.reference,
    placeOfSupply: d.placeOfSupply, placeOfSupplyCode: d.placeOfSupplyCode, taxMode: d.taxMode, currency: d.currency,
    additionalDiscountType: d.additionalDiscountType, additionalDiscountValue: d.additionalDiscountValue, charges: d.charges,
    advanceAmount: d.advanceAmount, roundOff: d.roundOff, paymentTerms: d.paymentTerms, deliveryTerms: d.deliveryTerms, notes: d.notes,
    terms: d.terms, internalNotes: d.internalNotes, showShowcase: d.showShowcase, showBank: d.showBank, salespersonId: d.salespersonId,
    items: d.items,
  };
}

export function toPayload(d: EditorDoc) {
  const { id: _id, number: _n, status: _s, sourceDocument: _sd, ...rest } = d;
  return {
    ...rest,
    type: d.type,
    items: d.items.map((i) => ({ ...i, quantity: i.quantity ?? 0, rate: i.rate ?? 0, discountValue: i.discountValue ?? 0, taxRate: i.taxRate ?? 0 })),
    charges: d.charges.filter((c) => c.label.trim() || c.amount),
  };
}

/** Place of supply defaults to the client's state (same rule as the server). */
export function effective(d: EditorDoc): EditorDoc {
  return { ...d, placeOfSupply: d.placeOfSupply ?? d.client.state ?? null, placeOfSupplyCode: d.placeOfSupplyCode ?? d.client.stateCode ?? null };
}

export function computeEditor(d: EditorDoc, s: Settings) {
  return computeDocument(effective(d), s);
}

/** Render model for the live preview — same structure the server sends to the PDF. */
export function editorRenderModel(d: EditorDoc, s: Settings, products: Product[] | undefined, users: User[] | undefined): RenderModel {
  const e = effective(d);
  const { treatment, totals } = computeDocument(e, s);
  const seen = new Set<number>();
  const showcase: RenderModel['showcase'] = [];
  for (const it of d.items) {
    if (!it.productId || seen.has(it.productId)) continue;
    seen.add(it.productId);
    const p = products?.find((x) => x.id === it.productId);
    showcase.push({ productId: it.productId, name: it.name, code: it.code, collection: it.collection, finish: it.finish, thickness: it.thickness, slab: it.imagePrint, closeup: it.imageSwatch, description: p?.description ?? null, tileUrl: tileLink(p) });
  }
  const today = todayISO();
  return {
    company: s.company,
    bank: s.bank,
    units: s.units,
    showcase,
    doc: {
      ...e,
      id: d.id ?? 0,
      number: d.number,
      status: d.status,
      displayStatus: displayStatus(d.type, d.status, { validUntil: d.validUntil, dueDate: d.dueDate }, today),
      totals,
      treatment,
      amountPaid: d.advanceAmount,
      paymentsTotal: 0,
      balanceDue: totals.balance,
      salesperson: users?.find((u) => u.id === d.salespersonId)?.name ?? null,
      derivedDocuments: [],
      sentAt: null, approvedAt: null, convertedAt: null, issuedAt: null, cancelledAt: null, createdAt: '', updatedAt: '',
      editable: true,
    } as unknown as RenderModel['doc'],
  };
}
