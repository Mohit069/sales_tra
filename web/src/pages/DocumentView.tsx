import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight, Ban, CheckCircle2, ChevronDown, CircleDot, Copy, Download, FileCheck2, FileText, History, Lock, MoreHorizontal, Pencil,
  Plus, Printer, ReceiptText, RotateCcw, Send, Trash2, Undo2, XCircle,
} from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useDocument, useInvalidate, useMe, useTitle } from '../lib/hooks';
import { toast } from '../lib/toast';
import { DocumentPaper } from '../components/doc/DocumentPaper';
import { Breadcrumb } from '../components/Layout';
import { ConvertModal, IssueInvoiceModal, PaymentModal, ShareLinksPanel, ShareMenu, downloadPdf, printPdf } from '../components/docActions';
import { Badge, Button, cn, confirm, ErrorState, IconButton, Menu, MenuItem, PageLoader, Section, StatusBadge } from '../components/ui';
import { formatDate, formatDateTime, formatMoney } from '@shared/format';
import type { DocumentFull, RenderModel } from '@shared/types';

export function DocumentViewPage() {
  const id = Number(useParams().id);
  const { data: doc, isLoading, error, refetch } = useDocument(id);
  const render = useQuery({ queryKey: ['document', id, 'render', doc?.updatedAt, doc?.status, doc?.amountPaid], queryFn: () => api.get<RenderModel>(`/api/documents/${id}/render`), enabled: !!doc });
  useTitle(doc ? `${doc.number || 'Draft'} · ${doc.client.name}` : 'Document');
  if (isLoading) return <PageLoader />;
  if (error || !doc) return <ErrorState error={error} onRetry={() => refetch()} />;
  return <View doc={doc} model={render.data} refresh={() => { refetch(); render.refetch(); }} />;
}

