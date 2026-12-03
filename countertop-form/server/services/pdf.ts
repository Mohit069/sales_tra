/**
 * Generates the internal PDF specification sheet with PDFKit.
 * Includes a summary, every section, piece and cutout tables, the chosen edge
 * profile drawing and a top-view position diagram for each positioned cutout.
 */
import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import type { CutoutRecord, PieceRecord, SpecSection, SpecTable, SubmissionRecord } from '../../shared/spec';
import { formatDateTime } from '../../shared/spec';
import { formatArea, formatMm } from '../../shared/units';

type Doc = InstanceType<typeof PDFDocument>;

const COLORS = {
  ink: '#111111',
  muted: '#666666',
  line: '#e3e3e3',
  band: '#f4f4f4',
  accent: '#111111',
  warn: '#c2410c',
  slab: '#ebebeb',
};

const PAGE = { margin: 44, bottom: 60 };

export interface PdfOptions {
  timeZone: string;
  /** TTF/OTF files for body text. Missing files fall back to the built-in Helvetica. */
  fonts?: { regular: string; bold: string };
  /** PNG or JPEG logo for the header. Missing file falls back to a text wordmark. */
  logo?: string;
}

/** Characters PDFKit's built-in (WinAnsi) fonts can render. */
const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
const REPLACEMENTS: Record<string, string> = { '″': '"', '′': "'", '≈': '~', '→': '->', '✓': 'v', '…': '...', ' ': ' ' };

