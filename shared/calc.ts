/**
 * Invoice calculation engine — used by the browser (instant totals while
 * editing) and by the server (authoritative totals saved with the document
 * and printed on the PDF). Same code on both sides, so they always agree.
 *
 * All arithmetic is done in integer paise (1/100 of the currency unit) to
 * avoid floating-point drift; results are returned in currency units.
 *
 * Order of operations (GST-compliant):
 *   gross            = qty × rate
 *   − line discount  (percent of gross, or a fixed amount)
 *   = line amount (net)                          → summed into Subtotal
 *   − additional discount (document level, allocated pro-rata to lines)
 *   = taxable value per line
 *   + taxable charges (freight etc., each with its own GST rate)
 *   = Taxable value
 *   + GST per line / charge  (CGST+SGST when intra-state, IGST when inter-state)
 *   + non-taxable charges
 *   ± round off
 *   = Grand total;  − advance  = Balance payable
 */

export type DiscountType = 'percent' | 'amount';
/** Resolved tax treatment of a document. */
export type TaxTreatment = 'intra' | 'inter' | 'none';

export interface CalcLine {
  quantity: number;
  rate: number;
  discountType: DiscountType;
  discountValue: number;
  taxRate: number;
}

export interface CalcCharge {
  label: string;
  amount: number;
  /** GST rate for this charge; null = charge is outside GST (not taxable). */
  taxRate: number | null;
}

export interface CalcInput {
  items: CalcLine[];
  additionalDiscountType: DiscountType;
  additionalDiscountValue: number;
  charges: CalcCharge[];
  treatment: TaxTreatment;
  advance: number;
  roundOff: boolean;
}

export interface LineResult {
  gross: number;
  discount: number;
  /** Line amount after line discount, before the additional discount. */
  net: number;
  /** Share of the document-level additional discount. */
  extraDiscount: number;
  taxable: number;
  taxRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
  /** taxable + tax */
  total: number;
}

export interface ChargeResult {
  label: string;
  amount: number;
  taxable: boolean;
  taxRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
}

export interface TaxGroup {
  rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
}

export interface CalcResult {
  lines: LineResult[];
  charges: ChargeResult[];
  grossTotal: number;
  lineDiscountTotal: number;
  subtotal: number;
  additionalDiscount: number;
  itemsTaxable: number;
  chargesTaxable: number;
  chargesUntaxed: number;
  taxableTotal: number;
  taxGroups: TaxGroup[];
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  taxTotal: number;
  totalBeforeRoundOff: number;
  roundOff: number;
  grandTotal: number;
  advance: number;
  balance: number;
}

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};

/** Round a (possibly fractional) paise value half-up, tolerating float noise. */
const roundP = (p: number): number => {
  const fixed = Number(p.toFixed(6));
  return fixed < 0 ? -Math.round(-fixed) : Math.round(fixed);
};
/** currency units → integer paise */
export const toPaise = (v: number): number => roundP(num(v) * 100);
/** integer paise → currency units */
const toUnits = (p: number): number => p / 100;

const pct = (basePaise: number, percent: number): number => roundP((basePaise * num(percent)) / 100);

function splitTax(taxablePaise: number, rate: number, treatment: TaxTreatment) {
  if (treatment === 'none' || rate <= 0 || taxablePaise === 0) return { cgst: 0, sgst: 0, igst: 0, tax: 0 };
  if (treatment === 'intra') {
    // CGST and SGST are each half the rate and always equal.
    const half = roundP((taxablePaise * rate) / 200);
    return { cgst: half, sgst: half, igst: 0, tax: half * 2 };
  }
  const igst = roundP((taxablePaise * rate) / 100);
  return { cgst: 0, sgst: 0, igst, tax: igst };
}

