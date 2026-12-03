import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Copy, Download, FileCheck2, Link2, Mail, MessageCircle, Printer, Share2 } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useInvalidate } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Button, Field, Input, Menu, MenuItem, Modal, NumberInput, Select, Textarea, confirm } from './ui';
import { PAYMENT_METHODS } from '@shared/status';
import { formatDate, formatMoney, todayISO } from '@shared/format';
import type { DocumentFull, RenderModel, ShareLink } from '@shared/types';
import { buildPdf, printBlob, saveBlob } from '../lib/pdf';

/* ---------------------------------------------------------------- PDF helpers */

/** Builds the PDF in the browser from the client-safe document model (works on PHP hosting too). */
async function fetchPdf(id: number): Promise<{ blob: Blob; name: string }> {
  const model = await api.get<RenderModel>(`/api/documents/${id}/render`);
  return buildPdf(model);
}

export async function downloadPdf(id: number) {
  toast.info('Preparing PDF…');
  const { blob, name } = await fetchPdf(id);
  saveBlob(blob, name);
}

export async function printPdf(id: number) {
  const { blob } = await fetchPdf(id);
  printBlob(blob);
}

const activeLink = (links: ShareLink[]) =>
  links.find((l) => !l.revokedAt && (!l.expiresAt || Date.parse(l.expiresAt.replace(' ', 'T') + 'Z') > Date.now()));

/* ---------------------------------------------------------------- share menu */

