import type { UnitDef } from './types';

export const DEFAULT_UNITS: UnitDef[] = [
  { key: 'sqft', label: 'Sq Ft' },
  { key: 'sqm', label: 'Sq M' },
  { key: 'slab', label: 'Slab' },
  { key: 'nos', label: 'Nos' },
  { key: 'rft', label: 'Running Ft' },
];

export function unitLabel(key: string, units: UnitDef[] = DEFAULT_UNITS): string {
  return units.find((u) => u.key === key)?.label || key;
}

/** "3300 × 1650 mm" / "3200x1600" / "126 x 63 in" → millimetres */
export function parseSlabSize(size?: string | null): { lengthMm: number; widthMm: number } | null {
  if (!size) return null;
  const m = /(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(mm|cm|m|in|inch|ft)?/i.exec(size);
  if (!m) return null;
  const f = ({ mm: 1, cm: 10, m: 1000, in: 25.4, inch: 25.4, ft: 304.8 } as Record<string, number>)[(m[3] || 'mm').toLowerCase()] || 1;
  const a = parseFloat(m[1]) * f, b = parseFloat(m[2]) * f;
  if (!a || !b) return null;
  return { lengthMm: Math.max(a, b), widthMm: Math.min(a, b) };
}

/** Area of one slab in the given unit, or null when the unit is not an area. */
export function slabArea(size: string | null | undefined, unit: string): number | null {
  const s = parseSlabSize(size);
  if (!s) return null;
  const mm2 = s.lengthMm * s.widthMm;
  if (unit === 'sqft') return mm2 / 92903.04;
  if (unit === 'sqm') return mm2 / 1e6;
  return null;
}

export const round = (v: number, d = 2) => Math.round((v + Number.EPSILON) * 10 ** d) / 10 ** d;
