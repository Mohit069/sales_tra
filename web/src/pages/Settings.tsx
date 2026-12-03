import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, Download, ImageUp, Plus, Save, Trash2, UserPlus } from 'lucide-react';
import { api, errorMessage, upl } from '../lib/api';
import { keys, useMe, useSettings, useTitle, useUsers, type SettingsResponse } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Badge, Button, Field, IconButton, Input, Modal, NumberInput, PageHeader, PageLoader, Section, Segmented, Select, Textarea, Toggle } from '../components/ui';
import { INDIAN_STATES, stateByCode, validateGstin } from '@shared/states';
import { formatDocNumber } from '@shared/numbering';
import { CURRENCIES } from '@shared/defaults';
import { formatDateTime, todayISO } from '@shared/format';
import type { Settings, User } from '@shared/types';

type Tab = 'company' | 'documents' | 'tax' | 'bank' | 'users' | 'data';

export function SettingsPage() {
  useTitle('Settings');
  const { data: me } = useMe();
  const { data } = useSettings();
  const [tab, setTab] = useState<Tab>('company');
  if (me && me.role !== 'admin') return <Navigate to="/staff" replace />;
  if (!data) return <PageLoader />;
  return (
    <div>
      <PageHeader eyebrow="Administration" title="Settings" subtitle="Company details, numbering, tax and defaults used on every Proforma and Final Invoice." />
      <Segmented className="mb-6" value={tab} onChange={setTab} options={[
        { value: 'company', label: 'Company' }, { value: 'documents', label: 'Documents & numbering' }, { value: 'tax', label: 'Tax & units' },
        { value: 'bank', label: 'Bank details' }, { value: 'users', label: 'Users' }, { value: 'data', label: 'Backup & export' },
      ]} />
      {tab === 'users' ? <UsersTab /> : tab === 'data' ? <DataTab /> : <SettingsForm tab={tab} data={data} />}
    </div>
  );
}

