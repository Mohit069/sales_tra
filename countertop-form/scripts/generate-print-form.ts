/**
 * Generates the printable A4 order form that is sent to clients as a hard copy.
 *
 *   npm run print:form
 *
 * Writes:
 *   print/artizia-order-form-a4.html  — open in a browser and print (A4, 100 %, no margins)
 *   print/artizia-order-form-a4.pdf   — ready-to-print / ready-to-send PDF
 *
 * Page 1 is the order form. Page 2 is a large square, centred on the page and split
 * into three equal areas.
 *
 * The header shows the Artizia logo from print/assets/artizia-logo.png (replace that
 * file to update it). The edge drawings come from config/edge-profiles.json (the same
 * drawings the web form uses). If config/catalogue.json lists thicknesses, they are
 * printed as tick boxes; otherwise the client writes the thickness in.
 *
 * Type is Open Sans, embedded from public/fonts/ (the same files the web form uses).
 *
 * The PDF is rendered by Playwright. It uses Playwright's bundled Chromium, or the
 * browser named in PW_CHANNEL (e.g. PW_CHANNEL=msedge), falling back to Edge.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Catalogue, EdgeProfile } from '../shared/types.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'print');

/** The four edges shown on the printed form, in this order. */
const PRINT_EDGES = ['eased', 'rounded-top-bottom', 'half-bullnose', 'full-bullnose'];
const DIMENSION_ROWS = 5;
const LOGO_FILE = 'print/assets/artizia-logo.png';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function readJson<T>(rel: string): T {
  return JSON.parse(readFileSync(path.join(root, rel), 'utf8')) as T;
}

function fontData(rel: string) {
  return `data:font/woff2;base64,${readFileSync(path.join(root, rel)).toString('base64')}`;
}

function imageData(rel: string) {
  const ext = path.extname(rel).toLowerCase();
  const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' }[ext];
  if (!mime) throw new Error(`Unsupported logo file type: ${rel}`);
  return `data:${mime};base64,${readFileSync(path.join(root, rel)).toString('base64')}`;
}

// ---------------------------------------------------------------- data
const edgeFile = readJson<EdgeProfile[] | { profiles: EdgeProfile[] }>('config/edge-profiles.json');
const allEdges = Array.isArray(edgeFile) ? edgeFile : edgeFile.profiles;
const edges = PRINT_EDGES.map((id) => {
  const e = allEdges.find((p) => p.id === id);
  if (!e?.path) throw new Error(`Edge profile "${id}" (with a drawing path) is missing from config/edge-profiles.json`);
  return e;
});

const catalogue = readJson<Catalogue>(process.env.CATALOGUE_PATH ? path.relative(root, process.env.CATALOGUE_PATH) : 'config/catalogue.json');
const thicknesses = (catalogue.thicknessesMm ?? []).filter((n) => Number.isFinite(n) && n > 0);

// ---------------------------------------------------------------- pieces
const box = '<span class="box" aria-hidden="true"></span>';

const field = (label: string, cls = '', unit = '') => `
      <div class="field ${cls}"><span class="field__label">${esc(label)}</span>${unit ? `<span class="field__unit">${esc(unit)}</span>` : ''}</div>`;

const sectionHead = (n: number, title: string, aside = '') => `
      <div class="sec__head">
        <span class="sec__num">${n}</span>
        <h2>${esc(title)}</h2>
        <span class="sec__rule"></span>${aside ? `\n        <div class="sec__aside">${aside}</div>` : ''}
      </div>`;

const dimensionRows = Array.from({ length: DIMENSION_ROWS }, (_, i) => `
          <tr><td class="num">${i + 1}</td><td></td><td></td></tr>`).join('');

const thicknessBody = thicknesses.length
  ? `<div class="ticks">${thicknesses.map((t) => `<span class="tick">${box}${t} mm</span>`).join('')}
        <span class="tick tick--other">${box}Other <span class="blank"></span> mm</span></div>`
  : `<div class="row row--thickness">${field('Thickness', '', 'mm')}</div>`;

const edgeCards = edges.map((e) => `
        <div class="edge">
          <svg class="edge__art" viewBox="-3 -3 108 62" aria-hidden="true"><path d="${esc(e.path!)}"/></svg>
          <div class="edge__name">${box}<span>${esc(e.name)}</span></div>
        </div>`).join('');