function View({ doc, model, refresh }: { doc: DocumentFull; model?: RenderModel; refresh: () => void }) {
  const nav = useNavigate();
  const invalidate = useInvalidate();
  const { data: me } = useMe();
  const [params] = useSearchParams();
  const [convert, setConvert] = useState(() => params.get('convert') === '1' && doc.type === 'proforma' && doc.status !== 'converted');
  const [issue, setIssue] = useState(false);
  const [payment, setPayment] = useState(false);
  const isPI = doc.type === 'proforma';
  const label = isPI ? 'Proforma Invoice' : 'Final Invoice';
  const converted = doc.derivedDocuments.find((d) => d.status !== 'cancelled');

  const setStatus = async (status: string, msg: string) => {
    try {
      await api.post(`/api/documents/${doc.id}/status`, { status });
      invalidate('documents', 'document', 'dashboard', 'client');
      toast(msg);
      refresh();
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const duplicate = async () => {
    try {
      const d = await api.post<DocumentFull>(`/api/documents/${doc.id}/duplicate`);
      invalidate('documents', 'dashboard');
      toast(`Copied to new Proforma Invoice ${d.number}`);
      nav(`/documents/${d.id}/edit`);
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const remove = async () => {
    if (!(await confirm({ title: `Delete ${doc.number || 'this draft'}?`, message: 'This cannot be undone.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await api.del(`/api/documents/${doc.id}`);
      invalidate('documents', 'dashboard', 'client', 'document');
      toast('Deleted');
      nav(isPI ? '/proformas' : '/invoices');
    } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div>
      <Breadcrumb items={[{ label: isPI ? 'Proforma Invoices' : 'Final Invoices', to: isPI ? '/proformas' : '/invoices' }, { label: doc.number || 'Draft' }]} />
      <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <div className="eyebrow mb-1.5">{label}</div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="display text-[26px] sm:text-[28px]">{doc.number || 'Draft invoice'}</h1>
            <StatusBadge status={doc.displayStatus} />
          </div>
          <p className="mt-1 text-[14px] text-muted">
            <Link to={`/clients/${doc.clientId}`} className="text-ink-2 hover:text-accent-dark">{doc.client.name}</Link>
            {doc.reference ? ` · ${doc.reference}` : ''} · <span className="num font-medium text-ink">{formatMoney(doc.totals.grandTotal, doc.currency)}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {doc.editable ? <Link to={`/documents/${doc.id}/edit`}><Button icon={<Pencil className="size-4" />}>Edit</Button></Link> : null}
          <Button onClick={() => downloadPdf(doc.id).catch((e) => toast.error(errorMessage(e)))} icon={<Download className="size-4" />}>PDF</Button>
          <Button onClick={() => printPdf(doc.id).catch((e) => toast.error(errorMessage(e)))} icon={<Printer className="size-4" />} className="hidden sm:inline-flex">Print</Button>
          {!(doc.type === 'invoice' && doc.status === 'draft') ? <ShareMenu doc={doc} onChanged={refresh} /> : null}
          {isPI && doc.status !== 'converted' ? (
            <Menu width="w-56" trigger={(_o, t) => <Button onClick={t} icon={<CircleDot className="size-4" />}>Status <ChevronDown className="size-3.5" /></Button>}>
              {(close) => (
                <>
                  {doc.status !== 'sent' && doc.status !== 'viewed' ? <MenuItem icon={<Send />} onClick={() => { close(); setStatus('sent', 'Marked as Sent'); }}>Mark as sent</MenuItem> : null}
                  {doc.status !== 'approved' ? <MenuItem icon={<CheckCircle2 />} onClick={() => { close(); setStatus('approved', 'Marked as Approved'); }}>Client approved</MenuItem> : null}
                  {doc.status !== 'rejected' ? <MenuItem icon={<XCircle />} onClick={() => { close(); setStatus('rejected', 'Marked as Rejected'); }}>Client rejected</MenuItem> : null}
                  {doc.status !== 'draft' ? <MenuItem icon={<Undo2 />} onClick={() => { close(); setStatus('draft', 'Back to Draft'); }}>Back to draft</MenuItem> : null}
                </>
              )}
            </Menu>
          ) : null}
          {isPI && !converted && doc.status !== 'rejected' ? (
            <Button variant={doc.status === 'approved' ? 'accent' : 'primary'} onClick={() => setConvert(true)} icon={<ReceiptText className="size-4" />}>Convert to Final Invoice</Button>
          ) : null}
          {isPI && converted ? <Link to={`/documents/${converted.id}`}><Button variant="secondary" icon={<ArrowRight className="size-4" />}>Open {converted.number || 'invoice draft'}</Button></Link> : null}
          {!isPI && doc.status === 'draft' ? <Button variant="accent" onClick={() => setIssue(true)} icon={<FileCheck2 className="size-4" />}>Issue invoice</Button> : null}
          {!isPI && ['issued', 'partially_paid'].includes(doc.status) ? <Button variant="primary" onClick={() => setPayment(true)} icon={<Plus className="size-4 text-accent-light" />}>Record payment</Button> : null}
          <Menu width="w-60" trigger={(_o, t) => <IconButton label="More actions" onClick={t} className="size-10 bg-ink text-white hover:bg-[#2b2b2b] hover:text-white"><MoreHorizontal className="size-5" /></IconButton>}>
            {(close) => (
              <>
                <MenuItem icon={<Copy />} hint="Same client & products, new PI number" onClick={() => { close(); duplicate(); }}>Duplicate as new Proforma</MenuItem>
                {!isPI && ['issued', 'partially_paid', 'paid'].includes(doc.status) ? (
                  <MenuItem icon={<Ban />} danger onClick={async () => {
                    close();
                    if (await confirm({ title: `Cancel ${doc.number}?`, message: 'The invoice is kept for your records but marked Cancelled and excluded from totals.', confirmLabel: 'Cancel invoice', tone: 'danger' })) setStatus('cancelled', 'Invoice cancelled');
                  }}>Cancel invoice</MenuItem>
                ) : null}
                {!isPI && doc.status === 'cancelled' && me?.role === 'admin' ? <MenuItem icon={<RotateCcw />} onClick={() => { close(); setStatus('reinstate', 'Invoice reinstated'); }}>Reinstate invoice</MenuItem> : null}
                {doc.status === 'draft' || (me?.role === 'admin' && isPI && doc.status !== 'converted') ? <MenuItem icon={<Trash2 />} danger onClick={() => { close(); remove(); }}>Delete</MenuItem> : null}
              </>
            )}
          </Menu>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 rounded-md border border-line bg-white p-3 sm:p-6">
          {model ? <DocumentPaper m={model} /> : <PageLoader label="Rendering…" />}
        </div>
        <div className="flex flex-col gap-5">
          <WorkflowCard doc={doc} onConvert={() => setConvert(true)} onIssue={() => setIssue(true)} onPayment={() => setPayment(true)} />
          {!isPI && doc.status !== 'draft' ? <PaymentsCard doc={doc} onAdd={() => setPayment(true)} refresh={refresh} /> : null}
          {!(doc.type === 'invoice' && doc.status === 'draft') ? (
            <Section title="Client link" description="Secure, expiring link to a client-facing page">
              <ShareLinksPanel doc={doc} onChanged={refresh} />
            </Section>
          ) : null}
          {doc.internalNotes ? (
            <Section title={<span className="flex items-center gap-1.5"><Lock className="size-3.5 text-orange-700" />Internal notes</span>} className="border-orange-200 bg-orange-50/40">
              <p className="whitespace-pre-line text-[13.5px] text-ink-2">{doc.internalNotes}</p>
            </Section>
          ) : null}
          <Section title={<span className="flex items-center gap-1.5"><History className="size-4 text-muted" />Activity</span>} bodyClass="p-0">
            <ol className="max-h-[360px] overflow-y-auto px-5 py-4 scroll-thin">
              {doc.events.map((e) => (
                <li key={e.id} className="relative border-l border-line pb-4 pl-4 last:pb-0">
                  <span className="absolute -left-[4.5px] top-1.5 size-2 rounded-md bg-accent" />
                  <div className="text-[13px] text-ink">{e.message}</div>
                  <div className="text-[11.5px] text-muted">{formatDateTime(e.createdAt)}{e.user ? ` · ${e.user}` : ''}</div>
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </div>

      {isPI ? <ConvertModal doc={doc} open={convert} onClose={() => setConvert(false)} /> : null}
      {!isPI && doc.status === 'draft' ? <IssueInvoiceModal open={issue} docId={doc.id} onClose={() => setIssue(false)} onIssued={() => refresh()} /> : null}
      {!isPI ? <PaymentModal doc={doc} open={payment} onClose={() => { setPayment(false); refresh(); }} /> : null}
    </div>
  );
}

function Step({ done, active, label, sub }: { done: boolean; active?: boolean; label: string; sub?: string | null }) {
  return (
    <li className="flex items-start gap-3">
      <span className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md ring-1', done ? 'bg-accent text-white ring-accent' : active ? 'bg-white text-accent ring-accent' : 'bg-white text-faint ring-line-strong')}>
        {done ? <CheckCircle2 className="size-3.5" /> : <span className="size-1.5 rounded-md bg-current" />}
      </span>
      <div>
        <div className={cn('text-[13.5px]', done || active ? 'text-ink' : 'text-muted')}>{label}</div>
        {sub ? <div className="text-[11.5px] text-muted">{sub}</div> : null}
      </div>
    </li>
  );
}

function WorkflowCard({ doc, onConvert, onIssue, onPayment }: { doc: DocumentFull; onConvert: () => void; onIssue: () => void; onPayment: () => void }) {
  const isPI = doc.type === 'proforma';
  const st = doc.status;
  if (isPI) {
    const inv = doc.derivedDocuments.find((d) => d.status !== 'cancelled') || doc.derivedDocuments[0];
    const sentLike = ['sent', 'viewed', 'approved', 'converted'].includes(st);
    return (
      <Section title="Progress">
        <ol className="space-y-3">
          <Step done label="Proforma prepared" sub={formatDate(doc.issueDate)} />
          <Step done={sentLike} active={st === 'draft'} label={st === 'viewed' ? 'Sent · opened by client' : 'Sent to client'} sub={doc.sentAt ? formatDateTime(doc.sentAt) : null} />
          <Step done={st === 'approved' || st === 'converted'} active={sentLike && st !== 'approved' && st !== 'converted'} label={st === 'rejected' ? 'Rejected by client' : 'Approved by client'} sub={doc.approvedAt ? formatDateTime(doc.approvedAt) : doc.validUntil ? `Valid until ${formatDate(doc.validUntil)}` : null} />
          <Step done={st === 'converted'} active={st === 'approved'} label="Converted to Final Invoice" sub={doc.convertedAt ? formatDateTime(doc.convertedAt) : null} />
        </ol>
        {inv ? (
          <Link to={`/documents/${inv.id}`} className="mt-4 flex items-center gap-3 rounded-md border border-accent-light bg-accent-50 px-3.5 py-3 hover:border-accent">
            <ReceiptText className="size-5 text-accent-dark" />
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-medium">{inv.number || 'Final Invoice (draft)'}</div>
              <div className="text-[11.5px] text-muted">Created {formatDate(inv.createdAt.slice(0, 10))}</div>
            </div>
            <StatusBadge status={inv.displayStatus} />
          </Link>
        ) : st !== 'rejected' ? (
          <Button variant={st === 'approved' ? 'accent' : 'secondary'} className="mt-4 w-full" onClick={onConvert} icon={<ReceiptText className="size-4" />}>Convert to Final Invoice</Button>
        ) : null}
      </Section>
    );
  }
  return (
    <Section title="Invoice">
      <dl className="space-y-2.5 text-[13.5px]">
        {doc.sourceDocument ? (
          <div className="flex justify-between gap-3"><dt className="text-muted">Original PI</dt><dd><Link to={`/documents/${doc.sourceDocument.id}`} className="inline-flex items-center gap-1 font-medium text-accent-dark hover:text-ink"><FileText className="size-3.5" />{doc.sourceDocument.number}</Link></dd></div>
        ) : null}
        {doc.sourceDocument ? <div className="flex justify-between gap-3"><dt className="text-muted">PI date</dt><dd>{formatDate(doc.sourceDocument.issueDate)}</dd></div> : null}
        <div className="flex justify-between gap-3"><dt className="text-muted">Invoice no.</dt><dd className="font-medium">{doc.number || <Badge tone="neutral">Assigned on issue</Badge>}</dd></div>
        {doc.issuedAt ? <div className="flex justify-between gap-3"><dt className="text-muted">Invoice date</dt><dd>{formatDate(doc.issueDate)}</dd></div> : null}
        {doc.dueDate ? <div className="flex justify-between gap-3"><dt className="text-muted">Due</dt><dd>{formatDate(doc.dueDate)}</dd></div> : null}
        <div className="flex justify-between gap-3"><dt className="text-muted">Status</dt><dd><StatusBadge status={doc.displayStatus} /></dd></div>
        <div className="flex justify-between gap-3 border-t border-line pt-2.5"><dt className="text-muted">Total</dt><dd className="num font-medium">{formatMoney(doc.totals.grandTotal, doc.currency)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-muted">Received</dt><dd className="num">{formatMoney(doc.amountPaid, doc.currency)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="font-medium">Balance due</dt><dd className={cn('num font-semibold', doc.balanceDue > 0 ? 'text-ink' : 'text-emerald-700')}>{formatMoney(Math.max(0, doc.balanceDue), doc.currency)}</dd></div>
      </dl>
      {doc.status === 'draft' ? <Button variant="accent" className="mt-4 w-full" onClick={onIssue} icon={<FileCheck2 className="size-4" />}>Issue invoice</Button> : null}
      {['issued', 'partially_paid'].includes(doc.status) ? <Button variant="primary" className="mt-4 w-full" onClick={onPayment} icon={<Plus className="size-4 text-accent-light" />}>Record payment</Button> : null}
    </Section>
  );
}

function PaymentsCard({ doc, onAdd, refresh }: { doc: DocumentFull; onAdd: () => void; refresh: () => void }) {
  const invalidate = useInvalidate();
  return (
    <Section title="Payments" actions={['issued', 'partially_paid'].includes(doc.status) ? <Button size="xs" onClick={onAdd} icon={<Plus className="size-3.5" />}>Add</Button> : undefined}>
      {doc.advanceAmount > 0 ? (
        <div className="mb-2 flex justify-between text-[13px]"><span className="text-muted">Advance (from quotation)</span><span className="num">{formatMoney(doc.advanceAmount, doc.currency)}</span></div>
      ) : null}
      {!doc.payments.length ? <p className="text-[13px] text-muted">No payments recorded yet.</p> : (
        <ul className="divide-y divide-line">
          {doc.payments.map((p) => (
            <li key={p.id} className="flex items-start gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="num text-[14px] font-medium">{formatMoney(p.amount, doc.currency)}</div>
                <div className="text-[11.5px] text-muted">{formatDate(p.date)}{p.method ? ` · ${p.method}` : ''}{p.reference ? ` · ${p.reference}` : ''}</div>
                {p.note ? <div className="text-[12px] text-ink-2">{p.note}</div> : null}
              </div>
              {doc.status !== 'cancelled' ? (
                <IconButton label="Remove payment" onClick={async () => {
                  if (!(await confirm({ title: 'Remove this payment?', message: `${formatMoney(p.amount, doc.currency)} on ${formatDate(p.date)}`, confirmLabel: 'Remove', tone: 'danger' }))) return;
                  try { await api.del(`/api/documents/${doc.id}/payments/${p.id}`); invalidate('documents', 'dashboard'); refresh(); toast('Payment removed'); } catch (e) { toast.error(errorMessage(e)); }
                }}><Trash2 className="size-4" /></IconButton>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
