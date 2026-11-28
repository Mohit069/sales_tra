import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { QrPdf } from './QrPdf';
import type { PdfImageSrc } from './DocumentPdf';

/** A4 sheets of cut-out labels (12 per page) to stick on samples and slabs: name, code and a live-view QR code. */
export interface QrLabel { name: string; code: string | null; collection: string | null; url: string }

const s = StyleSheet.create({
  page: { padding: 24, fontFamily: 'Jost', color: '#33302C', flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start' },
  label: {
    width: '33.333%', height: 198, padding: 10, alignItems: 'center', justifyContent: 'center',
    borderWidth: 0.6, borderStyle: 'dashed', borderColor: '#CFC8BC', margin: -0.3,
  },
  logo: { width: 78, height: 19.3, objectFit: 'contain', marginBottom: 6 },
  brand: { fontSize: 7, letterSpacing: 2.4, color: '#8A6C3A', marginBottom: 6 },
  name: { fontFamily: 'Cormorant', fontWeight: 600, fontSize: 15, color: '#1E1C1A', marginTop: 6, textAlign: 'center', lineHeight: 1.1 },
  meta: { fontSize: 7.2, color: '#7A746C', marginTop: 2, textAlign: 'center' },
  hint: { fontSize: 6.4, color: '#A39D94', marginTop: 3, letterSpacing: 0.3, textAlign: 'center' },
});

export function QrLabelsPdf({ labels, logo }: { labels: QrLabel[]; logo: PdfImageSrc | null }) {
  const pages: QrLabel[][] = [];
  for (let i = 0; i < labels.length; i += 12) pages.push(labels.slice(i, i + 12));
  return (
    <Document title="Artizia live-view QR labels" creator="Artizia Sales" producer="Artizia Sales">
      {pages.map((page, pi) => (
        <Page key={pi} size="A4" style={s.page}>
          {page.map((l, i) => (
            <View key={i} style={s.label} wrap={false}>
              {logo ? <Image src={logo as any} style={s.logo} /> : <Text style={s.brand}>ARTIZIA</Text>}
              <QrPdf value={l.url} size={106} ecc="M" border={2} />
              <Text style={s.name}>{l.name}</Text>
              <Text style={s.meta}>{[l.code ? `No. ${l.code}` : null, l.collection].filter(Boolean).join('  ·  ')}</Text>
              <Text style={s.hint}>Scan to see it live in a room</Text>
            </View>
          ))}
        </Page>
      ))}
    </Document>
  );
}
