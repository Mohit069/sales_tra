import type { Cutout, Piece, Unit } from './types';
import { mmOrNull } from './units';

export interface CutoutGeometry {
  /** Cutout size in mm (diameter for circles), null when unknown. */
  lengthMm: number | null;
  widthMm: number | null;
  xMm: number | null;
  yMm: number | null;
}

export function cutoutGeometry(cutout: Cutout, unit: Unit | ''): CutoutGeometry {
  const circle = cutout.shape === 'circular';
  const d = circle ? mmOrNull(cutout.diameter, unit) : null;
  return {
    lengthMm: circle ? d : mmOrNull(cutout.length, unit),
    widthMm: circle ? d : mmOrNull(cutout.width, unit),
    xMm: mmOrNull(cutout.x, unit),
    yMm: mmOrNull(cutout.y, unit),
  };
}

/**
 * Non-blocking sanity checks: does the cutout (as described) fit inside its piece?
 * Returns human-readable warnings.
 */
export function cutoutWarnings(cutout: Cutout, piece: Piece | undefined, unit: Unit | ''): string[] {
  if (!piece || cutout.reference === 'drawing' || cutout.shape === 'custom') return [];
  const g = cutoutGeometry(cutout, unit);
  const pl = piece.shape === 'rectangular' ? mmOrNull(piece.length, unit) : null;
  const pw = piece.shape === 'rectangular' ? mmOrNull(piece.width, unit) : null;
  if (g.xMm === null || g.yMm === null || g.lengthMm === null || g.widthMm === null) return [];
  const centred = cutout.reference === 'centre';
  const left = centred ? g.xMm - g.lengthMm / 2 : g.xMm;
  const right = centred ? g.xMm + g.lengthMm / 2 : g.xMm + g.lengthMm;
  const front = centred ? g.yMm - g.widthMm / 2 : g.yMm;
  const back = centred ? g.yMm + g.widthMm / 2 : g.yMm + g.widthMm;
  const warnings: string[] = [];
  if (left < 0) warnings.push('With these numbers the cutout would extend past the left edge.');
  if (front < 0) warnings.push('With these numbers the cutout would extend past the front edge.');
  if (pl !== null && right > pl) warnings.push('With these numbers the cutout would extend past the right end of the countertop.');
  if (pw !== null && back > pw) warnings.push('With these numbers the cutout would extend past the back edge.');
  if (pw !== null && g.widthMm >= pw) warnings.push('The cutout is as deep as (or deeper than) the countertop.');
  return warnings;
}
