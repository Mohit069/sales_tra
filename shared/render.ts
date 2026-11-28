/**
 * Content of a rendered document (labels, rows, lines), shared by the HTML
 * preview and the PDF so both always print exactly the same text.
 */
import { formatDate, formatMoney, formatNumber } from './format';
import { amountInWords } from './words';
import { unitLabel } from './units';
import type { ClientSnapshot, DocItem, RenderModel } from './types';
import type { LineResult } from './calc';

export function documentTitle(m: RenderModel): string {
  const c = m.company;
  if (m.doc.type === 'proforma') return c.proformaTitle || 'Proforma Invoice';
  return c.invoiceTitle || 'Invoice';
}

export function documentNumber(m: RenderModel): string {
  return m.doc.number || 'DRAFT';
}

export interface MetaCell { label: string; value: string }

export function headerMeta(m: RenderModel): MetaCell[] {
  const d = m.doc;
  const cells: MetaCell[] = [
    { label: d.type === 'proforma' ? 'PI No.' : 'Invoice No.', value: documentNumber(m) },
    { label: 'Date', value: formatDate(d.issueDate) },
  ];
  if (d.type === 'proforma' && d.validUntil) cells.push({ label: 'Valid until', value: formatDate(d.validUntil) });
  if (d.type === 'invoice' && d.dueDate) cells.push({ label: 'Due date', value: formatDate(d.dueDate) });
  return cells;
}

export function detailMeta(m: RenderModel): MetaCell[] {
  const d = m.doc;
  const cells: MetaCell[] = [];
  if (d.reference) cells.push({ label: 'Reference / Project', value: d.reference });
  if (d.type === 'invoice' && d.sourceDocument?.number) {
    cells.push({ label: 'Against Proforma', value: `${d.sourceDocument.number} · ${formatDate(d.sourceDocument.issueDate)}` });
  }
  const pos = d.placeOfSupply ? `${d.placeOfSupply}${d.placeOfSupplyCode ? ` (${d.placeOfSupplyCode})` : ''}` : '';
  if (pos) cells.push({ label: 'Place of supply', value: pos });
  cells.push({
    label: 'GST',
    value: d.treatment === 'intra' ? 'CGST + SGST' : d.treatment === 'inter' ? 'IGST' : 'Not applicable',
  });
  if (d.salesperson) cells.push({ label: 'Prepared by', value: d.salesperson });
  return cells;
}

