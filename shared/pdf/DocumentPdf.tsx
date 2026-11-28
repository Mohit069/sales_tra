import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import type { RenderModel } from '../types';
import {
  bankLines, companyContact, companyLines, detailMeta, discountText, documentNumber, documentTitle, headerMeta, money,
  partyContact, partyLines, productSubline, qtyText, showTaxSummary, signatoryCompany, summaryBlocks, textBlocks, tileLinks, totalInWords, totalRows,
} from '../render';
import { formatNumber } from '../format';
import { QrPdf } from './QrPdf';

/** An image for the PDF: file bytes (server) or a URL / data: URI (browser). */
export type PdfImageSrc = string | { data: Uint8Array; format: 'png' | 'jpg' };
export type ImageMap = Map<string, PdfImageSrc>;

const C = {
  ink: '#1E1C1A',
  text: '#33302C',
  muted: '#7A746C',
  faint: '#A39D94',
  rule: '#E6E0D6',
  ruleSoft: '#EFEAE2',
  gold: '#A8894F',
  goldDark: '#8A6C3A',
  beige: '#F7F3EC',
  head: '#F2EDE4',
};

const s = StyleSheet.create({
  // NB: no lineHeight here — an inherited lineHeight breaks fixed/absolute text in react-pdf
  page: { paddingTop: 36, paddingBottom: 58, paddingHorizontal: 36, fontFamily: 'Jost', fontSize: 8.5, color: C.text },
  // header
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  logo: { width: 148, height: 36.7, objectFit: 'contain', objectPosition: 'left' },
  titleBox: { alignItems: 'flex-end' },
  title: { fontFamily: 'Cormorant', fontWeight: 600, fontSize: 21, letterSpacing: 2.2, color: C.ink, textTransform: 'uppercase', lineHeight: 1.1 },
  headMetaRow: { flexDirection: 'row', marginTop: 6 },
  headMetaCell: { marginLeft: 16, alignItems: 'flex-end' },
  label: { fontSize: 6.3, fontWeight: 500, letterSpacing: 1.3, color: C.goldDark, textTransform: 'uppercase', marginBottom: 2 },
  headMetaValue: { fontSize: 9, fontWeight: 500, color: C.ink },
  goldRule: { height: 0.8, backgroundColor: C.gold, marginTop: 14, marginBottom: 14, opacity: 0.85 },
  // parties
  parties: { flexDirection: 'row', marginBottom: 12 },
  party: { flex: 1, paddingRight: 14 },
  partyName: { fontSize: 9.5, fontWeight: 500, color: C.ink, marginBottom: 2, lineHeight: 1.3 },
  partyLine: { fontSize: 7.8, color: C.muted, lineHeight: 1.4 },
  partyStrong: { fontSize: 7.8, color: C.text, marginTop: 2 },
  // meta strip
  metaStrip: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: C.beige, borderRadius: 3.75, paddingVertical: 7, paddingHorizontal: 10, marginBottom: 14 },
  metaCell: { marginRight: 22, marginVertical: 2 },
  metaValue: { fontSize: 8.2, color: C.ink },
  // table
  table: { borderTopWidth: 0, marginBottom: 4 },
  thead: { flexDirection: 'row', backgroundColor: C.head, paddingVertical: 5.5, paddingHorizontal: 4, borderRadius: 3.75 },
  th: { fontSize: 6.2, fontWeight: 500, letterSpacing: 0.8, color: C.muted, textTransform: 'uppercase' },
  tr: { flexDirection: 'row', paddingVertical: 6, paddingHorizontal: 4, borderBottomWidth: 0.6, borderBottomColor: C.ruleSoft, alignItems: 'flex-start' },
  td: { fontSize: 7.9, color: C.text, lineHeight: 1.35 },
  tdSub: { fontSize: 6.6, color: C.faint, marginTop: 1.5 },
  prodName: { fontSize: 8.6, fontWeight: 500, color: C.ink, lineHeight: 1.3 },
  prodNote: { fontSize: 6.8, color: C.muted, marginTop: 2.5, lineHeight: 1.35 },
  swatch: { width: 34, height: 34, borderRadius: 3.75, objectFit: 'cover' },
  swatchEmpty: { width: 34, height: 34, borderRadius: 3.75, backgroundColor: C.beige },
  customTag: { fontSize: 5.6, fontWeight: 500, letterSpacing: 0.8, color: C.goldDark, marginTop: 2 },
  // bottom
  bottom: { flexDirection: 'row', marginTop: 12 },
  leftCol: { flex: 1, paddingRight: 20 },
  rightCol: { width: 216 },
  box: { marginBottom: 10 },
  boxText: { fontSize: 7.8, color: C.text, lineHeight: 1.45 },
  words: { fontSize: 8.2, color: C.ink, fontWeight: 500, lineHeight: 1.4 },
  bankRow: { flexDirection: 'row', marginBottom: 1.5 },
  bankLabel: { width: 62, fontSize: 7.4, color: C.muted },
  bankValue: { flex: 1, fontSize: 7.6, color: C.ink },
  totRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2.6 },
  totLabel: { fontSize: 8.2, color: C.text },
  totValue: { fontSize: 8.2, color: C.ink },
  totMuted: { color: C.muted },
  totSub: { borderTopWidth: 0.6, borderTopColor: C.rule, marginTop: 3, paddingTop: 5 },
  grandRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: C.gold, borderBottomWidth: 1, borderBottomColor: C.gold, marginTop: 6, paddingVertical: 6 },
  grandLabel: { fontFamily: 'Cormorant', fontWeight: 600, fontSize: 13, color: C.ink, letterSpacing: 0.6 },
  grandValue: { fontFamily: 'Jost', fontWeight: 600, fontSize: 11.5, color: C.ink },
  balanceRow: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: C.beige, paddingVertical: 4, paddingHorizontal: 5, marginTop: 4, borderRadius: 3.75 },
  // tax summary
  taxTable: { marginTop: 10, borderTopWidth: 0.6, borderTopColor: C.rule },
  taxRow: { flexDirection: 'row', paddingVertical: 3, borderBottomWidth: 0.6, borderBottomColor: C.ruleSoft },
  taxCell: { flex: 1, fontSize: 7.2, textAlign: 'right' },
  // terms & signatures
  section: { marginTop: 14 },
  sectionTitle: { fontSize: 6.3, fontWeight: 500, letterSpacing: 1.3, color: C.goldDark, textTransform: 'uppercase', marginBottom: 4 },
  terms: { fontSize: 7.3, color: C.muted, lineHeight: 1.5 },
  signRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 },
  signBox: { width: 200 },
  signImg: { height: 32, width: 140, objectFit: 'contain', objectPosition: 'left', marginBottom: 2 },
  signSpace: { height: 34 },
  signLine: { borderTopWidth: 0.7, borderTopColor: C.text, paddingTop: 4 },
  // footer + running header
  footer: { position: 'absolute', bottom: 24, left: 36, right: 36, flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 0.6, borderTopColor: C.rule, paddingTop: 7 },
  footText: { fontSize: 6.6, color: C.faint, letterSpacing: 0.4 },
  running: { position: 'absolute', top: 14, left: 36, right: 36, flexDirection: 'row', justifyContent: 'space-between' },
  // showcase
  scTitle: { fontFamily: 'Cormorant', fontWeight: 600, fontSize: 22, color: C.ink, letterSpacing: 1, lineHeight: 1.2, marginBottom: 4 },
  scSub: { fontSize: 8, color: C.muted, marginBottom: 14 },
  scGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  scCard: { width: 255, marginBottom: 18 },
  scSlab: { width: 255, height: 128, objectFit: 'cover', borderRadius: 3.75 },
  scInfo: { flexDirection: 'row', marginTop: 7 },
  scClose: { width: 44, height: 44, objectFit: 'cover', borderRadius: 3.75, marginRight: 9 },
  scName: { fontFamily: 'Cormorant', fontWeight: 600, fontSize: 14, color: C.ink, lineHeight: 1.1 },
  scMeta: { fontSize: 7, color: C.muted, marginTop: 2 },
  scDesc: { fontSize: 6.9, color: C.muted, marginTop: 3, lineHeight: 1.4 },
});

