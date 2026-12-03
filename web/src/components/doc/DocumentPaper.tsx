import { useEffect, useRef, useState } from 'react';
import './paper.css';
import { upl } from '../../lib/api';
import { QrCode } from '../QrCode';
import type { RenderModel } from '@shared/types';
import {
  bankLines, companyContact, companyLines, detailMeta, discountText, documentNumber, documentTitle, headerMeta, money,
  partyContact, partyLines, productSubline, qtyText, showTaxSummary, signatoryCompany, summaryBlocks, textBlocks, tileLinks, totalInWords, totalRows,
} from '@shared/render';
import { formatNumber } from '@shared/format';

const SHEET_PX = 595.28 * (96 / 72) + 2;

/**
 * The client-facing document as HTML. Mirrors the PDF layout exactly on
 * desktop/tablet (scaled to fit), and reflows into a readable layout on phones.
 */
export function DocumentPaper({ m, className }: { m: RenderModel; className?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width;
      setZoom(w > 620 && w < SHEET_PX ? Math.max(0.55, w / SHEET_PX) : 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const d = m.doc;
  const cur = d.currency;
  const title = documentTitle(m);
  const number = documentNumber(m);
  const rows = totalRows(m);
  const bank = d.showBank ? bankLines(m) : [];
  const showcase = d.type === 'proforma' && d.showShowcase ? m.showcase.filter((p) => p.slab || p.closeup) : [];
  const sameShipping = !d.client.shippingAddress || d.client.shippingAddress === d.client.billingAddress;
  const logo = m.company.logo ? upl(m.company.logo) : '/brand/logo-full-dark.png';
  const contact = companyContact(m);
  const tiles = tileLinks(m);
  const tileOf = (productId: number | null) => (productId ? tiles.get(productId) ?? null : null);
  const live = d.items.some((it) => tileOf(it.productId));

  const footer = (page: number, pages: number) => (
    <div className="p-footer">
      <div>
        <span className="p-small">{(m.company.displayName || 'ARTIZIA').toUpperCase()} · {m.company.tagline}{m.company.website ? ` · ${m.company.website}` : ''}</span>
        <span className="p-small">{title} {number}</span>
        {pages > 1 ? <span className="p-small">Sheet {page} of {pages}</span> : <span />}
      </div>
    </div>
  );

  return (
    <div ref={wrap} className={`paper-wrap ${className || ''}`}>
      <div style={{ zoom }}>
        <article className="paper-sheet" aria-label={`${title} ${number}`}>
          <header className="p-header">
            <img src={logo} alt={m.company.displayName} className="p-logo" />
            <div>
              <div className="p-title">{title}</div>
              <div className="p-headmeta">
                {headerMeta(m).map((c) => (
                  <div key={c.label}><div className="p-label">{c.label}</div><div className="v">{c.value}</div></div>
                ))}
              </div>
            </div>
          </header>
          <div className="p-accentrule" />

          <section className="p-parties">
            <div>
              <div className="p-label">From</div>
              <div className="p-party-name">{m.company.legalName || m.company.displayName}</div>
              {companyLines(m).map((l, i) => <div key={i} className="p-party-line">{l}</div>)}
              {contact.length ? <div className="p-party-line">{contact.slice(0, 2).join('  ·  ')}</div> : null}
              {contact[2] ? <div className="p-party-line">{contact[2]}</div> : null}
              {m.company.gstin ? <div className="p-party-strong">GSTIN: {m.company.gstin}</div> : null}
              {m.company.pan ? <div className="p-party-line">PAN: {m.company.pan}</div> : null}
            </div>
            <div>
              <div className="p-label">Bill to</div>
              <div className="p-party-name">{d.client.name || <span style={{ color: 'var(--faint)' }}>Select a client</span>}</div>
              {partyLines(d.client, 'billing').map((l, i) => <div key={i} className="p-party-line">{l}</div>)}
              {partyContact(d.client).length ? <div className="p-party-line">{partyContact(d.client).join('  ·  ')}</div> : null}
              {d.client.gstin ? <div className="p-party-strong">GSTIN: {d.client.gstin}</div> : null}
            </div>
            <div>
              <div className="p-label">Ship to</div>
              {sameShipping ? <div className="p-party-line">Same as billing address</div> : (
                <>
                  <div className="p-party-name">{d.client.name}</div>
                  {partyLines(d.client, 'shipping').map((l, i) => <div key={i} className="p-party-line">{l}</div>)}
                </>
              )}
            </div>
          </section>

          <section className="p-meta">
            {detailMeta(m).map((c) => (
              <div key={c.label}><div className="p-label">{c.label}</div><div className="v">{c.value}</div></div>
            ))}
          </section>

          <table className="p-table">
            <thead>
              <tr>
                <th>#</th><th>Image</th>{live ? <th>Live view</th> : null}<th>Product</th><th>Code</th><th>Size</th><th>Thick.</th>
                <th className="r">Qty</th><th className="r">Rate</th><th className="r">Disc.</th><th className="r">GST</th><th className="r">Amount</th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((it, i) => {
                const line = d.totals.lines[i];
                const q = qtyText(it, m);
                return (
                  <tr key={i}>
                    <td className="n">{i + 1}</td>
                    <td style={{ width: live ? '40pt' : '42pt' }}>{it.imageSwatch ? <img className="p-sw" src={upl(it.imageSwatch)} alt="" loading="lazy" /> : <div className="p-sw" />}</td>
                    {live ? (
                      <td style={{ width: '46pt' }}>
                        {tileOf(it.productId) ? (
                          <a href={tileOf(it.productId)!} target="_blank" rel="noopener noreferrer" title={`Live view of ${it.name}`}>
                            <QrCode value={tileOf(it.productId)!} ecc="L" border={1} className="p-qr" />
                          </a>
                        ) : null}
                      </td>
                    ) : null}
                    <td style={{ width: live ? '96pt' : '114pt' }}>
                      <div className="p-prod">{it.name || '—'}</div>
                      {productSubline(it) ? <div className="p-sub">{productSubline(it)}</div> : null}
                      {it.isCustom ? <div className="p-custom">CUSTOM ITEM</div> : null}
                      {it.note ? <div className="p-note">{it.note}</div> : null}
                    </td>
                    <td>{it.code || '—'}{it.hsnCode ? <div className="p-sub">HSN {it.hsnCode}</div> : null}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{it.size || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{it.thickness || '—'}</td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>{q.main}{q.sub ? <div className="p-sub">{q.sub}</div> : null}</td>
                    <td className="r">{money(it.rate, cur, false)}</td>
                    <td className="r">{discountText(it, line, cur)}</td>
                    <td className="r">{d.treatment === 'none' ? '—' : `${formatNumber(it.taxRate, 2)}%`}</td>
                    <td className="r p-amt">{money(line?.net ?? 0, cur, false)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="p-mcards">
            {d.items.map((it, i) => {
              const line = d.totals.lines[i];
              const q = qtyText(it, m);
              return (
                <div key={i} className="p-mcard">
                  {it.imageSwatch ? <img src={upl(it.imageSwatch)} alt="" loading="lazy" /> : <div className="ph" />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="nm">{it.name}</div>
                    <div className="meta">{[it.code ? `No. ${it.code}` : null, productSubline(it), it.size, it.thickness].filter(Boolean).join(' · ')}</div>
                    {it.note ? <div className="meta">{it.note}</div> : null}
                    {tileOf(it.productId) ? <a className="p-live" href={tileOf(it.productId)!} target="_blank" rel="noopener noreferrer">See it live in a room ↗</a> : null}
                    <div className="row">
                      <span>{q.main}{q.sub ? ` (${q.sub})` : ''} × {money(it.rate, cur)}</span>
                      <span className="p-amt">{money(line?.net ?? 0, cur)}</span>
                    </div>
                    {line && line.discount > 0 ? <div className="meta">Discount {discountText(it, line, cur)}</div> : null}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="p-curnote">
            <span className="p-qrnote">{live ? 'Scan a QR code with your phone camera to see the surface live in a room.' : ''}</span>
            <span>Amounts in {cur}{d.treatment !== 'none' ? ', before GST' : ''}</span>
          </div>

          <section className="p-bottom">
            <div className="left">
              <div className="p-label">Amount in words</div>
              <div className="p-words">{totalInWords(m)}</div>
              {summaryBlocks(m).map((b) => (
                <div key={b.title} style={{ marginBottom: '10pt' }}><div className="p-label">{b.title}</div><div className="p-text">{b.text}</div></div>
              ))}
              {bank.length ? (
                <>
                  <div className="p-label">Bank details</div>
                  <div className="p-bank">{bank.map((b) => [<span key={b.label + 'k'} className="k">{b.label}</span>, <span key={b.label + 'v'} className="v">{b.value}</span>])}</div>
                </>
              ) : null}
            </div>
            <div className="right">
              {rows.map((r, i) => r.kind === 'grand' ? (
                <div key={i} className="p-grand"><span className="l">{r.label}</span><span className="v">{r.value}</span></div>
              ) : r.kind === 'balance' ? (
                <div key={i} className="p-balance"><span>{r.label}</span><span className="v">{r.value}</span></div>
              ) : (
                <div key={i} className={`p-tot ${r.kind}`}><span>{r.label}</span><span className="v">{r.value}</span></div>
              ))}
            </div>
          </section>

          {showTaxSummary(m) ? (
            <table className="p-taxsum">
              <thead><tr>{['GST rate', 'Taxable value', ...(d.treatment === 'intra' ? ['CGST', 'SGST'] : ['IGST']), 'Total tax'].map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {d.totals.taxGroups.filter((g) => g.tax > 0).map((g) => (
                  <tr key={g.rate}>
                    <td>{formatNumber(g.rate, 2)}%</td><td>{money(g.taxable, cur, false)}</td>
                    {d.treatment === 'intra' ? <><td>{money(g.cgst, cur, false)}</td><td>{money(g.sgst, cur, false)}</td></> : <td>{money(g.igst, cur, false)}</td>}
                    <td>{money(g.tax, cur, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          {textBlocks(m).map((b) => (
            <div key={b.title} className="p-section"><div className="p-section-title">{b.title}</div><div className="p-text">{b.text}</div></div>
          ))}
          {d.terms ? <div className="p-section"><div className="p-section-title">Terms &amp; conditions</div><div className="p-terms">{d.terms}</div></div> : null}

          <div className="p-signs">
            {d.type === 'proforma' ? (
              <div className="p-sign">
                <div className="p-text">Accepted on behalf of {d.client.name || 'the client'}</div>
                <div className="space" />
                <div className="line"><span className="p-small">Signature, name &amp; date</span></div>
              </div>
            ) : <div />}
            <div className="p-sign">
              <div className="p-text">For {signatoryCompany(m)}</div>
              {m.company.signature ? <img src={upl(m.company.signature)} alt="Signature" /> : <div className="space" />}
              <div className="line">
                <div className="p-text" style={{ fontWeight: 500 }}>{m.company.signatoryName || ' '}</div>
                <span className="p-small">{m.company.signatoryTitle || 'Authorised Signatory'}</span>
              </div>
            </div>
          </div>

          {footer(1, showcase.length ? 2 : 1)}
        </article>

        {showcase.length ? (
          <article className="paper-sheet" aria-label="Selected surfaces">
            <div className="p-sc-title">Selected Surfaces</div>
            <div className="p-sc-sub">The Artizia quartz surfaces in this proposal{d.reference ? ` for ${d.reference}` : ''}. Photographs of the actual slab and a close-up of its texture.{tiles.size ? ' Scan a QR code to see it live in a room.' : ''}</div>
            <div className="p-sc-grid">
              {showcase.map((p) => (
                <div key={p.productId}>
                  {p.slab ? <img className="p-sc-slab" src={upl(p.slab)} alt={p.name} loading="lazy" /> : <div className="p-sc-slab" />}
                  <div className="p-sc-info">
                    {p.closeup ? <img className="p-sc-close" src={upl(p.closeup)} alt={`${p.name} close-up`} loading="lazy" /> : null}
                    <div style={{ minWidth: 0 }}>
                      <div className="p-sc-name">{p.name}</div>
                      <div className="p-sc-meta">{[p.code ? `No. ${p.code}` : null, p.collection ? `${p.collection} Collection` : null].filter(Boolean).join('  ·  ')}</div>
                      <div className="p-sc-meta">{[p.finish, p.thickness].filter(Boolean).join('  ·  ')}</div>
                    </div>
                    {tileOf(p.productId) ? (
                      <a className="p-sc-qr" href={tileOf(p.productId)!} target="_blank" rel="noopener noreferrer" title={`Live view of ${p.name}`}>
                        <QrCode value={tileOf(p.productId)!} />
                        <span>LIVE VIEW</span>
                      </a>
                    ) : null}
                  </div>
                  {p.description ? <div className="p-sc-desc">{p.description}</div> : null}
                </div>
              ))}
            </div>
            {footer(2, 2)}
          </article>
        ) : null}
      </div>
    </div>
  );
}