function SettingsForm({ tab, data }: { tab: Exclude<Tab, 'users' | 'data'>; data: SettingsResponse }) {
  const qc = useQueryClient();
  const [s, setS] = useState<Settings>(data.settings);
  const [busy, setBusy] = useState(false);
  useEffect(() => setS(data.settings), [data.settings]);
  const dirty = JSON.stringify(s) !== JSON.stringify(data.settings);
  const set = <K extends keyof Settings>(k: K, v: Partial<Settings[K]>) => setS((x) => ({ ...x, [k]: Array.isArray(x[k]) ? v : { ...(x[k] as object), ...v } }));
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.put<{ settings: Settings }>('/api/settings', s);
      qc.setQueryData(keys.settings, { ...data, settings: r.settings });
      qc.invalidateQueries({ queryKey: keys.settings });
      toast('Settings saved');
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const c = s.company;
  const gst = validateGstin(c.gstin);

  return (
    <div className="pb-24">
      {tab === 'company' ? (
        <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
          <Section title="Company on documents" description="Printed in the ‘From’ block of every Proforma and Final Invoice.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Brand name" hint="Shown in footers and headings"><Input value={c.displayName} onChange={(e) => set('company', { displayName: e.target.value })} /></Field>
              <Field label="Tagline"><Input value={c.tagline} onChange={(e) => set('company', { tagline: e.target.value })} /></Field>
              <Field label="Legal entity name" hint="Registered company name for GST documents — not published on the website, please fill in" className="sm:col-span-2">
                <Input value={c.legalName} onChange={(e) => set('company', { legalName: e.target.value })} placeholder="e.g. … Private Limited" />
              </Field>
              <Field label="Address" className="sm:col-span-2"><Textarea rows={3} value={c.address} onChange={(e) => set('company', { address: e.target.value })} /></Field>
              <Field label="Phone"><Input value={c.phone} onChange={(e) => set('company', { phone: e.target.value })} /></Field>
              <Field label="WhatsApp" hint="Shown to clients on the request page"><Input value={c.whatsapp} onChange={(e) => set('company', { whatsapp: e.target.value })} /></Field>
              <Field label="E-mail"><Input value={c.email} onChange={(e) => set('company', { email: e.target.value })} /></Field>
              <Field label="Website"><Input value={c.website} onChange={(e) => set('company', { website: e.target.value })} /></Field>
              <Field label="GSTIN" error={c.gstin && !gst.ok ? gst.message : null}><Input value={c.gstin} className="uppercase tracking-wider" maxLength={15} onChange={(e) => set('company', { gstin: e.target.value.toUpperCase() })} /></Field>
              <Field label="PAN"><Input value={c.pan} className="uppercase tracking-wider" maxLength={10} onChange={(e) => set('company', { pan: e.target.value.toUpperCase() })} /></Field>
              <Field label="State (for CGST/SGST vs IGST)">
                <Select value={c.stateCode} onChange={(e) => set('company', { stateCode: e.target.value, state: stateByCode(e.target.value)?.name || '' })}>
                  {INDIAN_STATES.map((st) => <option key={st.code} value={st.code}>{st.name} ({st.code})</option>)}
                </Select>
              </Field>
              <Field label="Proforma title"><Input value={c.proformaTitle} onChange={(e) => set('company', { proformaTitle: e.target.value })} /></Field>
              <Field label="Final invoice title" hint="e.g. Tax Invoice"><Input value={c.invoiceTitle} onChange={(e) => set('company', { invoiceTitle: e.target.value })} /></Field>
              <Field label="Authorised signatory name"><Input value={c.signatoryName} onChange={(e) => set('company', { signatoryName: e.target.value })} /></Field>
              <Field label="Signatory title"><Input value={c.signatoryTitle} onChange={(e) => set('company', { signatoryTitle: e.target.value })} /></Field>
            </div>
          </Section>
          <div className="flex flex-col gap-5">
            <BrandImage kind="logo" label="Logo" hint="Transparent PNG works best. Default: the Artizia logo." current={data.settings.company.logo} fallback="/brand/logo-full-dark.png" />
            <BrandImage kind="signature" label="Signature / stamp" hint="Printed above the signatory line." current={data.settings.company.signature} />
          </div>
        </div>
      ) : tab === 'documents' ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <Section title="Numbering" description="Tokens: {SEQ} running number · {FY} 26-27 · {FYYY} 2026-27 · {YYYY} · {YY} · {MM}">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Proforma format" hint={`Next: ${formatDocNumber(s.numbering.proformaFormat, data.numbering.proforma.next, todayISO(), s.numbering)}`}><Input value={s.numbering.proformaFormat} onChange={(e) => set('numbering', { proformaFormat: e.target.value })} /></Field>
              <Field label="Final invoice format" hint={`Next: ${formatDocNumber(s.numbering.invoiceFormat, data.numbering.invoice.next, todayISO(), s.numbering)}`}><Input value={s.numbering.invoiceFormat} onChange={(e) => set('numbering', { invoiceFormat: e.target.value })} /></Field>
              <Field label="Digits in running number"><NumberInput value={s.numbering.padding} onChange={(v) => set('numbering', { padding: v ?? 4 })} /></Field>
              <Field label="Restart numbering">
                <Select value={s.numbering.reset} onChange={(e) => set('numbering', { reset: e.target.value as Settings['numbering']['reset'] })}>
                  <option value="fy">Every financial year (April)</option>
                  <option value="year">Every calendar year</option>
                  <option value="never">Never</option>
                </Select>
              </Field>
            </div>
            <NextNumber type="proforma" current={data.numbering.proforma.next} />
            <NextNumber type="invoice" current={data.numbering.invoice.next} />
            <p className="mt-3 text-[12px] text-muted">Invoice numbers are given when an invoice is issued, so they stay consecutive. GST rules allow up to 16 characters.</p>
          </Section>
          <Section title="Defaults for new documents">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Proforma valid for (days)"><NumberInput value={s.defaults.proformaValidityDays} onChange={(v) => set('defaults', { proformaValidityDays: v ?? 0 })} /></Field>
              <Field label="Invoice payment due (days)" hint="0 = due on receipt"><NumberInput value={s.defaults.invoiceDueDays} onChange={(v) => set('defaults', { invoiceDueDays: v ?? 0 })} /></Field>
              <Field label="Currency"><Select value={s.defaults.currency} onChange={(e) => set('defaults', { currency: e.target.value })}>{CURRENCIES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
              <Field label="Default unit"><Select value={s.defaults.unit} onChange={(e) => set('defaults', { unit: e.target.value })}>{s.units.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}</Select></Field>
              <Field label="Client links expire after (days)" hint="0 = never"><NumberInput value={s.defaults.shareLinkDays} onChange={(v) => set('defaults', { shareLinkDays: v ?? 0 })} /></Field>
              <div className="flex flex-col justify-end gap-3">
                <Toggle checked={s.defaults.showShowcase} onChange={(v) => set('defaults', { showShowcase: v })} label="“Selected Surfaces” page on proformas" />
                <Toggle checked={s.defaults.showBank} onChange={(v) => set('defaults', { showBank: v })} label="Show bank details" />
              </div>
            </div>
          </Section>
          <Section title="Default terms & notes" description="Pre-filled on new documents; can be changed per document." className="xl:col-span-2">
            <div className="grid gap-4 lg:grid-cols-2">
              <Field label="Payment terms"><Textarea rows={2} value={s.defaults.paymentTerms} onChange={(e) => set('defaults', { paymentTerms: e.target.value })} /></Field>
              <Field label="Delivery terms"><Textarea rows={2} value={s.defaults.deliveryTerms} onChange={(e) => set('defaults', { deliveryTerms: e.target.value })} /></Field>
              <Field label="Proforma notes"><Textarea rows={3} value={s.defaults.proformaNotes} onChange={(e) => set('defaults', { proformaNotes: e.target.value })} /></Field>
              <Field label="Invoice notes"><Textarea rows={3} value={s.defaults.invoiceNotes} onChange={(e) => set('defaults', { invoiceNotes: e.target.value })} /></Field>
              <Field label="Proforma terms & conditions"><Textarea rows={6} value={s.defaults.proformaTerms} onChange={(e) => set('defaults', { proformaTerms: e.target.value })} /></Field>
              <Field label="Invoice terms & conditions"><Textarea rows={6} value={s.defaults.invoiceTerms} onChange={(e) => set('defaults', { invoiceTerms: e.target.value })} /></Field>
            </div>
          </Section>
        </div>
      ) : tab === 'tax' ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <Section title="GST rates" description="Offered on every line and charge. Confirm the rates for your products with your tax advisor.">
            <div className="flex flex-col gap-2">
              {s.tax.rates.map((r, i) => (
                <div key={i} className="grid grid-cols-[1fr_110px_auto_auto] items-center gap-2">
                  <Input sm value={r.label} onChange={(e) => set('tax', { rates: s.tax.rates.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })} aria-label="Label" />
                  <NumberInput sm value={r.rate} onChange={(v) => set('tax', { rates: s.tax.rates.map((x, k) => (k === i ? { ...x, rate: v ?? 0 } : x)) })} aria-label="Rate %" />
                  <label className="flex items-center gap-1.5 text-[12px] text-muted"><input type="radio" checked={s.tax.defaultRate === r.rate} onChange={() => set('tax', { defaultRate: r.rate })} />Default</label>
                  <IconButton label="Remove" onClick={() => set('tax', { rates: s.tax.rates.filter((_, k) => k !== i) })} disabled={s.tax.rates.length < 2}><Trash2 className="size-4" /></IconButton>
                </div>
              ))}
              <Button size="sm" variant="ghost" className="self-start" icon={<Plus className="size-3.5" />} onClick={() => set('tax', { rates: [...s.tax.rates, { label: 'GST', rate: 0 }] })}>Add rate</Button>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="Default HSN code" hint="Printed with each line, e.g. 6810 for engineered quartz — confirm with your tax advisor"><Input value={s.tax.defaultHsn} onChange={(e) => set('tax', { defaultHsn: e.target.value })} /></Field>
              <div className="flex items-end pb-2"><Toggle checked={s.tax.roundOff} onChange={(v) => set('tax', { roundOff: v })} label="Round totals to the nearest rupee" /></div>
            </div>
          </Section>
          <Section title="Units" description="Offered in the quantity field. A custom unit can also be typed on any line.">
            <div className="flex flex-col gap-2">
              {s.units.map((u, i) => (
                <div key={i} className="grid grid-cols-[120px_1fr_auto] items-center gap-2">
                  <Input sm value={u.key} onChange={(e) => set('units', s.units.map((x, k) => (k === i ? { ...x, key: e.target.value.replace(/\s/g, '').toLowerCase() } : x)) as any)} aria-label="Key" />
                  <Input sm value={u.label} onChange={(e) => set('units', s.units.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) as any)} aria-label="Label" />
                  <IconButton label="Remove" onClick={() => set('units', s.units.filter((_, k) => k !== i) as any)} disabled={s.units.length < 2}><Trash2 className="size-4" /></IconButton>
                </div>
              ))}
              <Button size="sm" variant="ghost" className="self-start" icon={<Plus className="size-3.5" />} onClick={() => set('units', [...s.units, { key: 'unit', label: 'Unit' }] as any)}>Add unit</Button>
            </div>
            <p className="mt-3 text-[12px] text-muted">Area units “sqft” and “sqm” enable the automatic slab → area calculation from the slab size.</p>
          </Section>
        </div>
      ) : (
        <Section title="Bank details" description="Optional — printed on documents when “Show bank details” is on.">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {([['accountName', 'Account name'], ['bankName', 'Bank'], ['accountNumber', 'Account number'], ['ifsc', 'IFSC'], ['branch', 'Branch'], ['upi', 'UPI ID'], ['swift', 'SWIFT (export)']] as const).map(([k, label]) => (
              <Field key={k} label={label}><Input value={s.bank[k]} onChange={(e) => set('bank', { [k]: e.target.value })} /></Field>
            ))}
          </div>
        </Section>
      )}
      <div className={`fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white/95 backdrop-blur transition-transform lg:left-[256px] ${dirty ? 'translate-y-0' : 'translate-y-full'}`}>
        <div className="mx-auto flex max-w-[1500px] items-center justify-end gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <span className="mr-auto text-[13px] text-muted">You have unsaved changes</span>
          <Button variant="ghost" onClick={() => setS(data.settings)}>Discard</Button>
          <Button variant="primary" loading={busy} onClick={save} icon={<Save className="size-4 text-accent-light" />}>Save settings</Button>
        </div>
      </div>
    </div>
  );
}