// column widths (content width 523pt); WQ adds the live-view QR column when a product has a tile-view link
const W = { n: 14, img: 42, qr: 0, prod: 114, code: 36, size: 66, thk: 34, qty: 50, rate: 47, disc: 34, tax: 28, amt: 58 };
const WQ = { n: 12, img: 40, qr: 46, prod: 96, code: 34, size: 56, thk: 32, qty: 47, rate: 44, disc: 30, tax: 28, amt: 58 };

function Img({ map, path, style, empty }: { map: ImageMap; path: string | null | undefined; style: any; empty?: any }) {
  const src = path ? map.get(path) : undefined;
  if (!src) return empty ? <View style={empty} /> : null;
  return <Image src={src as any} style={style} />;
}

function Multiline({ text, style }: { text: string; style: any }) {
  return <Text style={style}>{text}</Text>;
}

/** Footer + running header, repeated on every page of every <Page>. */
function Chrome({ m, title, number }: { m: RenderModel; title: string; number: string }) {
  return (
    <>
        {/* footer (fixed: repeats on every page) */}
      <View style={s.footer} fixed>
        <Text style={s.footText}>{(m.company.displayName || 'ARTIZIA').toUpperCase()} · {m.company.tagline}{m.company.website ? ` · ${m.company.website}` : ''}</Text>
        <Text style={s.footText}>{title} {number}</Text>
        <Text style={s.footText} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
      </View>
      {/* running header on continuation pages */}
      <View style={s.running} fixed render={({ pageNumber }) => (pageNumber > 1 ? (
        <>
          <Text style={[s.footText, { color: C.goldDark, letterSpacing: 2 }]}>{(m.company.displayName || 'ARTIZIA').toUpperCase()}</Text>
          <Text style={s.footText}>{title} · {number}</Text>
        </>
      ) : null)} />
    </>
  );
}

