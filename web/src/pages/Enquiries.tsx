import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, Copy, Download, ExternalLink, FilePlus2, Inbox, Link2, Mail, MessageCircle, Phone, Search, UserRound } from 'lucide-react';
import { api, errorMessage, upl } from '../lib/api';
import { buildRequestPdf, saveBlob } from '../lib/pdf';
import { useDebounced, useInvalidate, useMe, useTitle, useUsers } from '../lib/hooks';
import { salespersonLink } from '../lib/contact';
import { toast } from '../lib/toast';
import { Badge, Button, Chip, EmptyState, Field, Input, Menu, MenuItem, Modal, PageHeader, PageLoader } from '../components/ui';
import { formatDateTime } from '@shared/format';
import type { RequestModel } from '@shared/request';

interface Enquiry {
  id: number; ref: string; name: string; phone: string; email: string | null; company: string | null; city: string | null; state: string | null;
  clientType: string | null; message: string | null; status: 'new' | 'contacted' | 'quoted' | 'closed';
  reference: string | null; salespersonName: string | null; salespersonPhone: string | null;
  items: {
    productId: number; name: string; code: string | null; collection: string | null; thickness: string | null; finish: string | null; slabs: number | null;
    image: string | null; size: string | null; tileUrl: string | null;
  }[];
  documentId: number | null; documentNumber: string | null; handledBy: string | null; createdAt: string;
}

/** The same PDF the client downloads after sending the request. */
async function downloadRequestPdf(e: Enquiry) {
  const { company } = await api.get<{ company: RequestModel['company'] }>('/api/portal/catalogue');
  const { blob, name } = await buildRequestPdf({
    ref: e.ref, createdAt: e.createdAt, company,
    client: { name: e.name, phone: e.phone, email: e.email, company: e.company, city: e.city, state: e.state, clientType: e.clientType },
    reference: e.reference, salesperson: { name: e.salespersonName, phone: e.salespersonPhone }, message: e.message,
    items: e.items.map((it) => ({
      name: it.name, code: it.code, collection: it.collection, size: it.size, thickness: it.thickness, finish: it.finish, slabs: it.slabs, image: it.image, tileUrl: it.tileUrl,
    })),
  });
  saveBlob(blob, name);
}

const STATUS: Record<Enquiry['status'], { label: string; tone: 'accent' | 'info' | 'success' | 'muted' }> = {
  new: { label: 'New', tone: 'accent' },
  contacted: { label: 'Contacted', tone: 'info' },
  quoted: { label: 'Proforma sent', tone: 'success' },
  closed: { label: 'Closed', tone: 'muted' },
};