function NextNumber({ type, current }: { type: 'proforma' | 'invoice'; current: number }) {
  const qc = useQueryClient();
  const [v, setV] = useState<number | null>(current);
  useEffect(() => setV(current), [current]);
  return (
    <div className="mt-4 flex items-end gap-2">
      <Field label={`Next ${type === 'proforma' ? 'proforma' : 'invoice'} running number`} hint="Use this to continue from your existing paper series" className="flex-1">
        <NumberInput value={v} onChange={setV} />
      </Field>
      <Button disabled={!v || v === current} onClick={async () => {
        try { await api.post('/api/settings/numbering', { type, next: v }); qc.invalidateQueries({ queryKey: keys.settings }); toast('Numbering updated'); } catch (e) { toast.error(errorMessage(e)); }
      }}>Set</Button>
    </div>
  );
}

function BrandImage({ kind, label, hint, current, fallback }: { kind: 'logo' | 'signature'; label: string; hint: string; current: string | null; fallback?: string }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const send = async (form: FormData) => {
    setBusy(true);
    try { await api.upload(`/api/settings/brand/${kind}`, form); qc.invalidateQueries({ queryKey: keys.settings }); toast(`${label} updated`); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const src = current ? upl(current) : fallback;
  return (
    <Section title={label} description={hint}>
      <div className="flex h-28 items-center justify-center rounded-md border border-dashed border-line-strong bg-neutral-50 p-3">
        {src ? <img src={src} alt={label} className="max-h-full max-w-full object-contain" /> : <span className="text-[12.5px] text-faint">None</span>}
      </div>
      <div className="mt-3 flex gap-2">
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { const d = new FormData(); d.append('file', f); send(d); } e.target.value = ''; }} />
        <Button size="sm" loading={busy} onClick={() => input.current?.click()} icon={<ImageUp className="size-3.5" />}>Upload</Button>
        {current ? <Button size="sm" variant="ghost" onClick={() => { const d = new FormData(); d.append('remove', '1'); send(d); }}>{fallback ? 'Use default' : 'Remove'}</Button> : null}
      </div>
    </Section>
  );
}

