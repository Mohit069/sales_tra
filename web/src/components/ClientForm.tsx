import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, Mail, MapPin, Pencil, Phone, Plus, Repeat, Search, UserRound } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useClickOutside, useDebounced, useInvalidate } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Badge, Button, cn, Field, Input, Modal, Select, Textarea, Toggle } from './ui';
import { CLIENT_TYPES, INDIAN_STATES, stateByCode, validateGstin } from '@shared/states';
import type { Client } from '@shared/types';

const empty = {
  name: '', contactPerson: '', phone: '', email: '', billingAddress: '', shippingAddress: '', shippingSame: true,
  gstin: '', state: '', stateCode: '', country: 'India', clientType: '', notes: '',
};

export function ClientFormModal({ open, onClose, client, onSaved, initialName }: { open: boolean; onClose: () => void; client?: Client | null; onSaved: (c: Client) => void; initialName?: string }) {
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const invalidate = useInvalidate();

  useEffect(() => {
    if (!open) return;
    setError('');
    setF(client ? {
      name: client.name, contactPerson: client.contactPerson || '', phone: client.phone || '', email: client.email || '',
      billingAddress: client.billingAddress || '', shippingAddress: client.shippingAddress || '', shippingSame: client.shippingSame,
      gstin: client.gstin || '', state: client.state || '', stateCode: client.stateCode || '', country: client.country || 'India',
      clientType: client.clientType || '', notes: client.notes || '',
    } : { ...empty, name: initialName || '' });
  }, [open, client, initialName]);

  const set = (patch: Partial<typeof empty>) => setF((x) => ({ ...x, ...patch }));
  const gst = useMemo(() => validateGstin(f.gstin), [f.gstin]);
  const india = !f.country || f.country.trim().toLowerCase() === 'india';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!f.name.trim()) { setError('Client / company name is required'); return; }
    setBusy(true);
    try {
      const saved = client ? await api.put<Client>(`/api/clients/${client.id}`, f) : await api.post<Client>('/api/clients', f);
      invalidate('clients', 'client', 'search');
      toast(client ? 'Client updated' : 'Client added');
      onSaved(saved);
      onClose();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} size="lg" title={client ? 'Edit client' : 'New client'} description="Saved for future quotations — you won’t need to type these details again."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="client-form" loading={busy}>{client ? 'Save changes' : 'Add client'}</Button></>}>
      <form id="client-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Field label="Client / company name" required className="sm:col-span-2"><Input value={f.name} onChange={(e) => set({ name: e.target.value })} autoFocus placeholder="e.g. Studio Interiors Pvt Ltd" /></Field>
        <Field label="Contact person"><Input value={f.contactPerson} onChange={(e) => set({ contactPerson: e.target.value })} /></Field>
        <Field label="Client type">
          <Select value={f.clientType} onChange={(e) => set({ clientType: e.target.value })}>
            <option value="">—</option>
            {CLIENT_TYPES.map((t) => <option key={t}>{t}</option>)}
            {f.clientType && !CLIENT_TYPES.includes(f.clientType) ? <option>{f.clientType}</option> : null}
          </Select>
        </Field>
        <Field label="Phone"><Input type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+91 …" /></Field>
        <Field label="E-mail"><Input type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label="Billing address" className="sm:col-span-2"><Textarea rows={2} value={f.billingAddress} onChange={(e) => set({ billingAddress: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Toggle checked={f.shippingSame} onChange={(v) => set({ shippingSame: v })} label="Shipping address is the same as billing" /></div>
        {!f.shippingSame ? <Field label="Shipping address" className="sm:col-span-2"><Textarea rows={2} value={f.shippingAddress} onChange={(e) => set({ shippingAddress: e.target.value })} /></Field> : null}
        <Field label="GSTIN" error={f.gstin && !gst.ok ? gst.message : null} hint={gst.ok && gst.stateCode && !f.stateCode ? `State will be set from the GSTIN (${stateByCode(gst.stateCode)?.name})` : 'Leave empty for unregistered clients'}>
          <Input value={f.gstin} maxLength={15} className="uppercase tracking-wider" onChange={(e) => {
            const g = e.target.value.toUpperCase().replace(/\s/g, '');
            const v = validateGstin(g);
            const st = v.stateCode ? stateByCode(v.stateCode) : undefined;
            set({ gstin: g, ...(st && india ? { state: st.name, stateCode: st.code } : {}) });
          }} />
        </Field>
        <Field label="Country"><Input value={f.country} onChange={(e) => set({ country: e.target.value })} /></Field>
        {india ? (
          <>
            <Field label="State">
              <Select value={f.stateCode} onChange={(e) => { const st = stateByCode(e.target.value); set({ stateCode: e.target.value, state: st?.name || '' }); }}>
                <option value="">Select state…</option>
                {INDIAN_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
              </Select>
            </Field>
            <Field label="State code"><Input value={f.stateCode} readOnly className="bg-neutral-50" /></Field>
          </>
        ) : (
          <Field label="State / region" className="sm:col-span-2"><Input value={f.state} onChange={(e) => set({ state: e.target.value, stateCode: '' })} /></Field>
        )}
        <Field label="Notes" hint="Internal — never printed on documents" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        {error ? <p className="rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800 sm:col-span-2">{error}</p> : null}
      </form>
    </Modal>
  );
}

/** Search-as-you-type client picker with "new client" shortcut. */
export function ClientPicker({ onPick, autoFocus }: { onPick: (c: Client) => void; autoFocus?: boolean }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const dq = useDebounced(q.trim(), 200);
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));
  const input = useRef<HTMLInputElement>(null);
  const { data, isFetching } = useQuery({
    queryKey: ['clients', 'pick', dq],
    queryFn: () => api.get<(Client & { docCount: number })[]>(`/api/clients?limit=12${dq ? `&q=${encodeURIComponent(dq)}` : ''}`),
    enabled: open,
    staleTime: 10_000,
  });
  useEffect(() => { if (autoFocus) input.current?.focus(); }, [autoFocus]);
  return (
    <div ref={ref} className="relative">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
            placeholder="Search clients by name, phone, GSTIN…" className="field h-11 pl-10" aria-label="Search clients" />
        </div>
        <Button size="lg" className="h-11" onClick={() => setCreating(true)} icon={<Plus className="size-4" />}>New client</Button>
      </div>
      {open ? (
        <div className="animate-rise absolute inset-x-0 top-full z-30 mt-1.5 max-h-80 overflow-y-auto rounded-md border border-line bg-white py-1 shadow-lift scroll-thin">
          {!data?.length ? (
            <div className="px-4 py-5 text-center text-[13px] text-muted">
              {isFetching ? 'Searching…' : dq ? <>No client called “{dq}”. <button className="text-accent-dark underline" onClick={() => setCreating(true)}>Create it</button></> : 'No clients yet'}
            </div>
          ) : data.map((c) => (
            <button key={c.id} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-neutral-50" onClick={() => { onPick(c); setOpen(false); setQ(''); }}>
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-neutral-100 text-[12px] font-medium text-accent-dark">{c.name.slice(0, 2).toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{c.name}</span>
                <span className="block truncate text-[12px] text-muted">{[c.contactPerson, c.phone, c.state].filter(Boolean).join(' · ')}</span>
              </span>
              {c.clientType ? <Badge>{c.clientType}</Badge> : null}
            </button>
          ))}
        </div>
      ) : null}
      <ClientFormModal open={creating} onClose={() => setCreating(false)} initialName={q} onSaved={(c) => { onPick(c); setQ(''); }} />
    </div>
  );
}

