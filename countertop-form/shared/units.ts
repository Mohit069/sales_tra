import type { Measurement, Unit } from './types';

export const UNIT_LABELS: Record<Unit, string> = {
  mm: 'Millimetres (mm)',
  ftin: 'Feet and inches (ft/in)',
  m: 'Metres (m)',
};

export const UNIT_SHORT: Record<Unit, string> = {
  mm: 'mm',
  ftin: 'ft/in',
  m: 'm',
};

export const MM_PER_INCH = 25.4;
export const MM_PER_FOOT = 304.8;
export const SQFT_PER_SQM = 10.763910416709722;

export const emptyMeasurement = (): Measurement => ({ main: '', inches: '' });

export function isMeasurementEmpty(m: Measurement | undefined | null): boolean {
  return !m || (m.main.trim() === '' && m.inches.trim() === '');
}

const DECIMAL_RE = /^\d+(?:[.,]\d+)?$|^[.,]\d+$/;

/** Parses a plain decimal (accepts "," as decimal separator). Returns null when invalid. */
export function parseDecimal(raw: string): number | null {
  const s = raw.trim();
  if (s === '' || !DECIMAL_RE.test(s)) return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/**
 * Parses an inch value. Accepts decimals ("10.5"), fractions ("1/2") and
 * mixed numbers ("10 1/2", "10-1/2"). Returns null when invalid.
 */
export function parseInches(raw: string): number | null {
  const s = raw.trim().replace(/["″]$/, '').trim();
  if (s === '') return null;
  const dec = parseDecimal(s);
  if (dec !== null) return dec;
  const m = /^(?:(\d+)[\s-]+)?(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (!m) return null;
  const whole = m[1] ? Number(m[1]) : 0;
  const num = Number(m[2]);
  const den = Number(m[3]);
  if (den === 0) return null;
  return whole + num / den;
}

export type ParseResult = { ok: true; mm: number } | { ok: false; reason: 'empty' | 'invalid' };

/** Converts a client-entered measurement to millimetres without altering the original entry. */
export function measurementToMm(m: Measurement | undefined | null, unit: Unit | ''): ParseResult {
  if (!m || isMeasurementEmpty(m)) return { ok: false, reason: 'empty' };
  if (unit === 'mm' || unit === 'm') {
    if (m.main.trim() === '') return { ok: false, reason: 'empty' };
    const v = parseDecimal(m.main);
    if (v === null) return { ok: false, reason: 'invalid' };
    return { ok: true, mm: unit === 'mm' ? v : v * 1000 };
  }
  if (unit === 'ftin') {
    const ftRaw = m.main.trim();
    const inRaw = m.inches.trim();
    const ft = ftRaw === '' ? 0 : parseDecimal(ftRaw);
    const inch = inRaw === '' ? 0 : parseInches(inRaw);
    if (ft === null || inch === null) return { ok: false, reason: 'invalid' };
    return { ok: true, mm: ft * MM_PER_FOOT + inch * MM_PER_INCH };
  }
  return { ok: false, reason: 'invalid' };
}

export function mmOrNull(m: Measurement | undefined | null, unit: Unit | ''): number | null {
  const r = measurementToMm(m, unit);
  return r.ok ? r.mm : null;
}

export function round(n: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

function groupThousands(n: number, dp: number): string {
  const fixed = round(n, dp).toFixed(dp);
  const [int, frac] = fixed.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (!frac) return grouped;
  const trimmed = frac.replace(/0+$/, '');
  return trimmed ? `${grouped}.${trimmed}` : grouped;
}

/** "2,997.4 mm" — millimetres rounded to 0.1 mm. */
export function formatMm(mm: number): string {
  return `${groupThousands(mm, 1)} mm`;
}

/** Converts mm to feet + inches rounded to the nearest 1/16". */
export function mmToFeetInches(mm: number): { feet: number; inches: number } {
  const totalSixteenths = Math.round((mm / MM_PER_INCH) * 16);
  const feet = Math.floor(totalSixteenths / (12 * 16));
  const inches = (totalSixteenths - feet * 12 * 16) / 16;
  return { feet, inches };
}

const FRACTIONS: Record<number, string> = {
  1: '1/16', 2: '1/8', 3: '3/16', 4: '1/4', 5: '5/16', 6: '3/8', 7: '7/16', 8: '1/2',
  9: '9/16', 10: '5/8', 11: '11/16', 12: '3/4', 13: '13/16', 14: '7/8', 15: '15/16',
};

/** Formats inches as a mixed number, e.g. 10.125 → "10 1/8". */
export function formatInchesFraction(inches: number): string {
  const whole = Math.floor(inches + 1e-9);
  const sixteenths = Math.round((inches - whole) * 16);
  if (sixteenths === 0) return `${whole}`;
  if (sixteenths === 16) return `${whole + 1}`;
  return whole === 0 ? FRACTIONS[sixteenths] : `${whole} ${FRACTIONS[sixteenths]}`;
}

/** "9 ft 10 1/8 in" (nearest 1/16"). */
export function formatFeetInches(mm: number): string {
  const { feet, inches } = mmToFeetInches(mm);
  if (feet === 0) return `${formatInchesFraction(inches)} in`;
  return `${feet} ft ${formatInchesFraction(inches)} in`;
}

/** Shows the client's entry exactly as typed, with its unit, e.g. "9 ft 10 1/2 in" or "3000 mm". */
export function formatEntered(m: Measurement | undefined | null, unit: Unit | ''): string {
  if (!m || isMeasurementEmpty(m)) return '';
  if (unit === 'mm') return `${m.main.trim()} mm`;
  if (unit === 'm') return `${m.main.trim()} m`;
  if (unit === 'ftin') {
    const ft = m.main.trim() || '0';
    const inch = m.inches.trim() || '0';
    return `${ft} ft ${inch} in`;
  }
  return m.main.trim();
}

/**
 * Helper text showing the converted value next to the client's entry.
 * mm → shows ft/in; m → shows mm; ft/in → shows mm.
 */
export function conversionHint(m: Measurement | undefined | null, unit: Unit | ''): string | null {
  const mm = mmOrNull(m, unit);
  if (mm === null || mm <= 0) return null;
  if (unit === 'mm') return `≈ ${formatFeetInches(mm)}`;
  return `= ${formatMm(mm)}`;
}

/** Entered value plus a canonical mm value for the Artizia team, e.g. "9 ft 10 in (2,997.4 mm)". */
export function formatForTeam(m: Measurement | undefined | null, unit: Unit | ''): string {
  if (!m || isMeasurementEmpty(m)) return '—';
  const entered = formatEntered(m, unit);
  const mm = mmOrNull(m, unit);
  if (mm === null) return `${entered} (could not be read)`;
  if (unit === 'mm') return formatMm(mm);
  return `${entered} (${formatMm(mm)})`;
}

/**
 * Converts a measurement into a different unit. Only used when the client explicitly
 * asks to convert their existing entries after changing the unit.
 */
export function convertMeasurement(m: Measurement, from: Unit | '', to: Unit): Measurement {
  const mm = mmOrNull(m, from);
  if (mm === null) return { ...m };
  if (to === 'mm') return { main: String(round(mm, 1)), inches: '' };
  if (to === 'm') return { main: String(round(mm / 1000, 4)), inches: '' };
  const { feet, inches } = mmToFeetInches(mm);
  return { main: String(feet), inches: formatInchesFraction(inches) };
}

/** Area in m² (null if either side is missing/invalid). */
export function areaSqm(lengthMm: number | null, widthMm: number | null, qty = 1): number | null {
  if (lengthMm === null || widthMm === null || lengthMm <= 0 || widthMm <= 0) return null;
  return (lengthMm / 1000) * (widthMm / 1000) * qty;
}

export function formatArea(sqm: number): string {
  return `${groupThousands(sqm, 2)} m² (${groupThousands(sqm * SQFT_PER_SQM, 1)} sq ft)`;
}
