/**
 * A client's request from the public page — the model and the wording shared by the
 * PDF (shared/pdf/RequestPdf.tsx) and the printable page used when a phone cannot
 * build PDFs (web/src/components/RequestSheet.tsx). No PDF engine imports here.
 */
export const REQUEST_TITLE = 'Proforma Request';

export interface RequestModel {
  ref: string;
  createdAt: string; // SQLite UTC "YYYY-MM-DD HH:MM:SS" or ISO
  company: { displayName: string; tagline: string; legalName?: string; address?: string; phone: string; email: string; website: string; logo: string | null };
  client: { name: string; phone: string; email: string | null; company: string | null; city: string | null; state: string | null; clientType: string | null };
  reference: string | null;
  salesperson: { name: string | null; phone: string | null };
  message: string | null;
  items: { name: string; code: string | null; collection: string | null; size: string | null; thickness: string | null; finish: string | null; slabs: number | null; image: string | null; tileUrl: string | null }[];
}

export const requestTypeLabel = (t: string | null) => (t === 'Individual' ? 'Homeowner' : t);

/** The salesperson's number when it is complete — follow-ups then go to them only. */
export const requestSpPhone = (m: RequestModel) => ((m.salesperson.phone || '').replace(/\D/g, '').length >= 10 ? m.salesperson.phone : null);

export const requestHasLive = (m: RequestModel) => m.items.some((it) => it.tileUrl);

export const requestItemSub = (it: RequestModel['items'][number]) =>
  [it.collection ? `${it.collection} Collection` : null, it.finish].filter(Boolean).join(' · ');

export function requestEmptyText(m: RequestModel): string {
  const sp = requestSpPhone(m) && m.salesperson.name ? m.salesperson.name : 'the Artizia team';
  return `No surfaces selected yet — ${sp} will suggest surfaces for you.`;
}

export function requestNextSteps(m: RequestModel): string {
  const spPhone = requestSpPhone(m);
  const first = m.client.name.split(' ')[0];
  const text = spPhone
    ? `Your Artizia salesperson ${m.salesperson.name || ''} will contact ${first} on ${m.client.phone} and send the Proforma Invoice with prices, taxes and delivery. For anything about this request, please contact ${m.salesperson.name || 'your salesperson'} on ${spPhone}.`.replace(/\s+/g, ' ')
    : `The Artizia team will contact ${first} on ${m.client.phone} and send the Proforma Invoice with prices, taxes and delivery.`;
  return text + (requestHasLive(m) ? ' Scan a QR code with your phone camera to see the surface live in a room.' : '');
}

export function requestFileName(m: RequestModel): string {
  const client = (m.client.name || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `Artizia-Proforma-Request-${m.ref}${client ? `-${client}` : ''}.pdf`;
}
