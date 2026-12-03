import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, Download, Eye, FilePlus2, FileText, Pencil, ReceiptText, Search, X } from 'lucide-react';
import { api, errorMessage, qs } from '../lib/api';
import { useDebounced, useTitle, useUsers } from '../lib/hooks';
import { toast } from '../lib/toast';
import { downloadPdf } from '../components/docActions';
import { Button, Chip, EmptyState, IconButton, Input, PageHeader, PageLoader, Select, StatusBadge } from '../components/ui';
import { INVOICE_FILTERS, PROFORMA_FILTERS } from '@shared/status';
import { formatDate, formatMoney } from '@shared/format';
import type { DocSummary, DocType } from '@shared/types';

export function DocumentsListPage({ type }: { type: DocType }) {
  const isPI = type === 'proforma';
  useTitle(isPI ? 'Proforma Invoices' : 'Final Invoices');
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || 'all';
  const [q, setQ] = useState(params.get('q') || '');
  const [salesperson, setSalesperson] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [limit, setLimit] = useState(100);
  const dq = useDebounced(q.trim(), 250);
  const { data: users } = useUsers();
  const nav = useNavigate();
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['documents', type, status, dq, salesperson, from, to, limit],
    queryFn: () => api.get<{ rows: DocSummary[]; total: number }>(`/api/documents${qs({ type, status, q: dq, salesperson, from, to, limit })}`),
    placeholderData: keepPreviousData,
  });
  const filters = isPI ? PROFORMA_FILTERS : INVOICE_FILTERS;
  const setStatus = (s: string) => { const p = new URLSearchParams(params); if (s === 'all') p.delete('status'); else p.set('status', s); setParams(p, { replace: true }); };
  const anyFilter = dq || salesperson || from || to;
  const total = data?.rows.reduce((a, r) => a + (r.status === 'cancelled' || r.status === 'rejected' ? 0 : r.grandTotal), 0) ?? 0;
  const balance = data?.rows.reduce((a, r) => a + (['issued', 'partially_paid'].includes(r.status) ? r.balance : 0), 0) ?? 0;

  return (
    <div>
      <PageHeader
        eyebrow={isPI ? 'Quotations' : 'Billing'}
        title={isPI ? 'Proforma Invoices' : 'Final Invoices'}
        subtitle={isPI ? 'Every quotation sent to clients. Approved ones convert to a Final Invoice in one click.' : 'Invoices are created by converting an approved Proforma Invoice — nothing is typed twice.'}
        actions={isPI ? (
          <Link to="/documents/new"><Button variant="primary" icon={<FilePlus2 className="size-4 text-accent-light" />}>New Proforma Invoice</Button></Link>
        ) : (
          <>
            <Link to="/proformas?status=approved"><Button variant="primary" icon={<ReceiptText className="size-4 text-accent-light" />}>Convert an approved PI</Button></Link>
            <Link to="/documents/new?type=invoice"><Button variant="ghost">Blank invoice</Button></Link>
          </>
        )}
      />

      <div className="mb-4 flex flex-col gap-3">
        <div className="scroll-thin -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {filters.map((f) => <Chip key={f.key} active={status === f.key} onClick={() => setStatus(f.key)}>{f.label}</Chip>)}
        </div>
        <div className="flex flex-col gap-2 lg:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Number, client, phone, project, product, colour code…" className="pl-10" aria-label="Search" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            {users && users.length > 1 ? (
              <Select value={salesperson} onChange={(e) => setSalesperson(e.target.value)} className="sm:w-44" aria-label="Salesperson">
                <option value="">All salespeople</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </Select>
            ) : null}
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" className="sm:w-40" />
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" className="sm:w-40" />
            {anyFilter ? <Button variant="ghost" onClick={() => { setQ(''); setSalesperson(''); setFrom(''); setTo(''); }} icon={<X className="size-4" />}>Clear</Button> : null}
          </div>
        </div>
      </div>

      {isLoading ? <PageLoader /> : !data?.rows.length ? (
        <div className="card">
          <EmptyState icon={isPI ? <FileText className="size-5" /> : <ReceiptText className="size-5" />} title={anyFilter || status !== 'all' ? 'Nothing matches' : isPI ? 'No Proforma Invoices yet' : 'No Final Invoices yet'}
            action={!anyFilter && status === 'all' ? (isPI ? <Link to="/documents/new"><Button variant="primary">Create the first one</Button></Link> : <Link to="/proformas"><Button>Go to Proforma Invoices</Button></Link>) : undefined}>
            {isPI ? 'Start from the catalogue or a client profile.' : 'Open an approved Proforma Invoice and press “Convert to Final Invoice”.'}
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-muted">
            <span>{data.total} document{data.total === 1 ? '' : 's'}{isFetching ? ' · updating…' : ''}</span>
            <span className="num">Shown value {formatMoney(total)}{!isPI && balance > 0 ? ` · outstanding ${formatMoney(balance)}` : ''}</span>
          </div>
          <div className="card hidden overflow-hidden md:block">
            <table className="w-full text-[13.5px]">
              <thead>
                <tr className="border-b border-line bg-neutral-50 text-left text-[11px] uppercase tracking-[0.12em] text-muted">
                  <th className="px-4 py-3 font-medium">{isPI ? 'PI no.' : 'Invoice no.'}</th>
                  <th className="px-4 py-3 font-medium">Client</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="hidden px-4 py-3 font-medium lg:table-cell">{isPI ? 'Valid until' : 'Due'}</th>
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="hidden px-4 py-3 font-medium xl:table-cell">Salesperson</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.rows.map((d) => (
                  <tr key={d.id} className="cursor-pointer transition-colors hover:bg-neutral-50" onClick={() => nav(`/documents/${d.id}`)}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-ink">{d.number || <span className="text-muted">Draft</span>}</div>
                      {d.type === 'invoice' && d.sourceNumber ? <div className="text-[11.5px] text-muted">from {d.sourceNumber}</div> : null}
                      {d.type === 'proforma' && d.convertedTo ? <div className="text-[11.5px] text-accent-dark">→ {d.convertedTo.number || 'invoice draft'}</div> : null}
                    </td>
                    <td className="max-w-[260px] px-4 py-3">
                      <div className="truncate text-ink">{d.clientName}</div>
                      <div className="truncate text-[11.5px] text-muted">{[d.reference, `${d.itemCount} item${d.itemCount === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-2">{formatDate(d.issueDate)}</td>
                    <td className="hidden whitespace-nowrap px-4 py-3 text-ink-2 lg:table-cell">{formatDate(isPI ? d.validUntil : d.dueDate) || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="num font-medium">{formatMoney(d.grandTotal, d.currency)}</div>
                      {!isPI && d.amountPaid > 0 && d.balance > 0.005 ? <div className="num text-[11.5px] text-muted">due {formatMoney(d.balance, d.currency)}</div> : null}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={d.displayStatus} /></td>
                    <td className="hidden px-4 py-3 text-ink-2 xl:table-cell">{d.salesperson || '—'}</td>
                    <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-0.5">
                        <IconButton label="Quick view" onClick={() => nav(`/documents/${d.id}`)}><Eye className="size-4" /></IconButton>
                        <IconButton label="Download PDF" onClick={() => downloadPdf(d.id).catch((e) => toast.error(errorMessage(e)))}><Download className="size-4" /></IconButton>
                        {(isPI && d.status !== 'converted') || d.status === 'draft' ? <IconButton label="Edit" onClick={() => nav(`/documents/${d.id}/edit`)}><Pencil className="size-4" /></IconButton> : <span className="size-8" />}
                        {isPI && d.status === 'approved' ? (
                          <Button size="xs" variant="accent" onClick={() => nav(`/documents/${d.id}?convert=1`)} icon={<ArrowRight className="size-3.5" />}>Convert</Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-2.5 md:hidden">
            {data.rows.map((d) => (
              <Link key={d.id} to={`/documents/${d.id}`} className="card flex flex-col gap-1.5 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{d.number || 'Draft'}</span>
                  <StatusBadge status={d.displayStatus} />
                </div>
                <div className="text-[14px]">{d.clientName}</div>
                <div className="flex items-center justify-between text-[12.5px] text-muted">
                  <span>{formatDate(d.issueDate)}{d.reference ? ` · ${d.reference}` : ''}</span>
                  <span className="num text-[14px] font-medium text-ink">{formatMoney(d.grandTotal, d.currency)}</span>
                </div>
              </Link>
            ))}
          </div>
          {data.total > data.rows.length ? <div className="mt-4 text-center"><Button onClick={() => setLimit((l) => l + 100)}>Show more</Button></div> : null}
        </>
      )}
    </div>
  );
}