function UsersTab() {
  const { data: users, refetch } = useUsers();
  const { data: me } = useMe();
  const [edit, setEdit] = useState<User | 'new' | null>(null);
  return (
    <Section title="Team" description="Administrators manage products, settings and users. Sales users create clients, quotations and invoices." actions={<Button size="sm" variant="primary" onClick={() => setEdit('new')} icon={<UserPlus className="size-3.5 text-accent-light" />}>Add user</Button>} bodyClass="p-0">
      <ul className="divide-y divide-line">
        {users?.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
            <span className="flex size-9 items-center justify-center rounded-md bg-neutral-100 text-[12px] font-medium text-accent-dark">{u.name.slice(0, 2).toUpperCase()}</span>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-medium">{u.name} {u.id === me?.id ? <span className="text-[12px] font-normal text-muted">(you)</span> : null}</div>
              <div className="text-[12px] text-muted">{u.email}{u.lastLoginAt ? ` · last sign-in ${formatDateTime(u.lastLoginAt)}` : ' · never signed in'}</div>
            </div>
            <Badge tone={u.role === 'admin' ? 'accent' : 'neutral'}>{u.role === 'admin' ? 'Administrator' : 'Sales'}</Badge>
            {!u.active ? <Badge tone="muted">Inactive</Badge> : null}
            <Button size="sm" onClick={() => setEdit(u)}>Edit</Button>
          </li>
        ))}
      </ul>
      <UserModal user={edit} onClose={() => setEdit(null)} onSaved={() => refetch()} />
    </Section>
  );
}