export function partyLines(c: ClientSnapshot | null | undefined, which: 'billing' | 'shipping'): string[] {
  if (!c) return [];
  const addr = which === 'billing' ? c.billingAddress : c.shippingAddress || c.billingAddress;
  const lines: string[] = [];
  if (which === 'billing' && c.contactPerson) lines.push(`Attn: ${c.contactPerson}`);
  if (addr) lines.push(...addr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  const st = [c.state, c.stateCode ? `Code ${c.stateCode}` : null].filter(Boolean).join(' · ');
  if (st && !(addr || '').toLowerCase().includes((c.state || '').toLowerCase())) lines.push(st);
  else if (c.stateCode && which === 'billing') lines.push(`State code ${c.stateCode}`);
  if (c.country && c.country.toLowerCase() !== 'india') lines.push(c.country);
  return lines;
}

export function partyContact(c: ClientSnapshot | null | undefined): string[] {
  if (!c) return [];
  const out: string[] = [];
  if (c.phone) out.push(c.phone);
  if (c.email) out.push(c.email);
  return out;
}

export function companyLines(m: RenderModel): string[] {
  const c = m.company;
  const lines = (c.address || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines;
}

export function companyContact(m: RenderModel): string[] {
  const c = m.company;
  return [c.phone, c.email, c.website].filter(Boolean) as string[];
}

/* ---------- live tile view (QR codes) ---------- */

/** productId → live tile-view link, for the products in the document that have one. */
export function tileLinks(m: RenderModel): Map<number, string> {
  const out = new Map<number, string>();
  for (const p of m.showcase) if (p.tileUrl && /^https?:\/\//i.test(p.tileUrl)) out.set(p.productId, p.tileUrl);
  return out;
}

/* ---------- table cells ---------- */

export function qtyText(it: DocItem, m: RenderModel): { main: string; sub: string | null } {
  const main = `${formatNumber(it.quantity, 3)} ${unitLabel(it.unit, m.units)}`;
  let sub: string | null = null;
  if (it.slabs && it.unit !== 'slab') sub = `${formatNumber(it.slabs, 2)} slab${it.slabs === 1 ? '' : 's'}`;
  return { main, sub };
}

export function discountText(it: DocItem, line: LineResult | undefined, currency: string): string {
  if (!it.discountValue || !line || line.discount <= 0) return '—';
  if (it.discountType === 'percent') return `${formatNumber(it.discountValue, 2)}%`;
  return formatMoney(line.discount, currency, { symbol: false });
}

export function productSubline(it: DocItem): string {
  return [it.collection ? `${it.collection}` : null, it.finish].filter(Boolean).join(' · ');
}

export const money = (v: number, currency: string, symbol = true) => formatMoney(v, currency, { symbol });

/* ---------- totals ---------- */

export interface TotalRow { label: string; value: string; kind: 'normal' | 'muted' | 'sub' | 'grand' | 'balance' }

export function totalRows(m: RenderModel): TotalRow[] {
  const d = m.doc;
  const t = d.totals;
  const cur = d.currency;
  const rows: TotalRow[] = [];
  const hasLineDiscount = t.lineDiscountTotal > 0;
  if (hasLineDiscount) {
    rows.push({ label: 'Gross amount', value: money(t.grossTotal, cur), kind: 'muted' });
    rows.push({ label: 'Less: Item discounts', value: `− ${money(t.lineDiscountTotal, cur)}`, kind: 'muted' });
  }
  rows.push({ label: 'Subtotal', value: money(t.subtotal, cur), kind: 'normal' });
  if (t.additionalDiscount > 0) {
    const pct = d.additionalDiscountType === 'percent' ? ` (${formatNumber(d.additionalDiscountValue, 2)}%)` : '';
    rows.push({ label: `Less: Additional discount${pct}`, value: `− ${money(t.additionalDiscount, cur)}`, kind: 'normal' });
  }
  for (const c of t.charges.filter((c) => c.taxable && c.amount > 0)) rows.push({ label: c.label, value: money(c.amount, cur), kind: 'normal' });
  rows.push({ label: 'Taxable value', value: money(t.taxableTotal, cur), kind: 'sub' });
  if (d.treatment !== 'none') {
    for (const g of t.taxGroups) {
      if (g.tax <= 0) continue;
      if (d.treatment === 'intra') {
        rows.push({ label: `CGST @ ${formatNumber(g.rate / 2, 2)}%`, value: money(g.cgst, cur), kind: 'normal' });
        rows.push({ label: `SGST @ ${formatNumber(g.rate / 2, 2)}%`, value: money(g.sgst, cur), kind: 'normal' });
      } else {
        rows.push({ label: `IGST @ ${formatNumber(g.rate, 2)}%`, value: money(g.igst, cur), kind: 'normal' });
      }
    }
  }
  for (const c of t.charges.filter((c) => !c.taxable && c.amount > 0)) rows.push({ label: c.label, value: money(c.amount, cur), kind: 'normal' });
  if (Math.abs(t.roundOff) >= 0.005) rows.push({ label: 'Round off', value: `${t.roundOff > 0 ? '+' : '−'} ${money(Math.abs(t.roundOff), cur)}`, kind: 'muted' });
  rows.push({ label: 'Grand Total', value: money(t.grandTotal, cur), kind: 'grand' });

  if (d.type === 'invoice' && d.status !== 'draft') {
    if (d.amountPaid > 0) {
      rows.push({ label: 'Amount received', value: `− ${money(d.amountPaid, cur)}`, kind: 'normal' });
      rows.push({ label: 'Balance due', value: money(Math.max(0, d.balanceDue), cur), kind: 'balance' });
    }
  } else if (t.advance > 0) {
    rows.push({ label: 'Less: Advance received', value: `− ${money(t.advance, cur)}`, kind: 'normal' });
    rows.push({ label: 'Balance payable', value: money(t.balance, cur), kind: 'balance' });
  }
  return rows;
}

export function totalInWords(m: RenderModel): string {
  return amountInWords(m.doc.totals.grandTotal, m.doc.currency);
}

export function bankLines(m: RenderModel): MetaCell[] {
  const b = m.bank;
  const rows: MetaCell[] = [];
  if (b.accountName) rows.push({ label: 'Account name', value: b.accountName });
  if (b.bankName) rows.push({ label: 'Bank', value: b.bankName });
  if (b.accountNumber) rows.push({ label: 'Account no.', value: b.accountNumber });
  if (b.ifsc) rows.push({ label: 'IFSC', value: b.ifsc });
  if (b.branch) rows.push({ label: 'Branch', value: b.branch });
  if (b.swift) rows.push({ label: 'SWIFT', value: b.swift });
  if (b.upi) rows.push({ label: 'UPI', value: b.upi });
  return rows;
}

/** Short terms shown beside the totals (left column), so short documents stay on one page. */
export function summaryBlocks(m: RenderModel): { title: string; text: string }[] {
  const d = m.doc;
  const out: { title: string; text: string }[] = [];
  if (d.paymentTerms) out.push({ title: 'Payment terms', text: d.paymentTerms });
  if (d.deliveryTerms) out.push({ title: 'Delivery terms', text: d.deliveryTerms });
  return out;
}

/** Longer text printed below the totals. */
export function textBlocks(m: RenderModel): { title: string; text: string }[] {
  return m.doc.notes ? [{ title: 'Notes', text: m.doc.notes }] : [];
}

export function showTaxSummary(m: RenderModel): boolean {
  return m.doc.type === 'invoice' && m.doc.treatment !== 'none' && m.doc.totals.taxGroups.some((g) => g.tax > 0);
}

export function signatoryCompany(m: RenderModel): string {
  return m.company.legalName || m.company.displayName || 'Artizia';
}
