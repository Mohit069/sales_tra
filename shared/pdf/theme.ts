/**
 * Look of every PDF (Proforma / Invoice, Proforma Request, QR labels) — the same as the app:
 * Open Sans, black, white and greys. Registered as "openSans" by web/src/lib/pdf.ts and server/pdf/render.ts.
 */
export const PDF_FONT = 'openSans';

export const C = {
  ink: '#111111', // headings, values, totals
  text: '#333333', // body text
  muted: '#666666', // labels, secondary text
  faint: '#8F8F8F', // footers, empty values
  rule: '#E5E5E5', // borders
  ruleSoft: '#EEEEEE', // row dividers
  accent: '#111111', // the strong rules: under the header, around the grand total
  label: '#666666', // small uppercase labels
  panel: '#F5F5F5', // shaded boxes
  head: '#F2F2F2', // table header band
} as const;

/** Font files, one per weight (300 uses the regular file). */
export const PDF_FONT_FILES = [
  { file: 'OpenSans-400.ttf', fontWeight: 300 },
  { file: 'OpenSans-400.ttf', fontWeight: 400 },
  { file: 'OpenSans-500.ttf', fontWeight: 500 },
  { file: 'OpenSans-600.ttf', fontWeight: 600 },
  { file: 'OpenSans-700.ttf', fontWeight: 700 },
] as const;
