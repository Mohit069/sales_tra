/**
 * The PHP edition must calculate exactly like the browser. Runs thousands of random
 * documents through shared/calc.ts and php/artizia-private/lib/calc.php and compares
 * every number.   npx tsx tests/php-calc-parity.ts [count] [php-binary]
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculate, resolveTreatment, type CalcInput } from '../shared/calc';

const COUNT = Number(process.argv[2] || 4000);
const PHP = process.argv[3] || 'php';
const here = path.dirname(fileURLToPath(import.meta.url));

let seed = 20261128;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
const money = () => pick([0, 1, 99.99, 450, 520, 26500, 180, 0.005, 0.015, 12.345, 1234567.89, Math.round(rnd() * 100000) / 100, Math.round(rnd() * 1e7) / 1000]);
const qty = () => pick([0, 1, 2, 3, 24, 58.61, 117.22, 175.83, 0.5, 1.005, Math.round(rnd() * 50000) / 100, Math.round(rnd() * 1e6) / 1e4]);
const rate = () => pick([0, 5, 12, 18, 28, 40, 2.5, 0.25, 3]);

const inputs: CalcInput[] = [];
for (let n = 0; n < COUNT; n++) {
  const items = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => ({
    quantity: qty(), rate: money(), discountType: pick(['percent', 'amount'] as const),
    discountValue: pick([0, 0, 5, 10, 12.5, 33.333, 100, 150, money()]), taxRate: rate(),
  }));
  const charges = Array.from({ length: Math.floor(rnd() * 3) }, () => ({
    label: pick(['Freight & handling', 'Cutting', '', 'Loading']), amount: pick([0, 3500, 8500, 99.995, money()]), taxRate: pick([null, 18, 5, 0]),
  }));
  inputs.push({
    items, charges, treatment: pick(['intra', 'inter', 'none'] as const),
    additionalDiscountType: pick(['percent', 'amount'] as const), additionalDiscountValue: pick([0, 0, 3, 7.5, 2000, 33.33, money()]),
    advance: pick([0, 25000, 50000, money()]), roundOff: rnd() > 0.3,
  });
}
// a few string inputs, like forms send
inputs.push({ items: [{ quantity: '58.61' as any, rate: '450' as any, discountType: 'percent', discountValue: '10' as any, taxRate: '18' as any }], charges: [], treatment: 'intra', additionalDiscountType: 'amount', additionalDiscountValue: '2000' as any, advance: '0' as any, roundOff: true });

const resolveCases = [
  ['auto', '08', '08', 'India'], ['auto', '08', '27', 'India'], ['auto', '08', null, 'India'], ['auto', null, '27', null], ['auto', '08', '27', 'UAE'],
  ['auto', '08', '08', ' india '], ['intra', '08', '27', null], ['inter', '08', '08', null], ['none', '08', '08', null], ['auto', '08', ' 08 ', ''],
] as const;

const phpOut = JSON.parse(execFileSync(PHP, [path.join(here, 'php', 'calc-runner.php')], {
  input: JSON.stringify([...inputs, ...resolveCases.map(([mode, a, b, country]) => ({ __resolve: 1, mode, a, b, country }))]),
  maxBuffer: 1 << 28,
}).toString());

let bad = 0;
const diff = (a: unknown, b: unknown, at: string): string | null => {
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b) ? null : `${at}: ts=${a} php=${b}`;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return `${at}: length ts=${(a as unknown[]).length} php=${(b as unknown[])?.length}`;
    for (let i = 0; i < a.length; i++) { const d = diff(a[i], b[i], `${at}[${i}]`); if (d) return d; }
    return null;
  }
  if (a && typeof a === 'object') {
    for (const k of Object.keys(a)) { const d = diff((a as any)[k], (b as any)?.[k], `${at}.${k}`); if (d) return d; }
    return null;
  }
  return a === b ? null : `${at}: ts=${JSON.stringify(a)} php=${JSON.stringify(b)}`;
};

inputs.forEach((input, i) => {
  const d = diff(calculate(input), phpOut[i], `#${i}`);
  if (d) { bad++; if (bad <= 10) console.log('MISMATCH', d, JSON.stringify(input).slice(0, 400)); }
});
resolveCases.forEach(([mode, a, b, country], i) => {
  const ts = resolveTreatment(mode, a, b, country);
  const php = phpOut[inputs.length + i];
  if (ts !== php) { bad++; console.log('MISMATCH resolveTreatment', mode, a, b, country, ts, php); }
});

if (bad) { console.log(`\n${bad} of ${inputs.length + resolveCases.length} cases differ`); process.exit(1); }
console.log(`PHP and browser calculations identical on ${inputs.length} random documents + ${resolveCases.length} GST place-of-supply cases.`);