export function ClientCard({ client, onEdit, onChange, compact }: { client: Partial<Client> & { name: string }; onEdit?: () => void; onChange?: () => void; compact?: boolean }) {
  return (
    <div className={cn('flex flex-col gap-4 sm:flex-row sm:items-start', compact && 'gap-3')}>
      <div className="flex size-12 shrink-0 items-center justify-center rounded-md bg-accent-50 text-accent-dark ring-1 ring-accent-light"><Building2 className="size-5" strokeWidth={1.6} /></div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <div className="display text-[18px] leading-tight">{client.name}</div>
          {client.clientType ? <Badge>{client.clientType}</Badge> : null}
        </div>
        <div className="mt-2 grid gap-x-6 gap-y-1 text-[13px] text-ink-2 sm:grid-cols-2">
          {client.contactPerson ? <span className="flex items-center gap-2"><UserRound className="size-3.5 text-faint" />{client.contactPerson}</span> : null}
          {client.phone ? <span className="flex items-center gap-2"><Phone className="size-3.5 text-faint" />{client.phone}</span> : null}
          {client.email ? <span className="flex items-center gap-2 truncate"><Mail className="size-3.5 text-faint" />{client.email}</span> : null}
          {client.state ? <span className="flex items-center gap-2"><MapPin className="size-3.5 text-faint" />{client.state}{client.stateCode ? ` (${client.stateCode})` : ''}</span> : null}
          {client.gstin ? <span className="text-muted">GSTIN <span className="tracking-wide text-ink-2">{client.gstin}</span></span> : <span className="text-muted">No GSTIN (unregistered)</span>}
        </div>
      </div>
      {onEdit || onChange ? (
        <div className="flex shrink-0 gap-2">
          {onEdit ? <Button size="sm" onClick={onEdit} icon={<Pencil className="size-3.5" />}>Edit</Button> : null}
          {onChange ? <Button size="sm" variant="ghost" onClick={onChange} icon={<Repeat className="size-3.5" />}>Change</Button> : null}
        </div>
      ) : null}
    </div>
  );
}
