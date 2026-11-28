import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { formatDateTime } from '../format';
import { QrPdf } from './QrPdf';
import type { PdfImageSrc } from './DocumentPdf';

/**
 * A4 summary of a client's request from the public page: who, which surfaces,
 * reference and salesperson, with a live-view QR code on every surface.
 * No prices — those come with the Proforma Invoice the team prepares.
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

const C = { ink: '#1E1C1A', text: '#33302C', muted: '#7A746C', faint: '#A39D94', rule: '#E6E0D6', ruleSoft: '#EFEAE2', gold: '#A8894F', goldDark: '#8A6C3A', beige: '#F7F3EC', head: '#F2EDE4' };

const s = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 58, paddingHorizontal: 36, fontFamily: 'Jost', fontSize: 8.5, color: C.text },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  logo: { width: 148, height: 36.7, objectFit: 'contain', objectPosition: 'left' },
  title: { fontFamily: 'Cormorant', fontWeight: 600, fontSize: 21, letterSpacing: 2.2, color: C.ink, textTransform: 'uppercase', lineHeight: 1.1, textAlign: 'right' },
  headMetaRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 6 },
  headMetaCell: { marginLeft: 16, alignItems: 'flex-end' },
  label: { fontSize: 6.3, fontWeight: 500, letterSpacing: 1.3, color: C.goldDark, textTransform: 'uppercase', marginBottom: 2 },
  headMetaValue: { fontSize: 9, fontWeight: 500, color: C.ink },
  goldRule: { height: 0.8, backgroundColor: C.gold, marginTop: 14, marginBottom: 14, opacity: 0.85 },
  parties: { flexDirection: 'row', marginBottom: 14 },
  party: { flex: 1, paddingRight: 14 },
  partyName: { fontSize: 9.5, fontWeight: 500, color: C.ink, marginBottom: 2, lineHeight: 1.3 },
  partyLine: { fontSize: 7.8, color: C.muted, lineHeight: 1.4 },
  kv: { flexDirection: 'row', marginBottom: 2.5 },
  k: { width: 58, fontSize: 7.4, color: C.muted },
  v: { flex: 1, fontSize: 7.8, color: C.ink, lineHeight: 1.35 },
  thead: { flexDirection: 'row', backgroundColor: C.head, paddingVertical: 5.5, paddingHorizontal: 4, borderRadius: 3.75 },
  th: { fontSize: 6.2, fontWeight: 500, letterSpacing: 0.8, color: C.muted, textTransform: 'uppercase' },
  tr: { flexDirection: 'row', paddingVertical: 6, paddingHorizontal: 4, borderBottomWidth: 0.6, borderBottomColor: C.ruleSoft, alignItems: 'flex-start' },
  td: { fontSize: 7.9, color: C.text, lineHeight: 1.35 },
  tdSub: { fontSize: 6.6, color: C.faint, marginTop: 1.5 },
  prodName: { fontSize: 9, fontWeight: 500, color: C.ink, lineHeight: 1.3 },
  swatch: { width: 40, height: 40, borderRadius: 3.75, objectFit: 'cover' },
  swatchEmpty: { width: 40, height: 40, borderRadius: 3.75, backgroundColor: C.beige },
  empty: { backgroundColor: C.beige, borderRadius: 3.75, paddingVertical: 14, paddingHorizontal: 12, fontSize: 8.2, color: C.muted, textAlign: 'center' },
  section: { marginTop: 14 },
  boxText: { fontSize: 7.8, color: C.text, lineHeight: 1.45 },
  note: { marginTop: 16, backgroundColor: C.beige, borderRadius: 3.75, paddingVertical: 8, paddingHorizontal: 10 },
  footer: { position: 'absolute', bottom: 24, left: 36, right: 36, flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 0.6, borderTopColor: C.rule, paddingTop: 7 },
  footText: { fontSize: 6.6, color: C.faint, letterSpacing: 0.4 },
  running: { position: 'absolute', top: 14, left: 36, right: 36, flexDirection: 'row', justifyContent: 'space-between' },
});

// content width 523pt
const W = { n: 14, img: 48, qr: 0, prod: 196, code: 46, size: 86, thk: 64, slabs: 69 };
const WQ = { n: 14, img: 48, qr: 50, prod: 150, code: 44, size: 84, thk: 64, slabs: 69 };

const typeLabel = (t: string | null) => (t === 'Individual' ? 'Homeowner' : t);

function Kv({ k, v }: { k: string; v: string | null | undefined }) {
  if (!v) return null;
  return (
    <View style={s.kv}>
      <Text style={s.k}>{k}</Text>
      <Text style={s.v}>{v}</Text>
    </View>
  );
}

export function RequestPdf({ m, images, logo }: { m: RequestModel; images: Map<string, PdfImageSrc>; logo: PdfImageSrc | null }) {
  const c = m.company;
  const live = m.items.some((it) => it.tileUrl);
  const w = live ? WQ : W;
  const place = [m.client.city, m.client.state].filter(Boolean).join(', ');
  const addr = (c.address || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const hasRef = m.reference || m.salesperson.name || m.salesperson.phone;
  // with a salesperson on the request, follow-ups go to them only
  const spPhone = (m.salesperson.phone || '').replace(/\D/g, '').length >= 10 ? m.salesperson.phone : null;

  return (
    <Document title={`${REQUEST_TITLE} ${m.ref}`} author={c.displayName} creator="Artizia Sales" producer="Artizia Sales">
      <Page size="A4" style={s.page} wrap>
        <View style={s.footer} fixed>
          <Text style={s.footText}>{(c.displayName || 'ARTIZIA').toUpperCase()} · {c.tagline}{c.website ? ` · ${c.website}` : ''}</Text>
          <Text style={s.footText}>{REQUEST_TITLE} {m.ref}</Text>
          <Text style={s.footText} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
        <View style={s.running} fixed render={({ pageNumber }) => (pageNumber > 1 ? (
          <>
            <Text style={[s.footText, { color: C.goldDark, letterSpacing: 2 }]}>{(c.displayName || 'ARTIZIA').toUpperCase()}</Text>
            <Text style={s.footText}>{REQUEST_TITLE} · {m.ref}</Text>
          </>
        ) : null)} />

        <View style={s.header}>
          {logo ? <Image src={logo as any} style={s.logo} /> : <Text style={[s.title, { textAlign: 'left' }]}>{c.displayName}</Text>}
          <View>
            <Text style={s.title}>{REQUEST_TITLE}</Text>
            <View style={s.headMetaRow}>
              <View style={s.headMetaCell}><Text style={s.label}>Request No.</Text><Text style={s.headMetaValue}>{m.ref}</Text></View>
              <View style={s.headMetaCell}><Text style={s.label}>Date</Text><Text style={s.headMetaValue}>{formatDateTime(m.createdAt)}</Text></View>
            </View>
          </View>
        </View>
        <View style={s.goldRule} />

        <View style={s.parties}>
          <View style={s.party}>
            <Text style={s.label}>Client</Text>
            <Text style={s.partyName}>{m.client.name}</Text>
            {m.client.company ? <Text style={s.partyLine}>{m.client.company}</Text> : null}
            {place ? <Text style={s.partyLine}>{place}</Text> : null}
            <Text style={s.partyLine}>{[m.client.phone, m.client.email].filter(Boolean).join('  ·  ')}</Text>
            {m.client.clientType ? <Text style={s.partyLine}>{typeLabel(m.client.clientType)}</Text> : null}
          </View>
          <View style={s.party}>
            <Text style={s.label}>Reference &amp; salesperson</Text>
            {hasRef ? (
              <>
                <Kv k="Reference" v={m.reference} />
                <Kv k="Salesperson" v={m.salesperson.name} />
                <Kv k="Contact no." v={m.salesperson.phone} />
              </>
            ) : <Text style={s.partyLine}>—</Text>}
          </View>
          <View style={[s.party, { paddingRight: 0 }]}>
            <Text style={s.label}>From</Text>
            <Text style={s.partyName}>{c.legalName || c.displayName}</Text>
            {addr.map((l, i) => <Text key={i} style={s.partyLine}>{l}</Text>)}
            {[c.phone, c.email].filter(Boolean).length ? <Text style={s.partyLine}>{[c.phone, c.email].filter(Boolean).join('  ·  ')}</Text> : null}
            {c.website ? <Text style={s.partyLine}>{c.website}</Text> : null}
          </View>
        </View>

        <Text style={[s.label, { marginBottom: 5 }]}>Surfaces selected ({m.items.length})</Text>
        {m.items.length ? (
          <View>
            <View style={s.thead} fixed>
              <Text style={[s.th, { width: w.n }]}>#</Text>
              <Text style={[s.th, { width: w.img }]}>Image</Text>
              {live ? <Text style={[s.th, { width: w.qr }]}>Live view</Text> : null}
              <Text style={[s.th, { width: w.prod }]}>Surface</Text>
              <Text style={[s.th, { width: w.code }]}>Code</Text>
              <Text style={[s.th, { width: w.size }]}>Slab size</Text>
              <Text style={[s.th, { width: w.thk }]}>Thickness</Text>
              <Text style={[s.th, { width: w.slabs, textAlign: 'right' }]}>Slabs</Text>
            </View>
            {m.items.map((it, i) => {
              const src = it.image ? images.get(it.image) : undefined;
              return (
                <View key={i} style={s.tr} wrap={false}>
                  <Text style={[s.td, { width: w.n, color: C.faint }]}>{i + 1}</Text>
                  <View style={{ width: w.img }}>{src ? <Image src={src as any} style={s.swatch} /> : <View style={s.swatchEmpty} />}</View>
                  {live ? <View style={{ width: w.qr }}>{it.tileUrl ? <QrPdf value={it.tileUrl} size={42} ecc="L" border={1} /> : null}</View> : null}
                  <View style={{ width: w.prod, paddingRight: 6 }}>
                    <Text style={s.prodName}>{it.name}</Text>
                    {[it.collection ? `${it.collection} Collection` : null, it.finish].filter(Boolean).length ? (
                      <Text style={s.tdSub}>{[it.collection ? `${it.collection} Collection` : null, it.finish].filter(Boolean).join(' · ')}</Text>
                    ) : null}
                  </View>
                  <Text style={[s.td, { width: w.code }]}>{it.code || '—'}</Text>
                  <Text style={[s.td, { width: w.size, paddingRight: 4 }]}>{it.size || '—'}</Text>
                  <Text style={[s.td, { width: w.thk }]}>{it.thickness || '—'}</Text>
                  <Text style={[s.td, { width: w.slabs, textAlign: 'right' }]}>{it.slabs ? String(it.slabs) : 'To advise'}</Text>
                </View>
              );
            })}
          </View>
        ) : (
          <Text style={s.empty}>No surfaces selected yet — {spPhone && m.salesperson.name ? m.salesperson.name : 'the Artizia team'} will suggest surfaces for you.</Text>
        )}

        {m.message ? (
          <View style={s.section} wrap={false}>
            <Text style={s.label}>About the project</Text>
            <Text style={s.boxText}>{m.message}</Text>
          </View>
        ) : null}

        <View style={s.note} wrap={false}>
          <Text style={s.label}>What happens next</Text>
          <Text style={s.boxText}>
            {spPhone
              ? `Your Artizia salesperson ${m.salesperson.name || ''} will contact ${m.client.name.split(' ')[0]} on ${m.client.phone} and send the Proforma Invoice with prices, taxes and delivery. For anything about this request, please contact ${m.salesperson.name || 'your salesperson'} on ${spPhone}.`.replace(/\s+/g, ' ')
              : `The Artizia team will contact ${m.client.name.split(' ')[0]} on ${m.client.phone} and send the Proforma Invoice with prices, taxes and delivery.`}
            {live ? ' Scan a QR code with your phone camera to see the surface live in a room.' : ''}
          </Text>
        </View>
      </Page>
    </Document>
  );
}

export function requestFileName(m: RequestModel): string {
  const client = (m.client.name || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `Artizia-Proforma-Request-${m.ref}${client ? `-${client}` : ''}.pdf`;
}