/** Distribute `total` paise across `weights` pro-rata; parts always sum to `total`. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total === 0 || sum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const parts = raw.map((r) => Math.floor(r));
  let rest = total - parts.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0 && k < order.length; k++, rest--) parts[order[k].i] += 1;
  return parts;
}

export function calculate(input: CalcInput): CalcResult {
  const treatment = input.treatment;

  // 1. Line gross, line discount, net
  const base = input.items.map((it) => {
    const qty = Math.max(0, num(it.quantity));
    const rate = Math.max(0, num(it.rate));
    const gross = roundP(qty * rate * 100);
    let discount = 0;
    if (it.discountType === 'amount') discount = Math.min(Math.max(0, toPaise(it.discountValue)), gross);
    else discount = Math.min(pct(gross, Math.min(100, Math.max(0, num(it.discountValue)))), gross);
    return { gross, discount, net: gross - discount, taxRate: Math.max(0, num(it.taxRate)) };
  });

  const grossTotal = base.reduce((a, l) => a + l.gross, 0);
  const lineDiscountTotal = base.reduce((a, l) => a + l.discount, 0);
  const subtotal = base.reduce((a, l) => a + l.net, 0);

  // 2. Additional (document-level) discount, allocated pro-rata so GST is right per rate
  let additional = 0;
  if (input.additionalDiscountType === 'amount') additional = Math.min(Math.max(0, toPaise(input.additionalDiscountValue)), subtotal);
  else additional = Math.min(pct(subtotal, Math.min(100, Math.max(0, num(input.additionalDiscountValue)))), subtotal);
  const shares = allocate(additional, base.map((l) => l.net));

  // 3. Taxable value and GST per line
  const lines: LineResult[] = base.map((l, i) => {
    const taxable = l.net - shares[i];
    const t = splitTax(taxable, l.taxRate, treatment);
    return {
      gross: toUnits(l.gross),
      discount: toUnits(l.discount),
      net: toUnits(l.net),
      extraDiscount: toUnits(shares[i]),
      taxable: toUnits(taxable),
      taxRate: l.taxRate,
      cgst: toUnits(t.cgst),
      sgst: toUnits(t.sgst),
      igst: toUnits(t.igst),
      tax: toUnits(t.tax),
      total: toUnits(taxable + t.tax),
      _p: { taxable, ...t },
    } as LineResult & { _p: { taxable: number; cgst: number; sgst: number; igst: number; tax: number } };
  });

  // 4. Charges (freight, handling …)
  const chargeP = (input.charges || [])
    .filter((c) => num(c.amount) !== 0 || (c.label || '').trim())
    .map((c) => {
      const amount = Math.max(0, toPaise(c.amount));
      const taxable = c.taxRate !== null && c.taxRate !== undefined;
      const rate = taxable ? Math.max(0, num(c.taxRate)) : 0;
      const t = taxable ? splitTax(amount, rate, treatment) : { cgst: 0, sgst: 0, igst: 0, tax: 0 };
      return { label: c.label || 'Charges', amount, taxable, rate, ...t };
    });

  // 5. Tax groups by rate
  const groups = new Map<number, { taxable: number; cgst: number; sgst: number; igst: number; tax: number }>();
  const addGroup = (rate: number, taxable: number, t: { cgst: number; sgst: number; igst: number; tax: number }) => {
    const g = groups.get(rate) || { taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 };
    g.taxable += taxable; g.cgst += t.cgst; g.sgst += t.sgst; g.igst += t.igst; g.tax += t.tax;
    groups.set(rate, g);
  };
  for (const l of lines as Array<LineResult & { _p: any }>) addGroup(l.taxRate, l._p.taxable, l._p);
  for (const c of chargeP) if (c.taxable) addGroup(c.rate, c.amount, c);

  const itemsTaxable = subtotal - additional;
  const chargesTaxable = chargeP.filter((c) => c.taxable).reduce((a, c) => a + c.amount, 0);
  const chargesUntaxed = chargeP.filter((c) => !c.taxable).reduce((a, c) => a + c.amount, 0);
  const taxableTotal = itemsTaxable + chargesTaxable;
  let cgst = 0, sgst = 0, igst = 0;
  for (const g of groups.values()) { cgst += g.cgst; sgst += g.sgst; igst += g.igst; }
  const taxTotal = cgst + sgst + igst;

  const before = taxableTotal + taxTotal + chargesUntaxed;
  const grand = input.roundOff ? roundP(before / 100) * 100 : before;
  const advance = Math.max(0, toPaise(input.advance));

  for (const l of lines as Array<LineResult & { _p?: unknown }>) delete l._p;

  return {
    lines,
    charges: chargeP.map((c) => ({
      label: c.label, amount: toUnits(c.amount), taxable: c.taxable, taxRate: c.rate,
      cgst: toUnits(c.cgst), sgst: toUnits(c.sgst), igst: toUnits(c.igst), tax: toUnits(c.tax),
    })),
    grossTotal: toUnits(grossTotal),
    lineDiscountTotal: toUnits(lineDiscountTotal),
    subtotal: toUnits(subtotal),
    additionalDiscount: toUnits(additional),
    itemsTaxable: toUnits(itemsTaxable),
    chargesTaxable: toUnits(chargesTaxable),
    chargesUntaxed: toUnits(chargesUntaxed),
    taxableTotal: toUnits(taxableTotal),
    taxGroups: [...groups.entries()]
      .filter(([, g]) => g.taxable !== 0 || g.tax !== 0)
      .sort((a, b) => a[0] - b[0])
      .map(([rate, g]) => ({
        rate, taxable: toUnits(g.taxable), cgst: toUnits(g.cgst), sgst: toUnits(g.sgst), igst: toUnits(g.igst), tax: toUnits(g.tax),
      })),
    cgstTotal: toUnits(cgst),
    sgstTotal: toUnits(sgst),
    igstTotal: toUnits(igst),
    taxTotal: toUnits(taxTotal),
    totalBeforeRoundOff: toUnits(before),
    roundOff: toUnits(grand - before),
    grandTotal: toUnits(grand),
    advance: toUnits(advance),
    balance: toUnits(grand - advance),
  };
}

/** Indian GST place-of-supply rule: same state as supplier → CGST+SGST, else IGST. */
export function resolveTreatment(
  mode: 'auto' | 'intra' | 'inter' | 'none',
  companyStateCode: string | null | undefined,
  placeOfSupplyCode: string | null | undefined,
  country?: string | null,
): TaxTreatment {
  if (mode === 'intra' || mode === 'inter' || mode === 'none') return mode;
  if (country && country.trim() && country.trim().toLowerCase() !== 'india') return 'inter';
  const a = (companyStateCode || '').trim();
  const b = (placeOfSupplyCode || '').trim();
  if (!a || !b) return 'intra';
  return a === b ? 'intra' : 'inter';
}
