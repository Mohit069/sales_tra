import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FilePlus2, Mail, MessageCircle, Phone, Plus, Search, Trash2, Users } from 'lucide-react';
import { api, errorMessage, upl } from '../lib/api';
import { useDebounced, useInvalidate, useMe, useTitle } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Breadcrumb } from '../components/Layout';
import { ClientCard, ClientFormModal } from '../components/ClientForm';
import { StatTile } from '../components/charts';
import { Badge, Button, Chip, confirm, EmptyState, ErrorState, Input, PageHeader, PageLoader, Section, Segmented, StatusBadge } from '../components/ui';
import { CLIENT_TYPES } from '@shared/states';
import { formatDate, formatDateTime, formatMoney, formatMoneyShort, formatNumber } from '@shared/format';
import { unitLabel } from '@shared/units';
import type { Client, DocSummary } from '@shared/types';

type ClientRow = Client & { docCount: number; invoiced: number; outstanding: number; lastActivity: string | null };

export function ClientsPage() {
  useTitle('Clients');
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [creating, setCreating] = useState(false);
  const dq = useDebounced(q.trim(), 250);
  const nav = useNavigate();
  const { data, isLoading } = useQuery({
    queryKey: ['clients', 'list', dq, type],
    queryFn: () => api.get<ClientRow[]>(`/api/clients?limit=500${dq ? `&q=${encodeURIComponent(dq)}` : ''}${type ? `&type=${encodeURIComponent(type)}` : ''}`),
    placeholderData: keepPreviousData,
  });
  return (
    <div>
      <PageHeader eyebrow="Relationships" title="Clients" subtitle="Architects, designers, dealers, builders and homeowners — with every quotation, invoice and price you’ve given them."
        actions={<Button variant="primary" onClick={() => setCreating(true)} icon={<Plus className="size-4 text-accent-light" />}>New client</Button>} />
      <div className="mb-4 flex flex-col gap-3">
        <div className="relative max-w-xl">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, contact person, phone, e-mail, GSTIN…" className="pl-10" aria-label="Search clients" />
        </div>
        <div className="scroll-thin -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <Chip active={!type} onClick={() => setType('')}>All types</Chip>
          {CLIENT_TYPES.map((t) => <Chip key={t} active={type === t} onClick={() => setType(type === t ? '' : t)}>{t}</Chip>)}
        </div>
      </div>
      {isLoading ? <PageLoader /> : !data?.length ? (
        <div className="card"><EmptyState icon={<Users className="size-5" />} title={dq || type ? 'No clients match' : 'No clients yet'} action={<Button variant="primary" onClick={() => setCreating(true)}>Add a client</Button>}>Client details are saved once and reused on every quotation.</EmptyState></div>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="border-b border-line bg-neutral-50 text-left text-[11px] uppercase tracking-[0.12em] text-muted">
                <th className="px-4 py-3 font-medium">Client</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">Contact</th>
                <th className="hidden px-4 py-3 font-medium lg:table-cell">Type</th>
                <th className="hidden px-4 py-3 text-right font-medium sm:table-cell">Documents</th>
                <th className="px-4 py-3 text-right font-medium">Invoiced</th>
                <th className="hidden px-4 py-3 text-right font-medium md:table-cell">Outstanding</th>
                <th className="hidden px-4 py-3 font-medium xl:table-cell">Last activity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.map((c) => (
                <tr key={c.id} className="cursor-pointer hover:bg-neutral-50" onClick={() => nav(`/clients/${c.id}`)}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{c.name}</div>
                    <div className="text-[11.5px] text-muted">{[c.state, c.gstin].filter(Boolean).join(' · ') || '—'}</div>
                  </td>
                  <td className="hidden px-4 py-3 md:table-cell"><div>{c.contactPerson || '—'}</div><div className="text-[11.5px] text-muted">{c.phone}</div></td>
                  <td className="hidden px-4 py-3 lg:table-cell">{c.clientType ? <Badge>{c.clientType}</Badge> : '—'}</td>
                  <td className="num hidden px-4 py-3 text-right sm:table-cell">{c.docCount}</td>
                  <td className="num px-4 py-3 text-right">{c.invoiced ? formatMoneyShort(c.invoiced) : '—'}</td>
                  <td className="num hidden px-4 py-3 text-right md:table-cell">{c.outstanding > 0.005 ? <span className="font-medium text-ink">{formatMoneyShort(c.outstanding)}</span> : '—'}</td>
                  <td className="hidden px-4 py-3 text-ink-2 xl:table-cell">{c.lastActivity ? formatDateTime(c.lastActivity).split(',')[0] : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ClientFormModal open={creating} onClose={() => setCreating(false)} onSaved={(c) => nav(`/clients/${c.id}`)} />
    </div>
  );
}

interface ClientProfile {
  client: Client;
  stats: { quoted: number; proformas: number; invoices: number; invoiced: number; received: number; outstanding: number; converted: number };
  documents: DocSummary[];
  products: { productId: number | null; name: string; code: string | null; collection: string | null; imageThumb: string | null; times: number; totalQty: number; orderedQty: number; lastRate: number | null; lastUnit: string | null; lastDate: string }[];
}

export function ClientDetailPage() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const invalidate = useInvalidate();
  const { data: me } = useMe();
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<'documents' | 'products' | 'notes'>('documents');
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['client', id, 'profile'], queryFn: () => api.get<ClientProfile>(`/api/clients/${id}`) });
  useTitle(data?.client.name || 'Client');
  if (isLoading) return <PageLoader />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;
  const { client: c, stats, documents, products } = data;
  const phone = (c.phone || '').replace(/\D/g, '');
  const conversion = stats.proformas ? Math.round((stats.converted / stats.proformas) * 100) : 0;
  return (
    <div>
      <Breadcrumb items={[{ label: 'Clients', to: '/clients' }, { label: c.name }]} />
      <div className="card mb-6 p-5 sm:p-6">
        <ClientCard client={c} onEdit={() => setEditing(true)} />
        <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-5">
          <Link to={`/documents/new?client=${c.id}`}><Button variant="primary" icon={<FilePlus2 className="size-4 text-accent-light" />}>New Proforma Invoice</Button></Link>
          {c.phone ? <a href={`tel:${c.phone}`}><Button icon={<Phone className="size-4" />}>Call</Button></a> : null}
          {phone ? <a href={`https://wa.me/${phone.length === 10 ? `91${phone}` : phone}`} target="_blank" rel="noopener noreferrer"><Button icon={<MessageCircle className="size-4" />}>WhatsApp</Button></a> : null}
          {c.email ? <a href={`mailto:${c.email}`}><Button icon={<Mail className="size-4" />}>E-mail</Button></a> : null}
          {me?.role === 'admin' ? (
            <Button variant="ghost" className="ml-auto text-red-700" icon={<Trash2 className="size-4" />} onClick={async () => {
              if (!(await confirm({ title: `Remove ${c.name}?`, message: documents.length ? 'This client has documents, so they will be archived (hidden from lists) but kept for your records.' : 'The client will be deleted.', confirmLabel: 'Remove', tone: 'danger' }))) return;
              try { await api.del(`/api/clients/${c.id}`); invalidate('clients'); toast('Client removed'); nav('/clients'); } catch (e) { toast.error(errorMessage(e)); }
            }}>Remove</Button>
          ) : null}
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatTile label="Total business (invoiced)" value={formatMoneyShort(stats.invoiced)} sub={`${stats.invoices} invoice${stats.invoices === 1 ? '' : 's'} · ${formatMoneyShort(stats.received)} received`} />
        <StatTile label="Outstanding" value={formatMoneyShort(stats.outstanding)} tone={stats.outstanding > 0 ? 'danger' : undefined} sub={stats.outstanding > 0 ? 'Balance on issued invoices' : 'Nothing due'} />
        <StatTile label="Quoted" value={formatMoneyShort(stats.quoted)} sub={`${stats.proformas} proforma${stats.proformas === 1 ? '' : 's'}`} />
        <StatTile label="Converted" value={`${conversion}%`} sub={`${stats.converted} of ${stats.proformas} proformas became invoices`} />
      </div>

      <Segmented className="mb-4" value={tab} onChange={setTab} options={[
        { value: 'documents', label: 'Documents', count: documents.length },
        { value: 'products', label: 'Products & prices', count: products.length },
        { value: 'notes', label: 'Notes' },
      ]} />

      {tab === 'documents' ? (
        <div className="card overflow-hidden">
          {!documents.length ? <EmptyState title="No documents yet" action={<Link to={`/documents/new?client=${c.id}`}><Button variant="primary">Create a Proforma Invoice</Button></Link>} /> : (
            <ul className="divide-y divide-line">
              {documents.map((d) => (
                <li key={d.id}>
                  <Link to={`/documents/${d.id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-neutral-50">
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-medium">{d.number || 'Draft'} <span className="font-normal text-muted">· {d.type === 'proforma' ? 'Proforma' : 'Final invoice'}</span></div>
                      <div className="truncate text-[12px] text-muted">{formatDate(d.issueDate)}{d.reference ? ` · ${d.reference}` : ''} · {d.itemCount} item{d.itemCount === 1 ? '' : 's'}{d.sourceNumber ? ` · from ${d.sourceNumber}` : ''}{d.convertedTo ? ` · → ${d.convertedTo.number || 'invoice draft'}` : ''}</div>
                    </div>
                    <div className="text-right">
                      <div className="num text-[14px]">{formatMoney(d.grandTotal, d.currency)}</div>
                      {d.type === 'invoice' && d.balance > 0.005 && !['draft', 'cancelled'].includes(d.status) ? <div className="num text-[11.5px] text-muted">due {formatMoney(d.balance, d.currency)}</div> : null}
                    </div>
                    <StatusBadge status={d.displayStatus} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : tab === 'products' ? (
        <div className="card overflow-hidden">
          {!products.length ? <EmptyState title="No products quoted yet" /> : (
            <table className="w-full text-[13.5px]">
              <thead>
                <tr className="border-b border-line bg-neutral-50 text-left text-[11px] uppercase tracking-[0.12em] text-muted">
                  <th className="px-4 py-3 font-medium">Product</th>
                  <th className="px-4 py-3 text-right font-medium">Last price</th>
                  <th className="hidden px-4 py-3 text-right font-medium sm:table-cell">Quoted qty</th>
                  <th className="hidden px-4 py-3 text-right font-medium sm:table-cell">Ordered qty</th>
                  <th className="hidden px-4 py-3 font-medium md:table-cell">Last quoted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {products.map((p) => (
                  <tr key={`${p.productId}-${p.name}`}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {p.imageThumb ? <img src={upl(p.imageThumb)} alt="" className="size-10 rounded-md object-cover" /> : <div className="size-10 rounded-md bg-neutral-100" />}
                        <div><div className="font-medium">{p.name}</div><div className="text-[11.5px] text-muted">{[p.code ? `No. ${p.code}` : null, p.collection].filter(Boolean).join(' · ')} · {p.times} time{p.times === 1 ? '' : 's'}</div></div>
                      </div>
                    </td>
                    <td className="num px-4 py-3 text-right">{p.lastRate !== null ? `${formatMoney(p.lastRate)} / ${unitLabel(p.lastUnit || '')}` : '—'}</td>
                    <td className="num hidden px-4 py-3 text-right sm:table-cell">{formatNumber(p.totalQty, 2)}</td>
                    <td className="num hidden px-4 py-3 text-right sm:table-cell">{p.orderedQty ? formatNumber(p.orderedQty, 2) : '—'}</td>
                    <td className="hidden px-4 py-3 md:table-cell">{formatDate(p.lastDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <Section title="Notes" description="Internal — never printed" actions={<Button size="sm" onClick={() => setEditing(true)}>Edit</Button>}>
          <p className="whitespace-pre-line text-[14px] text-ink-2">{c.notes || 'No notes yet.'}</p>
        </Section>
      )}
      <ClientFormModal open={editing} onClose={() => setEditing(false)} client={c} onSaved={() => { refetch(); invalidate('clients'); }} />
    </div>
  );
}
