import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config';

sharp.cache(false);

export interface ImageVariants {
  original: string;
  large: string;
  thumb: string;
  swatch: string;
  print: string;
  width: number;
  height: number;
}

/**
 * Stores an uploaded / imported photo in several sizes. The slab pattern is
 * never altered — images are only resized (and the square swatch is a centre
 * crop of the same photo for the small table thumbnail).
 *   original  JPEG ≤ 3000 px   full-screen zoom
 *   large     WebP ≤ 1800 px   product detail view
 *   thumb     WebP ≤ 720 px    catalogue cards
 *   swatch    JPEG 280×280     invoice table thumbnail (PDF + preview)
 *   print     JPEG ≤ 1200 px   showcase page of the PDF
 */
export async function processImage(input: Buffer, dirRel: string, baseName: string): Promise<ImageVariants> {
  const dirAbs = path.join(config.uploadsDir, dirRel);
  await fs.mkdir(dirAbs, { recursive: true });
  const rel = (suffix: string) => `${dirRel}/${baseName}-${suffix}`.replace(/\\/g, '/');

  const orig = await sharp(input, { failOn: 'none' })
    .rotate()
    .resize({ width: 3000, height: 3000, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  const src = orig.data;

  const outputs: [string, Promise<Buffer>][] = [
    ['large.webp', sharp(src).resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toBuffer()],
    ['thumb.webp', sharp(src).resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()],
    ['swatch.jpg', sharp(src).resize({ width: 280, height: 280, fit: 'cover', position: 'centre' }).jpeg({ quality: 86, mozjpeg: true }).toBuffer()],
    ['print.jpg', sharp(src).resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 84, mozjpeg: true }).toBuffer()],
  ];

  await fs.writeFile(path.join(config.uploadsDir, rel('original.jpg')), src);
  for (const [suffix, p] of outputs) await fs.writeFile(path.join(config.uploadsDir, rel(suffix)), await p);

  return {
    original: rel('original.jpg'),
    large: rel('large.webp'),
    thumb: rel('thumb.webp'),
    swatch: rel('swatch.jpg'),
    print: rel('print.jpg'),
    width: orig.info.width,
    height: orig.info.height,
  };
}

/** Simple square logo / signature storage (PNG keeps transparency). */
export async function processBrandImage(input: Buffer, name: string): Promise<string> {
  const dirAbs = path.join(config.uploadsDir, 'brand');
  await fs.mkdir(dirAbs, { recursive: true });
  const file = `brand/${name}-${Date.now()}.png`;
  const buf = await sharp(input, { failOn: 'none' }).rotate().resize({ width: 1200, height: 600, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  await fs.writeFile(path.join(config.uploadsDir, file), buf);
  return file;
}

/* ---------- colour family (initial suggestion only — editable by admin) ---------- */

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return { h, s, l };
}

export const COLOUR_FAMILIES = ['White', 'Grey', 'Black', 'Beige & Cream', 'Brown', 'Green & Teal', 'Blue'];

/** An explicit colour word in the product name wins over the photo average. */
function familyFromName(name?: string | null): string | null {
  const n = (name || '').toLowerCase();
  if (/\b(black|nero)\b/.test(n)) return 'Black';
  if (/\b(white|bianco)\b/.test(n)) return 'White';
  if (/\b(gr[ae]y|grigio)\b/.test(n)) return 'Grey';
  if (/\b(beige|cream|ivory)\b/.test(n)) return 'Beige & Cream';
  if (/\b(brown|walnut|mocha)\b/.test(n)) return 'Brown';
  return null;
}

export function classifyColour(r: number, g: number, b: number, name?: string | null): string {
  const byName = familyFromName(name);
  if (byName) return byName;
  const { h, s, l } = rgbToHsl(r, g, b);
  const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  const warm = (h >= 0 && h < 70) && chroma > 0.04;
  if (l < 0.18) return 'Black';
  if (chroma > 0.08 && h >= 150 && h < 260) return h < 200 ? 'Green & Teal' : 'Blue';
  if (chroma > 0.10 && h >= 70 && h < 150) return 'Green & Teal';
  if (warm && l < 0.55) return 'Brown';
  if (l < 0.26) return 'Black';
  if (warm && chroma > 0.045 && (chroma > 0.08 || l < 0.8)) return 'Beige & Cream';
  if (l > 0.84 && chroma < 0.06) return 'White';
  if (warm && chroma > 0.045) return 'Beige & Cream';
  if (l > 0.78 && s < 0.2) return 'White';
  return 'Grey';
}

export async function averageColour(input: Buffer): Promise<{ r: number; g: number; b: number }> {
  const { data, info } = await sharp(input).resize(48, 48, { fit: 'cover' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let r = 0, g = 0, b = 0;
  const n = info.width * info.height;
  for (let i = 0; i < data.length; i += 3) { r += data[i]; g += data[i + 1]; b += data[i + 2]; }
  return { r: r / n, g: g / n, b: b / n };
}