// ---------------------------------------------------------------- page
const css = `
@font-face { font-family: 'openSans'; font-weight: 300 800; font-style: normal; src: url(${fontData('public/fonts/open-sans-latin-wght-normal.woff2')}) format('woff2'); }

@page { size: A4; margin: 0; }
:root { --ink: #111111; --ink-2: #3d3d3d; --muted: #666666; --line: #9e9e9e; --line-soft: #d9d9d9; --accent: #000000; --tint: #f3f3f3; --slab: #e8e8e8; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: openSans, "openSans Fallback", sans-serif; color: var(--ink); font-size: 8.6pt; line-height: 1.3;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #ffffff; }
.sheet { width: 210mm; height: 297mm; margin: 0 auto; padding: 11mm 13mm 9mm; background: #fff; overflow: hidden;
  display: flex; flex-direction: column; gap: 6.5mm; break-inside: avoid; }
.sheet + .sheet { break-before: page; }
@media screen { body { padding: 8mm 0; } .sheet { border: 1px solid #dddddd; } .sheet + .sheet { margin-top: 8mm; } }
@media print { body { background: none; } .sheet { margin: 0; box-shadow: none; } }

/* masthead: logo only */
.mast { display: flex; justify-content: center; padding-bottom: 4.5mm; border-bottom: 0.5mm solid var(--ink); }
.logo { display: block; height: 17mm; width: auto; }

/* sections */
.sec { display: flex; flex-direction: column; gap: 2.6mm; }
.sec__head { display: flex; align-items: center; gap: 2.4mm; }
.sec__num { flex: none; width: 5.4mm; height: 5.4mm; border-radius: 50%; background: var(--accent); color: #fff; font-size: 7.6pt; font-weight: 700; display: grid; place-items: center; }
h2 { font-weight: 700; font-size: 11.5pt; margin: 0; line-height: 1; white-space: nowrap; letter-spacing: -0.01em; }
.sec__rule { flex: 1; height: 0; border-top: 0.25mm solid var(--line-soft); }
.sec__aside { display: flex; align-items: center; gap: 3.5mm; font-size: 7.8pt; color: var(--ink-2); white-space: nowrap; }
.sec__aside .hint { color: var(--muted); font-size: 7.4pt; }

.row { display: flex; gap: 3mm; }
.field { position: relative; flex: 1; height: 13.5mm; border: 0.3mm solid var(--line); border-radius: 1.4mm; padding: 1.3mm 2.4mm; }
.field__unit { position: absolute; right: 2.8mm; bottom: 2mm; font-size: 9.4pt; color: var(--ink-2); }
.field__label { display: block; font-size: 7pt; font-weight: 600; letter-spacing: 0.02em; color: var(--muted); }
.w-slabs { flex: 0 0 42mm; }
.w-email { flex: 1.45; }
.row--thickness .field { flex: 0 0 56mm; }

.box { flex: none; display: inline-block; width: 3.6mm; height: 3.6mm; border: 0.35mm solid var(--ink); border-radius: 0.6mm; background: #fff; vertical-align: middle; }
.tick { display: inline-flex; align-items: center; gap: 1.5mm; font-size: 8.8pt; }
.ticks { display: flex; flex-wrap: wrap; gap: 3mm 7mm; padding: 1mm 0; }
.blank { display: inline-block; width: 18mm; border-bottom: 0.3mm solid var(--line); height: 3.6mm; }

/* dimensions table */
.grid-table { width: 100%; border-collapse: separate; border-spacing: 0; border: 0.3mm solid var(--line); border-radius: 1.4mm; overflow: hidden; table-layout: fixed; }
.grid-table th { background: var(--tint); text-align: left; font-size: 7pt; font-weight: 600; letter-spacing: 0.02em; color: var(--ink-2); padding: 1.8mm 2.4mm; border-bottom: 0.3mm solid var(--line); }
.grid-table td { border-top: 0.25mm solid var(--line-soft); height: 11.5mm; padding: 0 2.4mm; vertical-align: middle; }
.grid-table tr:first-child td { border-top: 0; }
.grid-table th + th, .grid-table td + td { border-left: 0.25mm solid var(--line-soft); }
.grid-table .num { text-align: center; color: var(--muted); font-weight: 600; font-size: 8.4pt; }
.col-num { width: 16mm; }

/* edges */
.edges { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
.edge { border: 0.3mm solid var(--line); border-radius: 1.6mm; padding: 3mm 2.4mm 2.6mm; display: flex; flex-direction: column; gap: 2.6mm; }
.edge__art { width: 100%; height: 20mm; }
.edge__art path { fill: var(--slab); stroke: var(--ink); stroke-width: 1.5; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.edge__name { display: flex; align-items: center; gap: 1.6mm; font-size: 8.4pt; font-weight: 600; white-space: nowrap; border-top: 0.25mm solid var(--line-soft); padding-top: 2.2mm; }

.foot { margin-top: auto; display: flex; justify-content: space-between; font-size: 7pt; color: var(--muted); border-top: 0.25mm solid var(--line-soft); padding-top: 2mm; letter-spacing: 0.02em; }

/* page 2: large square, centred on the page, split into three equal areas */
.sheet--square { justify-content: center; align-items: center; }
.square { width: 184mm; height: 184mm; flex: none; border: 0.4mm solid var(--ink); border-radius: 1.6mm; overflow: hidden;
  display: grid; grid-template-rows: repeat(3, 1fr); }
.square__area { display: flex; justify-content: center; align-items: center; }
.square__area + .square__area { border-top: 0.3mm solid var(--line); }
`;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Artizia — Quartz Countertop Order Form (A4)</title>
<style>${css}</style>
</head>
<body>
  <div class="sheet">
    <header class="mast">
      <img class="logo" src="${imageData(LOGO_FILE)}" alt="Artizia — Quartz Masterpieces">
    </header>

    <section class="sec">${sectionHead(1, 'Client details')}
      <div class="row">${field('Name')}
      </div>
      <div class="row">${field('Mobile number')}${field('Email', 'w-email')}
      </div>
    </section>

    <section class="sec">${sectionHead(2, 'Product')}
      <div class="row">${field('Product name')}${field('Slabs', 'w-slabs')}
      </div>
    </section>

    <section class="sec">${sectionHead(3, 'Dimensions', '<span class="hint">All sizes in mm</span>')}
      <table class="grid-table">
        <colgroup><col class="col-num"><col><col></colgroup>
        <thead><tr><th>Piece</th><th>End to End</th><th>Width</th></tr></thead>
        <tbody>${dimensionRows}
        </tbody>
      </table>
    </section>

    <section class="sec">${sectionHead(4, 'Thickness')}
      ${thicknessBody}
    </section>

    <section class="sec">${sectionHead(5, 'Edge profile', '<span class="hint">Tick one · drawings show the cross-section of the front edge</span>')}
      <div class="edges">${edgeCards}
      </div>
    </section>

    <footer class="foot"><span>Artizia · Engineered Quartz Surfaces</span><span>Quartz Countertop Order Form · A4</span></footer>
  </div>

  <div class="sheet sheet--square">
    <div class="square">
      <div class="square__area"></div>
      <div class="square__area"></div>
      <div class="square__area"></div>
    </div>
  </div>
