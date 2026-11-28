import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocate, calculate, resolveTreatment, type CalcInput } from '../shared/calc';
import { formatDocNumber, counterKey } from '../shared/numbering';
import { DEFAULT_SETTINGS } from '../shared/defaults';
import { validateGstin, gstinChecksum } from '../shared/states';
import { amountInWords, indianWords } from '../shared/words';
import { financialYear, formatMoney, addDaysISO } from '../shared/format';
import { slabArea, parseSlabSize } from '../shared/units';
import { displayStatus } from '../shared/status';

const base = (over: Partial<CalcInput> = {}): CalcInput => ({
  items: [],
  additionalDiscountType: 'percent',
  additionalDiscountValue: 0,
  charges: [],
  treatment: 'intra',
  advance: 0,
  roundOff: false,
  ...over,
});
const line = (quantity: number, rate: number, extra: Partial<CalcInput['items'][0]> = {}) => ({
  quantity, rate, discountType: 'percent' as const, discountValue: 0, taxRate: 18, ...extra,
});

test('single line, intra-state: CGST and SGST each half of 18%', () => {
  const r = calculate(base({ items: [line(10, 1000)] }));
  assert.equal(r.subtotal, 10000);
  assert.equal(r.taxableTotal, 10000);
  assert.equal(r.cgstTotal, 900);
  assert.equal(r.sgstTotal, 900);
  assert.equal(r.igstTotal, 0);
  assert.equal(r.taxTotal, 1800);
  assert.equal(r.grandTotal, 11800);
  assert.equal(r.balance, 11800);
});

test('inter-state uses IGST only', () => {
  const r = calculate(base({ treatment: 'inter', items: [line(58.61, 450)] }));
  // 58.61 × 450 = 26374.50 ; IGST 18% = 4747.41
  assert.equal(r.subtotal, 26374.5);
  assert.equal(r.igstTotal, 4747.41);
  assert.equal(r.cgstTotal + r.sgstTotal, 0);
  assert.equal(r.grandTotal, 31121.91);
});

test('line discounts: percent and fixed amount, capped at gross', () => {
  const r = calculate(base({
    items: [
      line(2, 1000, { discountType: 'percent', discountValue: 10 }),
      line(1, 500, { discountType: 'amount', discountValue: 750 }),
    ],
  }));
  assert.equal(r.lines[0].discount, 200);
  assert.equal(r.lines[0].net, 1800);
  assert.equal(r.lines[1].discount, 500); // capped
  assert.equal(r.lines[1].net, 0);
  assert.equal(r.lineDiscountTotal, 700);
  assert.equal(r.subtotal, 1800);
});

test('additional discount is allocated pro-rata across rates and sums exactly', () => {
  const r = calculate(base({
    items: [line(1, 1000, { taxRate: 18 }), line(1, 2000, { taxRate: 5 }), line(1, 333.33, { taxRate: 18 })],
    additionalDiscountType: 'amount',
    additionalDiscountValue: 100,
  }));
  const shares = r.lines.map((l) => l.extraDiscount);
  assert.equal(Math.round(shares.reduce((a, b) => a + b, 0) * 100), 10000);
  assert.equal(r.additionalDiscount, 100);
  assert.equal(r.itemsTaxable, 3233.33);
  const g18 = r.taxGroups.find((g) => g.rate === 18)!;
  const g5 = r.taxGroups.find((g) => g.rate === 5)!;
  assert.ok(g18 && g5);
  assert.equal(Math.round((g18.taxable + g5.taxable) * 100), 323333);
  // CGST always equals SGST
  for (const g of r.taxGroups) assert.equal(g.cgst, g.sgst);
  assert.equal(r.taxTotal, Math.round((r.cgstTotal + r.sgstTotal) * 100) / 100);
});

test('percentage additional discount', () => {
  const r = calculate(base({ items: [line(10, 1000)], additionalDiscountType: 'percent', additionalDiscountValue: 5 }));
  assert.equal(r.additionalDiscount, 500);
  assert.equal(r.taxableTotal, 9500);
  assert.equal(r.taxTotal, 1710);
  assert.equal(r.grandTotal, 11210);
});

test('charges: taxable freight joins taxable value, untaxed charge added after tax', () => {
  const r = calculate(base({
    items: [line(1, 10000)],
    charges: [
      { label: 'Freight', amount: 2000, taxRate: 18 },
      { label: 'Insurance', amount: 150, taxRate: null },
    ],
  }));
  assert.equal(r.chargesTaxable, 2000);
  assert.equal(r.chargesUntaxed, 150);
  assert.equal(r.taxableTotal, 12000);
  assert.equal(r.taxTotal, 2160);
  assert.equal(r.grandTotal, 14310);
});

test('round off to nearest rupee, advance and balance', () => {
  const r = calculate(base({ items: [line(3, 333.33)], roundOff: true, advance: 500 }));
  // 999.99 + 18% (89.999→90.00 each half: 999.99*9% = 89.9991 → 90.00) = 1179.99 → 1180
  assert.equal(r.totalBeforeRoundOff, 1179.99);
  assert.equal(r.roundOff, 0.01);
  assert.equal(r.grandTotal, 1180);
  assert.equal(r.advance, 500);
  assert.equal(r.balance, 680);
});

