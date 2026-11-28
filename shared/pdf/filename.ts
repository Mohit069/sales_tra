import type { RenderModel } from '../types';

/** "Artizia-Proforma-PI-26-27-0001-Mehta-Design-Studio.pdf" */
export function pdfFileName(m: RenderModel): string {
  const kind = m.doc.type === 'proforma' ? 'Proforma' : 'Invoice';
  const num = (m.doc.number || 'Draft').replace(/[^A-Za-z0-9-]+/g, '-');
  const client = (m.doc.client.name || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `Artizia-${kind}-${num}${client ? `-${client}` : ''}.pdf`;
}

/** Uploaded images the PDF needs (table swatches + showcase photos). */
export function pdfImagePaths(m: RenderModel): string[] {
  const wanted = new Set<string>();
  for (const it of m.doc.items) if (it.imageSwatch) wanted.add(it.imageSwatch);
  if (m.doc.type === 'proforma' && m.doc.showShowcase) for (const p of m.showcase) { if (p.slab) wanted.add(p.slab); if (p.closeup) wanted.add(p.closeup); }
  return [...wanted];
}