</body>
</html>
`;
const SHEETS = (html.match(/class="sheet[ "]/g) ?? []).length;

mkdirSync(outDir, { recursive: true });
const htmlPath = path.join(outDir, 'artizia-order-form-a4.html');
const pdfPath = path.join(outDir, 'artizia-order-form-a4.pdf');
writeFileSync(htmlPath, html);

// ---------------------------------------------------------------- PDF
const { chromium } = await import('@playwright/test');
async function launch() {
  if (process.env.PW_CHANNEL) return chromium.launch({ channel: process.env.PW_CHANNEL });
  try {
    return await chromium.launch();
  } catch {
    return chromium.launch({ channel: 'msedge' });
  }
}
const browser = await launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.emulateMedia({ media: 'print' });
  const overflows = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.sheet')].map((s) => s.scrollHeight - s.clientHeight));
  overflows.forEach((px, i) => {
    if (px > 1) throw new Error(`Page ${i + 1} is ${px}px taller than an A4 page — reduce rows or spacing.`);
  });
  await page.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true });

  // Optional preview images, one per page: PRINT_FORM_PREVIEW=/path/preview.png → preview-p1.png, preview-p2.png
  const previewPath = process.env.PRINT_FORM_PREVIEW;
  if (previewPath) {
    await page.setViewportSize({ width: 794, height: 1123 });
    const sheets = page.locator('.sheet');
    for (let i = 0; i < SHEETS; i++) {
      await sheets.nth(i).screenshot({ path: previewPath.replace(/(\.png)?$/i, `-p${i + 1}.png`) });
    }
  }
} finally {
  await browser.close();
}

const pages = (readFileSync(pdfPath, 'latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
console.log(`Wrote ${path.relative(root, htmlPath)}`);
console.log(`Wrote ${path.relative(root, pdfPath)} (${pages} page${pages === 1 ? '' : 's'}, A4)`);
if (pages !== SHEETS) {
  console.error(`Expected ${SHEETS} pages but the PDF has ${pages} — a page no longer fits on A4.`);
  process.exitCode = 1;
}