export function DocumentPdf({ m, images, logo, signature }: { m: RenderModel; images: ImageMap; logo: PdfImageSrc | null; signature: PdfImageSrc | null }) {
  const d = m.doc;
  const cur = d.currency;
  const title = documentTitle(m);
  const number = documentNumber(m);
  const rows = totalRows(m);
  const bank = d.showBank ? bankLines(m) : [];
  const blocks = textBlocks(m);
  const showcase = d.type === 'proforma' && d.showShowcase ? m.showcase.filter((p) => p.slab || p.closeup) : [];
  const sameShipping = !d.client.shippingAddress || d.client.shippingAddress === d.client.billingAddress;
  const tiles = tileLinks(m);
  const tileOf = (productId: number | null) => (productId ? tiles.get(productId) ?? null : null);
  const live = d.items.some((it) => tileOf(it.productId));
  const W2 = live ? WQ : W;

  return (
    <Document title={`${title} ${number}`} author={m.company.displayName} creator="Artizia Sales" producer="Artizia Sales">
      <Page size="A4" style={s.page} wrap>
        <Chrome m={m} title={title} number={number} />

        {/* header */}
        <View style={s.header}>
          {logo ? <Image src={logo as any} style={s.logo} /> : <Text style={s.title}>{m.company.displayName}</Text>}
          <View style={s.titleBox}>
            <Text style={s.title}>{title}</Text>
            <View style={s.headMetaRow}>
              {headerMeta(m).map((c) => (
                <View key={c.label} style={s.headMetaCell}>
                  <Text style={s.label}>{c.label}</Text>
                  <Text style={s.headMetaValue}>{c.value}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
        <View style={s.goldRule} />

        {/* parties */}
        <View style={s.parties}>
          <View style={s.party}>
            <Text style={s.label}>From</Text>
            <Text style={s.partyName}>{m.company.legalName || m.company.displayName}</Text>
            {companyLines(m).map((l, i) => <Text key={i} style={s.partyLine}>{l}</Text>)}
            {companyContact(m).length ? <Text style={s.partyLine}>{companyContact(m).slice(0, 2).join('  ·  ')}</Text> : null}
            {companyContact(m)[2] ? <Text style={s.partyLine}>{companyContact(m)[2]}</Text> : null}
            {m.company.gstin ? <Text style={s.partyStrong}>GSTIN: {m.company.gstin}</Text> : null}
            {m.company.pan ? <Text style={s.partyLine}>PAN: {m.company.pan}</Text> : null}
          </View>
          <View style={s.party}>
            <Text style={s.label}>Bill to</Text>
            <Text style={s.partyName}>{d.client.name}</Text>
            {partyLines(d.client, 'billing').map((l, i) => <Text key={i} style={s.partyLine}>{l}</Text>)}
            {partyContact(d.client).length ? <Text style={s.partyLine}>{partyContact(d.client).join('  ·  ')}</Text> : null}
            {d.client.gstin ? <Text style={s.partyStrong}>GSTIN: {d.client.gstin}</Text> : null}
          </View>
          <View style={[s.party, { paddingRight: 0 }]}>
            <Text style={s.label}>Ship to</Text>
            {sameShipping ? (
              <Text style={s.partyLine}>Same as billing address</Text>
            ) : (
              <>
                <Text style={s.partyName}>{d.client.name}</Text>
                {partyLines(d.client, 'shipping').map((l, i) => <Text key={i} style={s.partyLine}>{l}</Text>)}
              </>
            )}
          </View>
        </View>

        <View style={s.metaStrip}>
          {detailMeta(m).map((c) => (
            <View key={c.label} style={s.metaCell}>
              <Text style={s.label}>{c.label}</Text>
              <Text style={s.metaValue}>{c.value}</Text>
            </View>
          ))}
        </View>

        {/* items */}
        <View style={s.table}>
          <View style={s.thead} fixed>
            <Text style={[s.th, { width: W2.n }]}>#</Text>
            <Text style={[s.th, { width: W2.img }]}>Image</Text>
            {live ? <Text style={[s.th, { width: W2.qr }]}>Live view</Text> : null}
            <Text style={[s.th, { width: W2.prod }]}>Product</Text>
            <Text style={[s.th, { width: W2.code }]}>Code</Text>
            <Text style={[s.th, { width: W2.size }]}>Size</Text>
            <Text style={[s.th, { width: W2.thk }]}>Thick.</Text>
            <Text style={[s.th, { width: W2.qty, textAlign: 'right' }]}>Qty</Text>
            <Text style={[s.th, { width: W2.rate, textAlign: 'right' }]}>Rate</Text>
            <Text style={[s.th, { width: W2.disc, textAlign: 'right' }]}>Disc.</Text>
            <Text style={[s.th, { width: W2.tax, textAlign: 'right' }]}>GST</Text>
            <Text style={[s.th, { width: W2.amt, textAlign: 'right' }]}>Amount</Text>
          </View>
          {d.items.map((it, i) => {
            const line = d.totals.lines[i];
            const q = qtyText(it, m);
            return (
              <View key={i} style={s.tr} wrap={false}>
                <Text style={[s.td, { width: W2.n, color: C.faint }]}>{i + 1}</Text>
                <View style={{ width: W2.img }}>
                  <Img map={images} path={it.imageSwatch} style={s.swatch} empty={s.swatchEmpty} />
                </View>
                {live ? (
                  <View style={{ width: W2.qr }}>
                    {tileOf(it.productId) ? <QrPdf value={tileOf(it.productId)!} size={36} ecc="L" border={1} /> : null}
                  </View>
                ) : null}
                <View style={{ width: W2.prod, paddingRight: 6 }}>
                  <Text style={s.prodName}>{it.name}</Text>
                  {productSubline(it) ? <Text style={s.tdSub}>{productSubline(it)}</Text> : null}
                  {it.isCustom ? <Text style={s.customTag}>CUSTOM ITEM</Text> : null}
                  {it.note ? <Text style={s.prodNote}>{it.note}</Text> : null}
                </View>
                <View style={{ width: W2.code }}>
                  <Text style={s.td}>{it.code || '—'}</Text>
                  {it.hsnCode ? <Text style={s.tdSub}>HSN {it.hsnCode}</Text> : null}
                </View>
                <Text style={[s.td, { width: W2.size, paddingRight: 4 }]}>{it.size || '—'}</Text>
                <Text style={[s.td, { width: W2.thk }]}>{it.thickness || '—'}</Text>
                <View style={{ width: W2.qty, alignItems: 'flex-end' }}>
                  <Text style={s.td}>{q.main}</Text>
                  {q.sub ? <Text style={s.tdSub}>{q.sub}</Text> : null}
                </View>
                <Text style={[s.td, { width: W2.rate, textAlign: 'right' }]}>{money(it.rate, cur, false)}</Text>
                <Text style={[s.td, { width: W2.disc, textAlign: 'right' }]}>{discountText(it, line, cur)}</Text>
                <Text style={[s.td, { width: W2.tax, textAlign: 'right' }]}>{d.treatment === 'none' ? '—' : `${formatNumber(it.taxRate, 2)}%`}</Text>
                <Text style={[s.td, { width: W2.amt, textAlign: 'right', fontWeight: 500, color: C.ink }]}>{money(line?.net ?? 0, cur, false)}</Text>
              </View>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 3 }}>
          <Text style={{ fontSize: 6.4, color: C.faint }}>{live ? 'Scan a QR code with your phone camera to see the surface live in a room.' : ''}</Text>
          <Text style={{ fontSize: 6.4, color: C.faint }}>Amounts in {cur}{d.treatment !== 'none' ? ', before GST' : ''}</Text>
        </View>

        {/* summary */}
        <View style={s.bottom} wrap={false}>
          <View style={s.leftCol}>
            <View style={s.box}>
              <Text style={s.label}>Amount in words</Text>
              <Text style={s.words}>{totalInWords(m)}</Text>
            </View>
            {summaryBlocks(m).map((b) => (
              <View key={b.title} style={s.box}>
                <Text style={s.label}>{b.title}</Text>
                <Text style={s.boxText}>{b.text}</Text>
              </View>
            ))}
            {bank.length ? (
              <View style={s.box}>
                <Text style={s.label}>Bank details</Text>
                {bank.map((b) => (
                  <View key={b.label} style={s.bankRow}>
                    <Text style={s.bankLabel}>{b.label}</Text>
                    <Text style={s.bankValue}>{b.value}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
          <View style={s.rightCol}>
            {rows.map((r, i) => r.kind === 'grand' ? (
              <View key={i} style={s.grandRow}>
                <Text style={s.grandLabel}>{r.label}</Text>
                <Text style={s.grandValue}>{r.value}</Text>
              </View>
            ) : r.kind === 'balance' ? (
              <View key={i} style={s.balanceRow}>
                <Text style={[s.totLabel, { fontWeight: 500, color: C.ink }]}>{r.label}</Text>
                <Text style={[s.totValue, { fontWeight: 600 }]}>{r.value}</Text>
              </View>
            ) : (
              <View key={i} style={[s.totRow, r.kind === 'sub' ? s.totSub : {}]}>
                <Text style={[s.totLabel, r.kind === 'muted' ? s.totMuted : {}, r.kind === 'sub' ? { fontWeight: 500 } : {}]}>{r.label}</Text>
                <Text style={[s.totValue, r.kind === 'muted' ? s.totMuted : {}, r.kind === 'sub' ? { fontWeight: 500 } : {}]}>{r.value}</Text>
              </View>
            ))}
          </View>
        </View>

        {showTaxSummary(m) ? (
          <View style={s.taxTable} wrap={false}>
            <View style={[s.taxRow, { backgroundColor: C.head }]}>
              {['GST rate', 'Taxable value', ...(d.treatment === 'intra' ? ['CGST', 'SGST'] : ['IGST']), 'Total tax'].map((h) => (
                <Text key={h} style={[s.taxCell, s.th]}>{h}</Text>
              ))}
            </View>
            {d.totals.taxGroups.filter((g) => g.tax > 0).map((g) => (
              <View key={g.rate} style={s.taxRow}>
                <Text style={s.taxCell}>{formatNumber(g.rate, 2)}%</Text>
                <Text style={s.taxCell}>{money(g.taxable, cur, false)}</Text>
                {d.treatment === 'intra' ? <Text style={s.taxCell}>{money(g.cgst, cur, false)}</Text> : null}
                {d.treatment === 'intra' ? <Text style={s.taxCell}>{money(g.sgst, cur, false)}</Text> : null}
                {d.treatment === 'inter' ? <Text style={s.taxCell}>{money(g.igst, cur, false)}</Text> : null}
                <Text style={s.taxCell}>{money(g.tax, cur, false)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {blocks.map((b) => (
          <View key={b.title} style={s.section} wrap={false}>
            <Text style={s.sectionTitle}>{b.title}</Text>
            <Multiline text={b.text} style={s.boxText} />
          </View>
        ))}

        {d.terms ? (
          <View style={s.section}>
            <Text style={s.sectionTitle}>Terms &amp; conditions</Text>
            <Multiline text={d.terms} style={s.terms} />
          </View>
        ) : null}

        <View style={s.signRow} wrap={false}>
          {d.type === 'proforma' ? (
            <View style={s.signBox}>
              <Text style={[s.boxText, { marginBottom: 2 }]}>Accepted on behalf of {d.client.name}</Text>
              <View style={s.signSpace} />
              <View style={s.signLine}>
                <Text style={s.footText}>Signature, name &amp; date</Text>
              </View>
            </View>
          ) : <View />}
          <View style={[s.signBox, { alignItems: 'flex-start' }]}>
            <Text style={[s.boxText, { marginBottom: 2 }]}>For {signatoryCompany(m)}</Text>
            {signature ? <Image src={signature as any} style={s.signImg} /> : <View style={s.signSpace} />}
            <View style={[s.signLine, { alignSelf: 'stretch' }]}>
              <Text style={[s.boxText, { fontWeight: 500 }]}>{m.company.signatoryName || ' '}</Text>
              <Text style={s.footText}>{m.company.signatoryTitle || 'Authorised Signatory'}</Text>
            </View>
          </View>
        </View>

      </Page>
      {showcase.length ? (
        <Page size="A4" style={s.page} wrap>
          <Chrome m={m} title={title} number={number} />
          <Text style={s.scTitle}>Selected Surfaces</Text>
          <Text style={s.scSub}>The Artizia quartz surfaces in this proposal{d.reference ? ` for ${d.reference}` : ''}. Photographs of the actual slab and a close-up of its texture.{tiles.size ? ' Scan a QR code to see it live in a room.' : ''}</Text>
          <View style={s.scGrid}>
            {showcase.map((p) => (
              <View key={p.productId} style={s.scCard} wrap={false}>
                <Img map={images} path={p.slab} style={s.scSlab} empty={[s.scSlab, { backgroundColor: C.beige }]} />
                <View style={s.scInfo}>
                  <Img map={images} path={p.closeup} style={s.scClose} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.scName}>{p.name}</Text>
                    <Text style={s.scMeta}>{[p.code ? `No. ${p.code}` : null, p.collection ? `${p.collection} Collection` : null].filter(Boolean).join('  ·  ')}</Text>
                    <Text style={s.scMeta}>{[p.finish, p.thickness].filter(Boolean).join('  ·  ')}</Text>
                  </View>
                  {tileOf(p.productId) ? (
                    <View style={{ alignItems: 'center', marginLeft: 8 }}>
                      <QrPdf value={tileOf(p.productId)!} size={50} ecc="M" border={2} />
                      <Text style={{ fontSize: 5.6, color: C.muted, marginTop: 1.5, letterSpacing: 0.4 }}>LIVE VIEW</Text>
                    </View>
                  ) : null}
                </View>
                {p.description ? <Text style={s.scDesc}>{p.description}</Text> : null}
              </View>
            ))}
          </View>
        </Page>
      ) : null}
    </Document>
  );
}