export function EnquiriesPage() {
  useTitle('Client requests');
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 250);
  const nav = useNavigate();
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState<number | null>(null);
  const [pdfBusy, setPdfBusy] = useState<number | null>(null);
  const pdf = async (e: Enquiry) => {
    setPdfBusy(e.id);
    try { await downloadRequestPdf(e); } catch (err) { toast.error(errorMessage(err)); } finally { setPdfBusy(null); }
  };
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['enquiries', status, dq],
    queryFn: () => api.get<Enquiry[]>(`/api/enquiries?status=${status}${dq ? `&q=${encodeURIComponent(dq)}` : ''}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const portalUrl = `${window.location.origin}/`;
  const [linkOpen, setLinkOpen] = useState(false);

  const setStatusOf = async (e: Enquiry, s: Enquiry['status']) => {
    try { await api.post(`/api/enquiries/${e.id}/status`, { status: s }); invalidate('enquiries', 'enquiries-count', 'dashboard'); refetch(); } catch (err) { toast.error(errorMessage(err)); }
  };
  const convert = async (e: Enquiry) => {
    setBusy(e.id);
    try {
      const r = await api.post<{ documentId: number }>(`/api/enquiries/${e.id}/convert`);
      invalidate('enquiries', 'enquiries-count', 'documents', 'dashboard', 'clients');
      toast(`Proforma created for ${e.name} — add rates and send`);
      nav(`/documents/${r.documentId}/edit`);
    } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(null); }
  };

  return (
    <div>
      <SalespersonLinkDialog open={linkOpen} onClose={() => setLinkOpen(false)} />
      <PageHeader eyebrow="From your client page" title="Client requests"
        subtitle="Clients choose surfaces on your public page and send their details — no sign-in for them. Turn any request into a Proforma Invoice in one click."
        actions={<>
          <Button onClick={() => navigator.clipboard.writeText(portalUrl).then(() => toast('Client page link copied'))} icon={<Copy className="size-4" />}>Copy client page link</Button>
          <Button onClick={() => setLinkOpen(true)} icon={<Link2 className="size-4" />}>Salesperson link</Button>
          <a href="/" target="_blank" rel="noopener noreferrer"><Button variant="primary" icon={<ExternalLink className="size-4 text-accent-light" />}>Open client page</Button></a>
        </>} />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="scroll-thin -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {[['all', 'All'], ['new', 'New'], ['contacted', 'Contacted'], ['quoted', 'Proforma sent'], ['closed', 'Closed']].map(([k, l]) => <Chip key={k} active={status === k} onClick={() => setStatus(k)}>{l}</Chip>)}
        </div>
        <div className="relative lg:ml-auto lg:w-80">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone, reference, product…" className="pl-10" />
        </div>
      </div>
      {isLoading ? <PageLoader /> : !data?.length ? (
        <div className="card">
          <EmptyState icon={<Inbox className="size-5" />} title={status === 'all' && !dq ? 'No requests yet' : 'Nothing matches'}
            action={<a href="/" target="_blank" rel="noopener noreferrer"><Button>Open the client page</Button></a>}>
            Share your client page link on WhatsApp, Instagram or your website. Requests appear here automatically.
          </EmptyState>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {data.map((e) => {
            const phone = e.phone.replace(/\D/g, '');
            const wa = phone.length === 10 ? `91${phone}` : phone;
            return (
              <article key={e.id} className={`card p-4 sm:p-5 ${e.status === 'new' ? 'border-accent-light ring-1 ring-accent-light' : ''}`}>
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="display text-[18px] leading-tight">{e.name}</span>
                      <Badge tone={STATUS[e.status].tone} dot>{STATUS[e.status].label}</Badge>
                      {e.clientType ? <Badge>{e.clientType === 'Individual' ? 'Homeowner' : e.clientType}</Badge> : null}
                    </div>
                    <div className="mt-1 text-[13px] text-muted">
                      {[e.company, e.city, e.state].filter(Boolean).join(' · ')}{e.company || e.city || e.state ? ' · ' : ''}{e.ref} · {formatDateTime(e.createdAt)}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px]">
                      <a href={`tel:${e.phone}`} className="flex items-center gap-1.5 text-ink-2 hover:text-accent-dark"><Phone className="size-3.5" />{e.phone}</a>
                      {e.email ? <a href={`mailto:${e.email}`} className="flex items-center gap-1.5 text-ink-2 hover:text-accent-dark"><Mail className="size-3.5" />{e.email}</a> : null}
                    </div>
                    {e.reference || e.salespersonName || e.salespersonPhone ? (
                      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2">
                        {e.reference ? <span><span className="text-muted">Reference:</span> {e.reference}</span> : null}
                        {e.salespersonName || e.salespersonPhone ? (
                          <span className="flex items-center gap-1.5">
                            <UserRound className="size-3.5 text-muted" /><span className="text-muted">Salesperson:</span>
                            {[e.salespersonName, e.salespersonPhone].filter(Boolean).join(' · ')}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    {e.message ? <p className="mt-2.5 rounded-md bg-neutral-50 px-3 py-2 text-[13.5px] text-ink-2">“{e.message}”</p> : null}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {!e.items.length ? <span className="text-[13px] italic text-muted">No surfaces chosen yet. Call to help them pick.</span> : null}
                      {e.items.map((it) => (
                        <span key={it.productId} className="flex items-center gap-2 rounded-md border border-line bg-white py-1 pl-1 pr-3 text-[12.5px]">
                          {it.image ? <img src={upl(it.image)} alt="" className="size-7 rounded-md object-cover" /> : null}
                          <span className="font-medium">{it.name}</span>
                          <span className="text-muted">{[it.thickness, it.slabs ? `${it.slabs} slab${it.slabs === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-col lg:items-stretch">
                    {e.documentId ? (
                      <Link to={`/documents/${e.documentId}`}><Button className="w-full" icon={<ArrowRight className="size-4" />}>Open {e.documentNumber || 'proforma'}</Button></Link>
                    ) : (
                      <Button variant="primary" loading={busy === e.id} onClick={() => convert(e)} icon={<FilePlus2 className="size-4 text-accent-light" />}>Create Proforma</Button>
                    )}
                    <div className="flex gap-2">
                      <Button size="sm" loading={pdfBusy === e.id} onClick={() => pdf(e)} icon={pdfBusy !== e.id ? <Download className="size-3.5" /> : undefined}>PDF</Button>
                      <a href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hello ${e.name.split(' ')[0]}, thank you for your Artizia request ${e.ref}.`)}`} target="_blank" rel="noopener noreferrer" onClick={() => e.status === 'new' && setStatusOf(e, 'contacted')}>
                        <Button size="sm" icon={<MessageCircle className="size-3.5" />}>WhatsApp</Button>
                      </a>
                      <Menu width="w-48" trigger={(_o, t) => <Button size="sm" variant="ghost" onClick={t}>Status</Button>}>
                        {(close) => (Object.keys(STATUS) as Enquiry['status'][]).filter((s) => s !== e.status).map((s) => (
                          <MenuItem key={s} onClick={() => { close(); setStatusOf(e, s); }}>Mark as {STATUS[s].label.toLowerCase()}</MenuItem>
                        ))}
                      </Menu>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- salesperson's own link */

/** Each salesperson shares their own link: it fills in their name and number, and all follow-ups go to them. */
function SalespersonLinkDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: me } = useMe();
  const { data: users } = useUsers();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  useEffect(() => {
    if (open && me) { setName(me.name); setPhone(me.phone || ''); }
  }, [open, me]);
  const team = (users || []).filter((u) => u.active && u.phone);
  const ok = name.trim().length >= 2 && phone.replace(/\D/g, '').length >= 10;
  const link = ok ? salespersonLink(name, phone) : '';
  const share = `Hello, choose your Artizia quartz surfaces here and send me your request: ${link}`;
  return (
    <Modal open={open} onClose={onClose} size="sm" title="Salesperson link"
      description="Share this link with your clients. Your name and number are already filled in on their form, and every follow-up message from them comes to you only.">
      <div className="flex flex-col gap-4">
        {team.length > 1 ? (
          <div className="flex flex-wrap gap-1.5">
            {team.map((u) => (
              <button key={u.id} type="button" onClick={() => { setName(u.name); setPhone(u.phone || ''); }}
                className={`h-8 rounded-md border px-3 text-[12.5px] ${u.name === name && u.phone === phone ? 'border-ink bg-ink text-white' : 'border-line-strong text-ink-2 hover:border-ink'}`}>
                {u.name}
              </button>
            ))}
          </div>
        ) : null}
        <Field label="Salesperson name" htmlFor="sl-name"><Input id="sl-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></Field>
        <Field label="Salesperson mobile number" htmlFor="sl-phone" hint={me && !me.phone && name === me.name ? 'Tip: ask the administrator to add your mobile in Settings → Users, so it is filled in next time.' : undefined}>
          <Input id="sl-phone" value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" maxLength={30} placeholder="+91" />
        </Field>
        {ok ? (
          <div className="break-all rounded-md bg-neutral-50 px-3 py-2.5 text-[12.5px] text-ink-2">{link}</div>
        ) : (
          <div className="rounded-md bg-neutral-50 px-3 py-2.5 text-[12.5px] text-muted">Enter a name and a 10-digit mobile number to make the link.</div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button disabled={!ok} onClick={() => navigator.clipboard.writeText(link).then(() => toast('Salesperson link copied'))} icon={<Copy className="size-4" />}>Copy link</Button>
          <a href={ok ? `https://wa.me/?text=${encodeURIComponent(share)}` : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!ok} className={ok ? '' : 'pointer-events-none opacity-50'}>
            <Button className="w-full" icon={<MessageCircle className="size-4" />}>Share on WhatsApp</Button>
          </a>
        </div>
      </div>
    </Modal>
  );
}
