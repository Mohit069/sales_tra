/** Formatting helpers shared by the web app and the PDF renderer. */

const moneyFormatters = new Map<string, Intl.NumberFormat>();
const numberFormatters = new Map<string, Intl.NumberFormat>();

const localeFor = (currency: string) => (currency === 'INR' ? 'en-IN' : 'en-US');

export function formatMoney(value: number, currency = 'INR', opts: { symbol?: boolean; decimals?: number } = {}): string {
  const symbol = opts.symbol !== false;
  const decimals = opts.decimals ?? 2;
  const key = `${currency}|${symbol}|${decimals}`;
  let f = moneyFormatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(localeFor(currency), symbol
      ? { style: 'currency', currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals }
      : { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    moneyFormatters.set(key, f);
  }
  const v = Number.isFinite(value) ? value : 0;
  return f.format(Math.abs(v) < 0.005 ? 0 : v);
}

/** Compact money for dashboards: ₹12.4 L, ₹3.2 Cr */
export function formatMoneyShort(value: number, currency = 'INR'): string {
  if (currency !== 'INR') return formatMoney(value, currency, { decimals: 0 });
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(abs >= 1e9 ? 0 : 2)} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  return formatMoney(value, currency, { decimals: 0 });
}

export function formatNumber(value: number, maxDecimals = 2, currency = 'INR'): string {
  const key = `${maxDecimals}|${currency}`;
  let f = numberFormatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(localeFor(currency), { maximumFractionDigits: maxDecimals, minimumFractionDigits: 0 });
    numberFormatters.set(key, f);
  }
  return f.format(Number.isFinite(value) ? value : 0);
}

export function formatPercent(v: number): string {
  return `${formatNumber(v, 2)}%`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11-27" → "27 Nov 2026" */
export function formatDate(iso?: string | null): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${parseInt(m[3], 10)} ${MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
}

/** SQLite UTC "2026-11-27 10:15:00" → local date-time string */
export function formatDateTime(ts?: string | null): string {
  if (!ts) return '';
  const d = new Date(ts.includes('T') ? ts : ts.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Local calendar date as YYYY-MM-DD (not UTC). */
export function todayISO(d = new Date()): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(fromIso + 'T00:00:00Z');
  const b = Date.parse(toIso + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}

/** Financial year label for a date. startMonth 4 = April (Indian FY). */
export function financialYear(iso: string, startMonth = 4): { short: string; long: string; startYear: number } {
  const [y, m] = iso.split('-').map(Number);
  const start = m >= startMonth ? y : y - 1;
  if (startMonth === 1) return { short: String(start), long: String(start), startYear: start };
  const end = start + 1;
  return { short: `${String(start).slice(2)}-${String(end).slice(2)}`, long: `${start}-${String(end).slice(2)}`, startYear: start };
}