function UserModal({ user, onClose, onSaved }: { user: User | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const isNew = user === 'new';
  const [f, setF] = useState({ name: '', email: '', phone: '', role: 'sales' as 'sales' | 'admin', active: true, password: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (user && user !== 'new') setF({ name: user.name, email: user.email, phone: user.phone || '', role: user.role, active: user.active, password: '' });
    else if (user === 'new') setF({ name: '', email: '', phone: '', role: 'sales', active: true, password: '' });
  }, [user]);
  return (
    <Modal open={!!user} onClose={onClose} title={isNew ? 'Add user' : 'Edit user'} size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={async () => {
        setBusy(true);
        try {
          if (isNew) await api.post('/api/users', f); else await api.put(`/api/users/${(user as User).id}`, { ...f, password: f.password || undefined });
          toast(isNew ? 'User added — share the temporary password with them' : 'User updated');
          onSaved(); onClose();
        } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
      }}>{isNew ? 'Add user' : 'Save'}</Button></>}>
      <div className="grid gap-4">
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="E-mail (sign-in)"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as 'sales' | 'admin' })}><option value="sales">Sales</option><option value="admin">Administrator</option></Select></Field>
        <Field label={isNew ? 'Temporary password' : 'Reset password (optional)'} hint="At least 8 characters with letters and numbers. They’ll be asked to change it at first sign-in.">
          <Input type="text" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
        {!isNew ? <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Active" hint="Inactive users cannot sign in" /> : null}
      </div>
    </Modal>
  );
}

function DataTab() {
  const { data: autos } = useQuery({ queryKey: ['backups'], queryFn: () => api.get<{ name: string; size: number }[]>('/api/backup/list') });
  const exportLink = (e: string, label: string) => <a key={e} href={`/api/export/${e}.csv`}><Button size="sm" icon={<Download className="size-3.5" />}>{label}</Button></a>;
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Section title="Backups" description="A copy of the database is also saved automatically every day on the server.">
        <div className="flex flex-wrap gap-2">
          <a href="/api/backup/full"><Button variant="primary" icon={<Database className="size-4 text-accent-light" />}>Full backup (.zip)</Button></a>
          <a href="/api/backup/database"><Button icon={<Download className="size-4" />}>Database only</Button></a>
        </div>
        <p className="mt-3 text-[12.5px] text-muted">The full backup contains the database and every product image and logo — keep it somewhere safe (e.g. Google Drive). To restore, place its contents into the server’s data folder.</p>
        <div className="mt-5">
          <div className="mb-2 text-[12px] font-medium text-ink-2">Automatic daily backups</div>
          {!autos?.length ? <p className="text-[12.5px] text-muted">None yet — the first is created shortly after start-up.</p> : (
            <ul className="divide-y divide-line rounded-md border border-line">
              {autos.map((b) => <li key={b.name} className="flex items-center justify-between px-3 py-2 text-[13px]"><span>{b.name}</span><a className="text-accent-dark hover:text-ink" href={`/api/backup/auto/${b.name}`}>{(b.size / 1024 / 1024).toFixed(1)} MB · download</a></li>)}
            </ul>
          )}
        </div>
      </Section>
      <Section title="Export to Excel (CSV)">
        <div className="flex flex-wrap gap-2">
          {exportLink('documents', 'All documents')}
          {exportLink('items', 'Document lines')}
          {exportLink('payments', 'Payments')}
          {exportLink('clients', 'Clients')}
          {exportLink('products', 'Products')}
        </div>
        <p className="mt-3 text-[12.5px] text-muted">Reports with date filters are on the Reports page.</p>
      </Section>
    </div>
  );
}
