import type { RenderModel } from '@shared/types';
import type { PdfImageSrc } from '@shared/pdf/DocumentPdf';
import type { RequestModel } from '@shared/pdf/RequestPdf';
import type { QrLabel } from '@shared/pdf/QrLabelsPdf';
import { upl } from './api';

/**
 * Builds the A4 PDF in the browser with the same template the Node server used
 * (shared/pdf/DocumentPdf.tsx), so it also works on PHP shared hosting.
 * The PDF engine is loaded only when someone downloads, prints or shares.
 */
let fontsReady = false;

async function toDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!/^image\/(png|jpe?g)$/i.test(blob.type)) return null; // the PDF engine reads PNG and JPEG
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(typeof r.result === 'string' ? r.result : null);
      r.onerror = () => resolve(null);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** The PDF engine (loaded on first use) with the Artizia fonts registered. */
async function engine() {
  const [{ Font, pdf }, { createElement }] = await Promise.all([import('@react-pdf/renderer'), import('react')]);
  if (!fontsReady) {
    Font.register({
      family: 'Jost',
      fonts: [
        { src: '/fonts/Jost-300.ttf', fontWeight: 300 },
        { src: '/fonts/Jost-400.ttf', fontWeight: 400 },
        { src: '/fonts/Jost-500.ttf', fontWeight: 500 },
        { src: '/fonts/Jost-600.ttf', fontWeight: 600 },
      ],
    });
    Font.register({
      family: 'Cormorant',
      fonts: [
        { src: '/fonts/Cormorant-500.ttf', fontWeight: 500 },
        { src: '/fonts/Cormorant-600.ttf', fontWeight: 600 },
        { src: '/fonts/Cormorant-500i.ttf', fontWeight: 500, fontStyle: 'italic' },
      ],
    });
    Font.registerHyphenationCallback((word) => [word]);
    fontsReady = true;
  }
  return { pdf, createElement };
}

const logoFor = (logo: string | null | undefined) => toDataUrl(logo ? upl(logo) : '/brand/logo-full-dark.png');

async function loadImages(paths: (string | null | undefined)[]) {
  const images = new Map<string, PdfImageSrc>();
  await Promise.all([...new Set(paths.filter(Boolean) as string[])].map(async (rel) => {
    const src = await toDataUrl(upl(rel));
    if (src) images.set(rel, src);
  }));
  return images;
}

/** Proforma / Invoice */
export async function buildPdf(m: RenderModel): Promise<{ blob: Blob; name: string }> {
  const [{ pdf, createElement }, { DocumentPdf }, { pdfFileName, pdfImagePaths }] = await Promise.all([
    engine(), import('@shared/pdf/DocumentPdf'), import('@shared/pdf/filename'),
  ]);
  const [images, logo, signature] = await Promise.all([
    loadImages(pdfImagePaths(m)),
    logoFor(m.company.logo),
    m.company.signature ? toDataUrl(upl(m.company.signature)) : Promise.resolve(null),
  ]);
  const blob = await pdf(createElement(DocumentPdf, { m, images, logo, signature }) as any).toBlob();
  return { blob, name: pdfFileName(m) };
}

/** A client's request from the public page (surfaces, reference, salesperson, live-view QR codes). */
export async function buildRequestPdf(m: RequestModel): Promise<{ blob: Blob; name: string }> {
  const [{ pdf, createElement }, { RequestPdf, requestFileName }] = await Promise.all([engine(), import('@shared/pdf/RequestPdf')]);
  const [images, logo] = await Promise.all([loadImages(m.items.map((it) => it.image)), logoFor(m.company.logo)]);
  const blob = await pdf(createElement(RequestPdf, { m, images, logo }) as any).toBlob();
  return { blob, name: requestFileName(m) };
}

/** Printable sheets of live-view QR labels for samples and slabs. */
export async function buildQrLabelsPdf(labels: QrLabel[], companyLogo: string | null): Promise<Blob> {
  const [{ pdf, createElement }, { QrLabelsPdf }] = await Promise.all([engine(), import('@shared/pdf/QrLabelsPdf')]);
  const logo = await logoFor(companyLogo);
  return pdf(createElement(QrLabelsPdf, { labels, logo }) as any).toBlob();
}

/** Opens the print dialog for a PDF (falls back to a new tab). */
export function printBlob(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const iframe = Object.assign(document.createElement('iframe'), { src: url });
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);
  iframe.onload = () => {
    try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); } catch { window.open(url, '_blank'); }
    setTimeout(() => { iframe.remove(); URL.revokeObjectURL(url); }, 60_000);
  };
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
