import { encode } from 'uqr';

/**
 * QR codes for the live tile-view links, as one vector path (crisp on screen,
 * in print and in the PDF). Coordinates are in modules; `size` includes the
 * quiet zone.
 */
export interface QrShape { size: number; d: string }

const cache = new Map<string, QrShape>();

export function qrShape(text: string, opts: { ecc?: 'L' | 'M' | 'Q' | 'H'; border?: number } = {}): QrShape {
  const ecc = opts.ecc ?? 'M';
  const border = opts.border ?? 2;
  const key = `${ecc}|${border}|${text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const { size, data } = encode(text, { ecc, border });
  let d = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size;) {
      if (!data[y][x]) { x++; continue; }
      let w = 1;
      while (x + w < size && data[y][x + w]) w++;
      d += `M${x} ${y}h${w}v1h-${w}z`;
      x += w;
    }
  }
  const shape = { size, d };
  cache.set(key, shape);
  return shape;
}

/** The live tile-view link of a product: the room visualiser, else the 360° view. */
export function tileLink(p: { visualizerUrl?: string | null; view360Url?: string | null } | null | undefined): string | null {
  const url = p?.visualizerUrl || p?.view360Url || null;
  return url && /^https?:\/\//i.test(url) ? url : null;
}
