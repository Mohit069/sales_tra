import fs from 'node:fs/promises';
import path from 'node:path';
import { createElement } from 'react';
import { Font, renderToBuffer } from '@react-pdf/renderer';
import { config } from '../config';
import { DocumentPdf, type ImageMap } from '../../shared/pdf/DocumentPdf';
import { pdfFileName, pdfImagePaths } from '../../shared/pdf/filename';
import { PDF_FONT, PDF_FONT_FILES } from '../../shared/pdf/theme';
import type { RenderModel } from '../../shared/types';

export { pdfFileName };

let fontsReady = false;
function registerFonts() {
  if (fontsReady) return;
  const f = (n: string) => path.join(config.assetsDir, 'fonts', n);
  Font.register({ family: PDF_FONT, fonts: PDF_FONT_FILES.map((x) => ({ src: f(x.file), fontWeight: x.fontWeight })) });
  Font.registerHyphenationCallback((word) => [word]);
  fontsReady = true;
}

/** Resolve an uploads-relative path safely (never outside the uploads folder). */
export function uploadsPath(rel: string): string | null {
  const abs = path.resolve(config.uploadsDir, rel);
  return abs.startsWith(path.resolve(config.uploadsDir) + path.sep) ? abs : null;
}

async function readMaybe(p: string | null): Promise<Buffer | null> {
  if (!p) return null;
  try { return await fs.readFile(p); } catch { return null; }
}

const fmt = (p: string) => (p.endsWith('.png') ? 'png' as const : 'jpg' as const);

/** Server-side PDF (Node edition). The browser builds the same PDF in web/src/lib/pdf.ts. */
export async function renderPdf(m: RenderModel): Promise<Buffer> {
  registerFonts();
  const images: ImageMap = new Map();
  await Promise.all(pdfImagePaths(m).map(async (rel) => {
    const buf = await readMaybe(uploadsPath(rel));
    if (buf) images.set(rel, { data: buf, format: fmt(rel) });
  }));
  const logo = await readMaybe(m.company.logo ? uploadsPath(m.company.logo) : path.join(config.assetsDir, 'brand', 'logo-full-dark.png'));
  const signature = await readMaybe(m.company.signature ? uploadsPath(m.company.signature) : null);
  return renderToBuffer(createElement(DocumentPdf, {
    m, images, logo: logo ? { data: logo, format: 'png' } : null, signature: signature ? { data: signature, format: 'png' } : null,
  }) as any);
}
