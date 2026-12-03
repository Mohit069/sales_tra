import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { upl } from '../lib/api';
import { QrCode } from './QrCode';
import { formatDateTime } from '@shared/format';
import {
  REQUEST_TITLE, requestEmptyText, requestHasLive, requestItemSub, requestNextSteps, requestTypeLabel, type RequestModel,
} from '@shared/request';
import './request-sheet.css';

/**
 * The Proforma Request as a printable page — the same content as the PDF, for phones whose
 * browser cannot run the PDF engine (e.g. older iPhones). Hidden on screen; when the client
 * taps "Save as PDF", the browser's own print screen saves it as a PDF.
 */
export function RequestSheet({ m }: { m: RequestModel }) {
  useEffect(() => {
    document.body.classList.add('print-request');
    return () => document.body.classList.remove('print-request');
  }, []);
  const c = m.company;
  const live = requestHasLive(m);
  const place = [m.client.city, m.client.state].filter(Boolean).join(', ');
  const addr = (c.address || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const hasRef = m.reference || m.salesperson.name || m.salesperson.phone;
  const kv = (k: string, v: string | null) => (v ? <div className="rq-kv"><span>{k}</span><b>{v}</b></div> : null);

  return createPortal(
    <div className="rq-sheet" aria-hidden="true">
      <header className="rq-head">
        <img className="rq-logo" src={c.logo ? upl(c.logo) : '/brand/logo-full-dark.png'} alt={c.displayName} />
        <div>
          <div className="rq-title">{REQUEST_TITLE}</div>
          <div className="rq-meta">
            <div><div className="rq-label">Request No.</div><b>{m.ref}</b></div>
            <div><div className="rq-label">Date</div><b>{formatDateTime(m.createdAt)}</b></div>
          </div>
        </div>
      </header>
      <div className="rq-rule" />

      <section className="rq-parties">
        <div>
          <div className="rq-label">Client</div>
          <div className="rq-name">{m.client.name}</div>
          {m.client.company ? <div>{m.client.company}</div> : null}
          {place ? <div>{place}</div> : null}
          <div>{[m.client.phone, m.client.email].filter(Boolean).join('  ·  ')}</div>
          {m.client.clientType ? <div>{requestTypeLabel(m.client.clientType)}</div> : null}
        </div>
        <div>
          <div className="rq-label">Reference &amp; salesperson</div>
          {hasRef ? <>{kv('Reference', m.reference)}{kv('Salesperson', m.salesperson.name)}{kv('Contact no.', m.salesperson.phone)}</> : <div>—</div>}
        </div>
        <div>
          <div className="rq-label">From</div>
          <div className="rq-name">{c.legalName || c.displayName}</div>
          {addr.map((l, i) => <div key={i}>{l}</div>)}
          {[c.phone, c.email].filter(Boolean).length ? <div>{[c.phone, c.email].filter(Boolean).join('  ·  ')}</div> : null}
          {c.website ? <div>{c.website}</div> : null}
        </div>
      </section>

      <div className="rq-label">Surfaces selected ({m.items.length})</div>
      {m.items.length ? (
        <table className="rq-table">
          <thead>
            <tr>
              <th>#</th><th>Image</th>{live ? <th>Live view</th> : null}<th>Surface</th><th>Code</th><th>Slab size</th><th>Thickness</th><th className="rq-r">Slabs</th>
            </tr>
          </thead>
          <tbody>
            {m.items.map((it, i) => (
              <tr key={i}>
                <td className="rq-faint">{i + 1}</td>
                <td>{it.image ? <img className="rq-swatch" src={upl(it.image)} alt="" /> : <div className="rq-swatch" />}</td>
                {live ? <td>{it.tileUrl ? <QrCode value={it.tileUrl} ecc="L" border={1} className="rq-qr" label={`Live view of ${it.name}`} /> : null}</td> : null}
                <td><div className="rq-prod">{it.name}</div>{requestItemSub(it) ? <div className="rq-sub">{requestItemSub(it)}</div> : null}</td>
                <td>{it.code || '—'}</td>
                <td>{it.size || '—'}</td>
                <td>{it.thickness || '—'}</td>
                <td className="rq-r">{it.slabs ? String(it.slabs) : 'To advise'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="rq-empty">{requestEmptyText(m)}</p>}

      {m.message ? (
        <section className="rq-section">
          <div className="rq-label">About the project</div>
          <p>{m.message}</p>
        </section>
      ) : null}

      <section className="rq-note">
        <div className="rq-label">What happens next</div>
        <p>{requestNextSteps(m)}</p>
      </section>

      <footer className="rq-foot">
        <span>{(c.displayName || 'ARTIZIA').toUpperCase()} · {c.tagline}{c.website ? ` · ${c.website}` : ''}</span>
        <span>{REQUEST_TITLE} {m.ref}</span>
      </footer>
    </div>,
    document.body,
  );
}

/** Opens the browser's print screen with the request sheet (waits briefly for its photos). */
export function printRequestSheet() {
  const imgs = [...document.querySelectorAll<HTMLImageElement>('.rq-sheet img')];
  if (imgs.every((i) => i.complete)) { window.print(); return; }
  const loaded = Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))));
  Promise.race([loaded, new Promise((r) => setTimeout(r, 2500))]).then(() => window.print());
}