export function toWinAnsi(input: string): string {
  let out = '';
  for (const ch of input.normalize('NFC')) {
    if (REPLACEMENTS[ch]) { out += REPLACEMENTS[ch]; continue; }
    const code = ch.codePointAt(0)!;
    if (ch === '\n' || (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WIN_ANSI_EXTRA.has(ch)) out += ch;
    else out += '?';
  }
  return out;
}

export function generateSpecPdf(record: SubmissionRecord, sections: SpecSection[], opts: PdfOptions): Promise<Buffer> {
  const customFonts = Boolean(opts.fonts?.regular && fs.existsSync(opts.fonts.regular));
  const doc: Doc = new PDFDocument({
    size: 'A4',
    margins: { top: PAGE.margin, left: PAGE.margin, right: PAGE.margin, bottom: PAGE.bottom },
    bufferPages: true,
    info: {
      Title: `Artizia Countertop Specification ${record.reference ?? ''}`.trim(),
      Author: 'Artizia Countertop Studio',
      Subject: `Specification for ${record.client.fullName}`,
    },
  });

  let REG = 'Helvetica';
  let BOLD = 'Helvetica-Bold';
  if (customFonts) {
    doc.registerFont('Body', opts.fonts!.regular);
    doc.registerFont('Body-Bold', opts.fonts!.bold && fs.existsSync(opts.fonts!.bold) ? opts.fonts!.bold : opts.fonts!.regular);
    REG = 'Body';
    BOLD = 'Body-Bold';
  }
  // With an embedded font, swap any character it has no glyph for (e.g. another script) for a
  // readable stand-in, as the built-in fonts do, instead of printing an empty box.
  let hasGlyph: ((codePoint: number) => boolean) | null = null;
  if (customFonts) {
    doc.font(REG);
    const embedded = (doc as unknown as { _font?: { font?: { hasGlyphForCodePoint?: (cp: number) => boolean } } })._font?.font;
    if (embedded?.hasGlyphForCodePoint) hasGlyph = (cp) => embedded.hasGlyphForCodePoint!(cp);
  }
  const T = (s: string) => {
    if (!customFonts) return toWinAnsi(s);
    if (!hasGlyph) return s;
    let out = '';
    for (const ch of s.normalize('NFC')) {
      const cp = ch.codePointAt(0)!;
      out += ch === '\n' || hasGlyph(cp) ? ch : (REPLACEMENTS[ch] ?? '?');
    }
    return out;
  };

  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const left = PAGE.margin;
  const width = doc.page.width - PAGE.margin * 2;
  const bottomLimit = () => doc.page.height - PAGE.bottom;

  const ensureSpace = (h: number) => {
    if (doc.y + h > bottomLimit()) {
      doc.addPage();
      doc.y = PAGE.margin;
    }
  };

  // ------------------------------------------------------------------ Header
  let logoDrawn = false;
  if (opts.logo && fs.existsSync(opts.logo)) {
    try {
      doc.image(opts.logo, left, PAGE.margin + 2, { height: 36 });
      logoDrawn = true;
    } catch {
      /* unreadable image: fall back to the text wordmark */
    }
  }
  if (!logoDrawn) {
    doc.font(BOLD).fontSize(22).fillColor(COLORS.ink).text('ARTIZIA', left, PAGE.margin, { characterSpacing: 4, lineBreak: false });
    doc.font(REG).fontSize(7).fillColor(COLORS.muted).text('ENGINEERED QUARTZ SURFACES', left, PAGE.margin + 30, { characterSpacing: 1.6, lineBreak: false });
  }
  doc.font(BOLD).fontSize(8).fillColor(COLORS.muted)
    .text('Countertop Specification Sheet', left, PAGE.margin + 2, { width, align: 'right' });
  doc.font(BOLD).fontSize(15).fillColor(COLORS.ink).text(T(record.reference ?? 'DRAFT'), left, PAGE.margin + 14, { width, align: 'right' });
  if (record.submittedAt) {
    doc.font(REG).fontSize(8.5).fillColor(COLORS.muted)
      .text(T(`Submitted ${formatDateTime(record.submittedAt, opts.timeZone)}`), left, PAGE.margin + 33, { width, align: 'right' });
  }
  doc.moveTo(left, PAGE.margin + 50).lineTo(left + width, PAGE.margin + 50).lineWidth(0.8).strokeColor(COLORS.ink).stroke();
  doc.y = PAGE.margin + 62;

  // ------------------------------------------------------------------ Summary box
  const boxTop = doc.y;
  const boxH = 112;
  doc.roundedRect(left, boxTop, width, boxH, 6).fill(COLORS.band);
  const colW = (width - 170) / 2;
  const summaryCol = (x: number, items: [string, string][]) => {
    let y = boxTop + 12;
    for (const [label, value] of items) {
      doc.font(REG).fontSize(7).fillColor(COLORS.muted).text(T(label.toUpperCase()), x, y, { width: colW - 10, characterSpacing: 0.8 });
      y += 9;
      doc.font(BOLD).fontSize(9.5).fillColor(COLORS.ink).text(T(value || '—'), x, y, { width: colW - 10, height: 12, ellipsis: true, lineBreak: false });
      y += 15;
    }
  };
  summaryCol(left + 14, [
    ['Client', record.client.fullName + (record.client.company ? ` · ${record.client.company}` : '')],
    ['Mobile', record.client.mobile.display],
    ['Email', record.client.email],
    ['Location', [record.client.city, record.client.country.name].filter(Boolean).join(', ')],
  ]);
  summaryCol(left + 14 + colW, [
    ['Product / colour', record.product.name + (record.product.code ? ` (${record.product.code})` : '')],
    ['Thickness', record.thickness.display],
    ['Pieces / cutouts', `${record.dimensions.pieces.length} piece(s) · ${record.cutouts.required ? `${record.cutouts.items.length} cutout(s)` : 'no cutouts'}`],
    ['Approx. total area', record.dimensions.totalAreaSqm !== null ? formatArea(record.dimensions.totalAreaSqm) : '—'],
  ]);
  // Edge profile drawing
  const edgeX = left + width - 150;
  doc.font(REG).fontSize(7).fillColor(COLORS.muted).text('EDGE PROFILE', edgeX, boxTop + 12, { width: 136, align: 'center', characterSpacing: 0.8 });
  if (record.edgeProfile.path) {
    const k = 1.15;
    doc.save();
    doc.translate(edgeX + (136 - 102 * k) / 2, boxTop + 28).scale(k);
    doc.path(record.edgeProfile.path).lineWidth(1.6).lineJoin('round').fillAndStroke(COLORS.slab, COLORS.ink);
    doc.restore();
  } else {
    doc.font(REG).fontSize(20).fillColor(COLORS.accent).text('?', edgeX, boxTop + 44, { width: 136, align: 'center' });
  }
  doc.font(BOLD).fontSize(8.5).fillColor(COLORS.ink).text(T(record.edgeProfile.name || '—'), edgeX, boxTop + 94, { width: 136, align: 'center', height: 12, ellipsis: true });
  doc.y = boxTop + boxH + 18;

  // ------------------------------------------------------------------ Sections
  const sectionTitle = (title: string) => {
    ensureSpace(48);
    doc.font(BOLD).fontSize(10.5).fillColor(COLORS.ink).text(T(title), left, doc.y);
    const y = doc.y + 3;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.6).strokeColor(COLORS.ink).stroke();
    doc.y = y + 6;
  };

  const kvRows = (rows: [string, string][]) => {
    const labelW = 150;
    const valueW = width - labelW - 8;
    for (const [label, value] of rows) {
      doc.font(REG).fontSize(9);
      const lh = doc.heightOfString(T(label), { width: labelW });
      doc.font(REG).fontSize(9.5);
      const vh = doc.heightOfString(T(value), { width: valueW });
      const h = Math.max(lh, vh) + 8;
      ensureSpace(h);
      const y = doc.y;
      doc.font(REG).fontSize(9).fillColor(COLORS.muted).text(T(label), left, y + 4, { width: labelW });
      doc.font(REG).fontSize(9.5).fillColor(COLORS.ink).text(T(value), left + labelW + 8, y + 4, { width: valueW });
      doc.moveTo(left, y + h).lineTo(left + width, y + h).lineWidth(0.4).strokeColor(COLORS.line).stroke();
      doc.y = y + h;
    }
  };

  const COLUMN_WIDTHS: Record<string, number[]> = {
    Pieces: [18, 104, 58, 84, 84, 28, 131],
    Cutouts: [16, 62, 64, 24, 58, 86, 65, 66, 66],
    Files: [190, 130, 117, 70],
  };

  const table = (t: SpecTable) => {
    const widths = COLUMN_WIDTHS[t.title] && COLUMN_WIDTHS[t.title].length === t.columns.length
      ? COLUMN_WIDTHS[t.title]
      : t.columns.map(() => width / t.columns.length);
    const scale = width / widths.reduce((a, b) => a + b, 0);
    const ws = widths.map((w) => w * scale);
    const fs = t.columns.length > 7 ? 7.6 : 8.4;
    const pad = 4;

    const header = () => {
      doc.font(BOLD).fontSize(fs - 0.6);
      const hh = Math.max(...t.columns.map((c, i) => doc.heightOfString(T(c.toUpperCase()), { width: ws[i] - pad * 2 }))) + pad * 2;
      ensureSpace(hh + 24);
      const y = doc.y;
      doc.rect(left, y, width, hh).fill(COLORS.band);
      let x = left;
      t.columns.forEach((c, i) => {
        doc.font(BOLD).fontSize(fs - 0.6).fillColor(COLORS.muted).text(T(c.toUpperCase()), x + pad, y + pad, { width: ws[i] - pad * 2 });
        x += ws[i];
      });
      doc.y = y + hh;
    };

    header();
    t.rows.forEach((row, ri) => {
      doc.font(REG).fontSize(fs);
      const rh = Math.max(...row.map((cell, i) => doc.heightOfString(T(cell), { width: ws[i] - pad * 2 }))) + pad * 2;
      const notes = t.footnotes?.[ri] ?? [];
      doc.fontSize(fs - 0.4);
      const nh = notes.length ? notes.reduce((acc, n) => acc + doc.heightOfString(T(n), { width: width - pad * 4 }), 0) + pad * 2 : 0;
      if (doc.y + rh + nh > bottomLimit()) {
        doc.addPage();
        doc.y = PAGE.margin;
        header();
      }
      const y = doc.y;
      let x = left;
      row.forEach((cell, i) => {
        doc.font(i === 1 ? BOLD : REG).fontSize(fs).fillColor(COLORS.ink).text(T(cell), x + pad, y + pad, { width: ws[i] - pad * 2 });
        x += ws[i];
      });
      let ny = y + rh;
      for (const n of notes) {
        doc.font(REG).fontSize(fs - 0.4).fillColor(n.startsWith('Check:') ? COLORS.warn : COLORS.muted)
          .text(T(n), left + pad * 2, ny, { width: width - pad * 4 });
        ny = doc.y;
      }
      const end = notes.length ? ny + pad : y + rh;
      doc.moveTo(left, end).lineTo(left + width, end).lineWidth(0.4).strokeColor(COLORS.line).stroke();
      doc.y = end;
    });
  };

  for (const section of sections) {
    if (section.id === 'submission') continue;
    // Keep a section title together with its first rows / table header.
    ensureSpace(Math.min(48 + section.rows.length * 21 + (section.tables.length ? 70 : 0), 320));
    sectionTitle(section.title);
    if (section.rows.length) kvRows(section.rows);
    for (const t of section.tables) table(t);
    if (section.note) {
      ensureSpace(16);
      doc.font(REG).fontSize(8).fillColor(COLORS.muted).text(T(section.note), left, doc.y + 4, { width });
    }
    doc.y += 14;

    if (section.id === 'cutouts' && record.cutouts.required) drawCutoutDiagrams();
  }

  // ------------------------------------------------------------------ Cutout diagrams
  function drawCutoutDiagrams() {
    const drawable = record.cutouts.items
      .map((ct) => ({ ct, piece: ct.pieceIndex ? record.dimensions.pieces[ct.pieceIndex - 1] : undefined }))
      .filter((d): d is { ct: CutoutRecord; piece: PieceRecord } => isDrawable(d.ct, d.piece));
    if (!drawable.length) return;
    sectionTitle('Cutout Position Diagrams (top view, not to scale)');
    const cellW = (width - 20) / 2;
    for (let i = 0; i < drawable.length; i += 2) {
      const row = drawable.slice(i, i + 2);
      const rowH = Math.max(...row.map((d) => diagramHeight(d.piece, cellW))) + 14;
      ensureSpace(rowH);
      const y0 = doc.y;
      row.forEach((d, col) => cutoutDiagram(d.ct, d.piece, left + col * (cellW + 20), y0, cellW));
      doc.y = y0 + rowH;
    }
    doc.y += 4;
  }

  function drawSize(piece: PieceRecord, w: number) {
    const drawW = w - 40;
    const drawH = Math.min(Math.max(drawW * (piece.width!.mm! / piece.length!.mm!), 64), 100);
    return { drawW, drawH };
  }

  function diagramHeight(piece: PieceRecord, w: number) {
    return 26 + drawSize(piece, w).drawH + 48;
  }

  /** Small white label that "breaks" a dimension line, like on a technical drawing. */
  function tag(text: string, cx: number, cy: number) {
    doc.font(BOLD).fontSize(7.5);
    const tw = doc.widthOfString(text) + 6;
    doc.roundedRect(cx - tw / 2, cy - 5.5, tw, 11, 2).fillAndStroke('#ffffff', COLORS.accent);
    doc.fillColor(COLORS.accent).text(text, cx - tw / 2, cy - 3.6, { width: tw, align: 'center', lineBreak: false });
  }

  function cutoutDiagram(ct: CutoutRecord, piece: PieceRecord, x0: number, y0: number, w: number) {
    const L = piece.length!.mm!;
    const D = piece.width!.mm!;
    doc.font(BOLD).fontSize(8.5).fillColor(COLORS.ink)
      .text(T(`Cutout ${ct.index} — ${ct.typeLabel} in ${piece.name}`), x0, y0, { width: w, height: 11, ellipsis: true, lineBreak: false });
    const { drawW, drawH } = drawSize(piece, w);
    const rx = x0 + 18;
    const ry = y0 + 26;
    const sx = drawW / L;
    const sy = drawH / D;
    const bottom = ry + drawH;
    doc.font(REG).fontSize(6.3).fillColor(COLORS.muted).text('BACK (WALL SIDE)', rx, ry - 8.5, { width: drawW, align: 'center', characterSpacing: 0.6 });
    doc.rect(rx, ry, drawW, drawH).lineWidth(1).fillAndStroke(COLORS.slab, COLORS.ink);
    doc.moveTo(rx, bottom).lineTo(rx + drawW, bottom).lineWidth(2.2).strokeColor(COLORS.ink).stroke();
    doc.save();
    doc.rotate(-90, { origin: [rx + drawW + 10, ry + drawH / 2] });
    doc.font(REG).fontSize(6.3).fillColor(COLORS.muted).text(T(`DEPTH ${formatMm(D)}`), rx + drawW + 10 - 50, ry + drawH / 2 - 3, { width: 100, align: 'center', characterSpacing: 0.4 });
    doc.restore();

    const cl = ct.diameter ? ct.diameter.mm! : ct.length!.mm!;
    const cw = ct.diameter ? ct.diameter.mm! : ct.width!.mm!;
    const X = ct.x!.mm!;
    const Y = ct.y!.mm!;
    const centred = ct.reference === 'centre';
    const round = ct.shape === 'circular' || ct.shape === 'oval';
    // Keep tiny cutouts (e.g. tap holes) visible.
    const wPx = Math.max(cl * sx, round ? 9 : 10);
    const hPx = Math.max(cw * sy, round ? 9 : 10);
    const px = rx + X * sx;
    const py = bottom - Y * sy;
    const boxLeft = centred ? px - wPx / 2 : px;
    const boxTop = centred ? py - hPx / 2 : py - hPx;
    doc.save();
    doc.rect(rx, ry, drawW, drawH).clip();
    if (round) doc.ellipse(boxLeft + wPx / 2, boxTop + hPx / 2, wPx / 2, hPx / 2);
    else doc.rect(boxLeft, boxTop, wPx, hPx);
    doc.lineWidth(1).fillAndStroke('#ffffff', COLORS.accent);
    // X: from the left edge to the reference point. Y: from the front edge to the reference point.
    doc.moveTo(rx, py).lineTo(px, py).lineWidth(0.8).dash(2.5, { space: 2 }).strokeColor(COLORS.accent).stroke().undash();
    doc.moveTo(px, bottom).lineTo(px, py).lineWidth(0.8).dash(2.5, { space: 2 }).strokeColor(COLORS.accent).stroke().undash();
    doc.circle(px, py, 2.6).fill(COLORS.ink);
    doc.restore();

    // Letter tags sit on the lines; when a line is too short they move outside the countertop.
    if (px - rx >= 18) tag('X', rx + 9, py);
    else tag('X', rx - 9, py);
    if (bottom - py >= 16) tag('Y', px, bottom - 8);
    else tag('Y', px, bottom + 8);

    doc.font(REG).fontSize(6.3).fillColor(COLORS.muted)
      .text(T(`FRONT EDGE · LENGTH ${formatMm(L)}`), rx, bottom + 17, { width: drawW, align: 'center', characterSpacing: 0.4 });
    const refWord = centred ? 'centre' : 'front-left corner';
    doc.font(BOLD).fontSize(7.2).fillColor(COLORS.ink)
      .text(T(`X ${ct.x!.display}  ·  Y ${ct.y!.display}`), x0, bottom + 28, { width: w, continued: true })
      .font(REG).fillColor(COLORS.muted)
      .text(T(`  (to the ${refWord} of the cutout) · Size ${ct.diameter ? `Ø ${ct.diameter.display}` : `${ct.length!.display} × ${ct.width!.display}`}`));
  }

  // ------------------------------------------------------------------ Footer on every page
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const fy = doc.page.height - 38;
    doc.moveTo(left, fy - 6).lineTo(left + width, fy - 6).lineWidth(0.4).strokeColor(COLORS.line).stroke();
    doc.font(REG).fontSize(7).fillColor(COLORS.muted)
      .text(T(`Artizia Countertop Studio · ${record.reference ?? 'Draft'} · Dimensions as supplied by the client — verify on site before fabrication.`), left, fy, { width: width - 60, lineBreak: false });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, left, fy, { width, align: 'right', lineBreak: false });
    doc.page.margins.bottom = savedBottom;
  }

  doc.end();
  return done;
}

function isDrawable(ct: CutoutRecord, piece: PieceRecord | undefined): boolean {
  if (!piece || piece.shape !== 'rectangular' || !piece.length?.mm || !piece.width?.mm) return false;
  if (ct.reference === 'drawing' || ct.shape === 'custom') return false;
  if (!ct.x || ct.x.mm === null || !ct.y || ct.y.mm === null) return false;
  if (ct.diameter) return ct.diameter.mm !== null;
  return Boolean(ct.length?.mm && ct.width?.mm);
}