export function ShareMenu({ doc, onChanged }: { doc: DocumentFull; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const invalidate = useInvalidate();
  const label = doc.type === 'proforma' ? 'Proforma Invoice' : 'Invoice';
  const canShareFiles = typeof navigator !== 'undefined' && 'canShare' in navigator && navigator.canShare?.({ files: [new File([''], 'x.pdf', { type: 'application/pdf' })] });

  const ensureLink = async (): Promise<string> => {
    const existing = activeLink(doc.shareLinks);
    if (existing) return existing.url;
    const l = await api.post<ShareLink>(`/api/documents/${doc.id}/share`, {});
    onChanged();
    return l.url;
  };
  const afterShare = async () => {
    if (doc.type === 'proforma' && doc.status === 'draft') {
      await api.post(`/api/documents/${doc.id}/status`, { status: 'sent' }).catch(() => {});
      toast('Marked as Sent');
    }
    invalidate('documents', 'document', 'dashboard');
    onChanged();
  };
  const message = (link?: string) => {
    const who = doc.client.contactPerson || doc.client.name;
    const lines = [
      `Dear ${who},`,
      '',
      `Please find ${doc.type === 'proforma' ? 'our Proforma Invoice' : 'the invoice'} ${doc.number || ''} from Artizia${doc.reference ? ` for ${doc.reference}` : ''}.`,
      `Total: ${formatMoney(doc.totals.grandTotal, doc.currency)}${doc.type === 'proforma' && doc.validUntil ? ` · valid until ${formatDate(doc.validUntil)}` : ''}`,
    ];
    if (link) lines.push('', `View & download: ${link}`);
    lines.push('', 'Thank you,', doc.salesperson ? `${doc.salesperson} — Artizia` : 'Team Artizia');
    return lines.join('\n');
  };
  const run = (fn: () => Promise<void>) => async () => {
    setBusy(true);
    try { await fn(); } catch (e) { if ((e as Error)?.name !== 'AbortError') toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const phone = (doc.client.phone || '').replace(/\D/g, '');
  const waNumber = phone.length === 10 ? `91${phone}` : phone;

  return (
    <Menu width="w-72" trigger={(_o, toggle) => <Button onClick={toggle} loading={busy} icon={<Share2 className="size-4" />}>Share</Button>}>
      {(close) => (
        <>
          {canShareFiles ? (
            <MenuItem icon={<Share2 />} hint="WhatsApp, Mail, Drive… with the PDF attached" onClick={() => { close(); run(async () => {
              const { blob, name } = await fetchPdf(doc.id);
              await navigator.share({ files: [new File([blob], name, { type: 'application/pdf' })], title: `${label} ${doc.number || ''}`, text: message() });
              await afterShare();
            })(); }}>Share PDF file…</MenuItem>
          ) : null}
          <MenuItem icon={<MessageCircle />} hint={phone ? `To ${doc.client.phone}, with a secure link` : 'Pick the chat in WhatsApp'} onClick={() => { close(); run(async () => {
            const link = await ensureLink();
            window.open(`https://wa.me/${waNumber}?text=${encodeURIComponent(message(link))}`, '_blank', 'noopener');
            await afterShare();
          })(); }}>Send on WhatsApp</MenuItem>
          <MenuItem icon={<Mail />} hint={doc.client.email || 'Opens your e-mail app'} onClick={() => { close(); run(async () => {
            const link = await ensureLink();
            const subject = `${label} ${doc.number || ''} — Artizia${doc.reference ? ` · ${doc.reference}` : ''}`;
            window.location.href = `mailto:${doc.client.email || ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message(link))}`;
            await afterShare();
          })(); }}>Send by e-mail</MenuItem>
          <MenuItem icon={<Link2 />} hint="Client-facing page — no internal notes" onClick={() => { close(); run(async () => {
            const link = await ensureLink();
            await navigator.clipboard.writeText(link);
            toast('Client link copied');
            await afterShare();
          })(); }}>Copy client link</MenuItem>
          <div className="my-1 border-t border-line" />
          <MenuItem icon={<Download />} onClick={() => { close(); run(() => downloadPdf(doc.id))(); }}>Download PDF</MenuItem>
          <MenuItem icon={<Printer />} onClick={() => { close(); run(() => printPdf(doc.id))(); }}>Print</MenuItem>
        </>
      )}
    </Menu>
  );
}

/* ---------------------------------------------------------------- convert */

export function ConvertModal({ doc, open, onClose }: { doc: DocumentFull; open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState(false);
  const needsApproval = doc.status !== 'approved';
  const go = async () => {
    setBusy(true);
    try {
      const inv = await api.post<DocumentFull>(`/api/documents/${doc.id}/convert`, { markApproved: needsApproval });
      invalidate('documents', 'document', 'dashboard', 'client');
      toast('Final Invoice created — review and issue it');
      onClose();
      nav(`/documents/${inv.id}/edit`);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const items = ['Client & addresses', `${doc.items.length} product line${doc.items.length === 1 ? '' : 's'} with images & colour codes`, 'Quantities, rates & discounts', 'GST treatment & tax rates', 'Charges & advance received', 'Notes, payment & delivery terms'];
  return (
    <Modal open={open} onClose={onClose} title="Convert to Final Invoice" size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="accent" loading={busy} onClick={go} icon={<ArrowRight className="size-4" />}>{needsApproval ? 'Approve & convert' : 'Convert'}</Button></>}>
      <p className="text-[14px] text-ink-2">A new Final Invoice draft is created from <b>{doc.number}</b>. Everything is carried over:</p>
      <ul className="mt-3 space-y-1.5">
        {items.map((t) => <li key={t} className="flex items-center gap-2 text-[13.5px]"><Check className="size-4 text-accent-dark" />{t}</li>)}
      </ul>
      <p className="mt-4 text-[13px] text-muted">The Proforma Invoice stays unchanged and is marked <b>Converted</b>. You can adjust the invoice before issuing it.</p>
      {needsApproval ? <p className="mt-3 rounded-md bg-orange-50 px-3 py-2 text-[13px] text-orange-700">This PI is currently <b>{doc.displayStatus}</b> — it will be marked as Approved first.</p> : null}
    </Modal>
  );
}

/* ---------------------------------------------------------------- issue */

export function IssueInvoiceModal({ open, docId, defaultDate, onClose, onIssued }: { open: boolean; docId: number; defaultDate?: string; onClose: () => void; onIssued: (d: DocumentFull) => void }) {
  const [date, setDate] = useState(defaultDate || todayISO());
  const [busy, setBusy] = useState(false);
  const invalidate = useInvalidate();
  useEffect(() => { if (open) setDate(todayISO()); }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="Issue Final Invoice" size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Not yet</Button><Button variant="accent" loading={busy} icon={<FileCheck2 className="size-4" />} onClick={async () => {
        setBusy(true);
        try {
          const d = await api.post<DocumentFull>(`/api/documents/${docId}/issue`, { issueDate: date });
          invalidate('documents', 'document', 'dashboard', 'client');
          toast(`Invoice ${d.number} issued`);
          onClose();
          onIssued(d);
        } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
      }}>Issue invoice</Button></>}>
      <p className="mb-4 text-[14px] text-ink-2">The next invoice number is assigned now and the invoice is locked against changes. Payments can then be recorded against it.</p>
      <Field label="Invoice date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
    </Modal>
  );
}

/* ---------------------------------------------------------------- payments */

export function PaymentModal({ doc, open, onClose }: { doc: DocumentFull; open: boolean; onClose: () => void }) {
  const invalidate = useInvalidate();
  const [f, setF] = useState({ date: todayISO(), amount: 0 as number | null, method: PAYMENT_METHODS[0], reference: '', note: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF({ date: todayISO(), amount: Math.max(0, doc.balanceDue), method: PAYMENT_METHODS[0], reference: '', note: '' }); }, [open, doc.balanceDue]);
  return (
    <Modal open={open} onClose={onClose} title="Record payment" description={`${doc.number} · balance due ${formatMoney(doc.balanceDue, doc.currency)}`} size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={async () => {
        setBusy(true);
        try {
          await api.post(`/api/documents/${doc.id}/payments`, f);
          invalidate('document', 'documents', 'dashboard', 'client');
          toast('Payment recorded');
          onClose();
        } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
      }}>Save payment</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount received" required><NumberInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} autoFocus /></Field>
        <Field label="Date"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Method"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
        <Field label="Reference (UTR / cheque no.)"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
        <Field label="Note" className="sm:col-span-2"><Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

export function ShareLinksPanel({ doc, onChanged }: { doc: DocumentFull; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const l = await api.post<ShareLink>(`/api/documents/${doc.id}/share`, {});
      await navigator.clipboard.writeText(l.url).catch(() => {});
      toast('New client link created and copied');
      onChanged();
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const live = doc.shareLinks.filter((l) => !l.revokedAt);
  return (
    <div>
      {!live.length ? <p className="text-[13px] text-muted">No active link. A secure link lets the client view and download this document — without internal notes.</p> : (
        <ul className="space-y-3">
          {live.map((l) => {
            const expired = l.expiresAt && Date.parse(l.expiresAt.replace(' ', 'T') + 'Z') < Date.now();
            return (
              <li key={l.id} className="rounded-md border border-line p-3">
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate text-[12px] text-ink-2">{l.url}</code>
                  <button className="text-muted hover:text-ink" aria-label="Copy link" onClick={() => navigator.clipboard.writeText(l.url).then(() => toast('Link copied'))}><Copy className="size-4" /></button>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
                  <span>{l.viewCount} view{l.viewCount === 1 ? '' : 's'}{l.lastViewedAt ? ` · last ${formatDate(l.lastViewedAt.slice(0, 10))}` : ''}</span>
                  <span className={expired ? 'text-red-700' : ''}>{l.expiresAt ? `${expired ? 'expired' : 'expires'} ${formatDate(l.expiresAt.slice(0, 10))}` : 'no expiry'}</span>
                  <button className="ml-auto text-red-700 hover:underline" onClick={async () => {
                    if (!(await confirm({ title: 'Revoke this link?', message: 'The client will no longer be able to open it.', confirmLabel: 'Revoke', tone: 'danger' }))) return;
                    await api.del(`/api/documents/${doc.id}/share/${l.id}`);
                    toast('Link revoked');
                    onChanged();
                  }}>Revoke</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Button size="sm" className="mt-3" loading={busy} onClick={create} icon={<Link2 className="size-3.5" />}>New client link</Button>
    </div>
  );
}
