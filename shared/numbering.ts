import { financialYear } from './format';
import type { Settings } from './types';

/**
 * Document number formats. Tokens:
 *   {SEQ}   running number, zero-padded       0001
 *   {FY}    financial year, short             26-27
 *   {FYYY}  financial year, long              2026-27
 *   {YYYY}  calendar year                     2026
 *   {YY}    calendar year, 2 digits           26
 *   {MM}    month                             11
 */
export function formatDocNumber(format: string, seq: number, dateIso: string, n: Settings['numbering']): string {
  const fy = financialYear(dateIso, n.fyStartMonth || 4);
  const [y, m] = dateIso.split('-');
  const pad = Math.max(1, Math.min(10, n.padding || 1));
  return (format || '{SEQ}')
    .replace(/\{SEQ\}/gi, String(seq).padStart(pad, '0'))
    .replace(/\{FYYY\}/gi, fy.long)
    .replace(/\{FY\}/gi, fy.short)
    .replace(/\{YYYY\}/gi, y)
    .replace(/\{YY\}/gi, y.slice(2))
    .replace(/\{MM\}/gi, m);
}

/** Counter bucket — the running number restarts whenever this key changes. */
export function counterKey(type: 'proforma' | 'invoice', dateIso: string, n: Settings['numbering']): string {
  if (n.reset === 'never') return `${type}`;
  if (n.reset === 'year') return `${type}:${dateIso.slice(0, 4)}`;
  return `${type}:fy${financialYear(dateIso, n.fyStartMonth || 4).startYear}`;
}