test('no-tax treatment (export under LUT)', () => {
  const r = calculate(base({ treatment: 'none', items: [line(5, 100)], charges: [{ label: 'Freight', amount: 50, taxRate: 18 }] }));
  assert.equal(r.taxTotal, 0);
  assert.equal(r.grandTotal, 550);
});

test('floating point safety: 0.1 × 3 and fractional quantities', () => {
  const r = calculate(base({ treatment: 'none', items: [line(0.1, 3), line(1.005, 100)] }));
  assert.equal(r.lines[0].net, 0.3);
  assert.equal(r.lines[1].net, 100.5);
  assert.equal(r.subtotal, 100.8);
});

test('empty and invalid inputs never produce NaN', () => {
  const r = calculate(base({ items: [line(NaN, 10), line(-5, 10), { quantity: '' as any, rate: 'abc' as any, discountType: 'percent', discountValue: 0, taxRate: 18 }] }));
  assert.equal(r.grandTotal, 0);
  assert.ok(r.lines.every((l) => Number.isFinite(l.total)));
});

test('allocate keeps the total exact', () => {
  assert.deepEqual(allocate(10, [1, 1, 1]), [4, 3, 3]);
  assert.deepEqual(allocate(0, [5, 5]), [0, 0]);
  assert.deepEqual(allocate(7, [0, 0]), [0, 0]);
});

test('treatment resolution', () => {
  assert.equal(resolveTreatment('auto', '08', '08'), 'intra');
  assert.equal(resolveTreatment('auto', '08', '27'), 'inter');
  assert.equal(resolveTreatment('auto', '08', '', 'United Arab Emirates'), 'inter');
  assert.equal(resolveTreatment('none', '08', '08'), 'none');
  assert.equal(resolveTreatment('inter', '08', '08'), 'inter');
});

test('amount in words — Indian numbering', () => {
  assert.equal(indianWords(0), 'Zero');
  assert.equal(indianWords(105), 'One Hundred Five');
  assert.equal(indianWords(123456), 'One Lakh Twenty-Three Thousand Four Hundred Fifty-Six');
  assert.equal(indianWords(10000000), 'One Crore');
  assert.equal(indianWords(1234567890), 'One Hundred Twenty-Three Crore Forty-Five Lakh Sixty-Seven Thousand Eight Hundred Ninety');
  assert.equal(amountInWords(11800), 'Rupees Eleven Thousand Eight Hundred Only');
  assert.equal(amountInWords(31121.91), 'Rupees Thirty-One Thousand One Hundred Twenty-One and Ninety-One Paise Only');
  assert.equal(amountInWords(2500000.5, 'USD'), 'US Dollars Two Million Five Hundred Thousand and Fifty Cents Only');
});

test('document numbering and financial year', () => {
  const n = DEFAULT_SETTINGS.numbering;
  assert.equal(financialYear('2026-11-27').short, '26-27');
  assert.equal(financialYear('2027-03-31').short, '26-27');
  assert.equal(financialYear('2027-04-01').short, '27-28');
  assert.equal(formatDocNumber('PI/{FY}/{SEQ}', 7, '2026-11-27', n), 'PI/26-27/0007');
  assert.equal(formatDocNumber('AZ-{YYYY}{MM}-{SEQ}', 12, '2026-11-27', { ...n, padding: 3 }), 'AZ-202611-012');
  assert.equal(counterKey('invoice', '2027-02-01', n), 'invoice:fy2026');
  assert.equal(counterKey('invoice', '2027-04-01', n), 'invoice:fy2027');
});

test('GSTIN validation', () => {
  const body = '08AABCU9603R1Z';
  const full = body + gstinChecksum(body);
  assert.equal(validateGstin(full).ok, true);
  assert.equal(validateGstin(full).stateCode, '08');
  assert.equal(validateGstin('08AABCU9603R1ZX').ok, full.endsWith('X'));
  assert.equal(validateGstin('1234').ok, false);
  assert.equal(validateGstin('').ok, true);
  // Known valid public GSTIN examples (checksum verified)
  assert.equal(validateGstin('27AAPFU0939F1ZV').ok, true);
  assert.equal(validateGstin('29AAGCB7383J1Z4').ok, true);
});

test('formatting and units', () => {
  assert.equal(formatMoney(123456.5), '₹1,23,456.50');
  assert.equal(addDaysISO('2026-11-27', 15), '2026-12-12');
  assert.deepEqual(parseSlabSize('3300 × 1650 mm'), { lengthMm: 3300, widthMm: 1650 });
  assert.equal(Math.round(slabArea('3300 × 1650 mm', 'sqft')! * 100) / 100, 58.61);
  assert.equal(slabArea('3300 × 1650 mm', 'sqm'), 5.445);
  assert.equal(slabArea('3300 × 1650 mm', 'slab'), null);
});

test('display status adds expired / overdue', () => {
  assert.equal(displayStatus('proforma', 'sent', { validUntil: '2026-11-01' }, '2026-11-27'), 'expired');
  assert.equal(displayStatus('proforma', 'approved', { validUntil: '2026-11-01' }, '2026-11-27'), 'approved');
  assert.equal(displayStatus('invoice', 'issued', { dueDate: '2026-11-26' }, '2026-11-27'), 'overdue');
  assert.equal(displayStatus('invoice', 'paid', { dueDate: '2026-11-26' }, '2026-11-27'), 'paid');
});
