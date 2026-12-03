import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, CloudDownload, ImagePlus, Plus, RefreshCw, Save, Search, Trash2 } from 'lucide-react';
import { api, errorMessage, upl } from '../lib/api';
import { useCollections, useFacets, useInvalidate, useMe, useTitle } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Breadcrumb } from '../components/Layout';
import { AVAILABILITY_LABEL, ROLE_LABEL, slabOf } from '../components/catalogue';
import { Badge, Button, Chip, confirm, cn, EmptyState, Field, IconButton, Input, Modal, NumberInput, PageHeader, PageLoader, Section, Select, Textarea, Toggle } from '../components/ui';
import { formatDateTime, formatMoney } from '@shared/format';
import type { ImageRole, Product } from '@shared/types';

const ROLES: ImageRole[] = ['slab', 'closeup', 'application', 'detail', 'other'];

interface SyncReport { added: string[]; updated: string[]; unchanged: string[]; skipped: string[]; missingOnWebsite: string[]; imagesAdded: number; errors: string[] }

export function ProductsAdminPage() {
  useTitle('Manage Products');
  const { data: me } = useMe();
  const invalidate = useInvalidate();
  const [view, setView] = useState<'active' | 'archived'>('active');
  const [q, setQ] = useState('');
  const { data: products, isLoading, refetch } = useQuery({ queryKey: ['products', 'admin', view], queryFn: () => api.get<Product[]>(view === 'archived' ? '/api/products?archived=1' : '/api/products?all=1') });
  const { data: sync, refetch: refetchSync } = useQuery({ queryKey: ['sync'], queryFn: () => api.get<{ lastSync: { at: string; source: string } | null }>('/api/products/sync') });
  const [syncing, setSyncing] = useState(false);
  const [report, setReport] = useState<SyncReport | null>(null);
  const nav = useNavigate();
  const list = useMemo(() => (products || []).filter((p) => !q || [p.name, p.code, p.collection].some((v) => (v || '').toLowerCase().includes(q.toLowerCase()))), [products, q]);
  if (me && me.role !== 'admin') return <Navigate to="/staff" replace />;

  const runSync = async () => {
    if (!(await confirm({ title: 'Sync from artizia.co.in?', message: 'New products and new photos on the website are added. Products you switched to “manual” are not touched, and prices, HSN, availability and photos you removed are always kept.', confirmLabel: 'Sync now', tone: 'accent' }))) return;
    setSyncing(true);
    try {
      const r = await api.post<{ report: SyncReport }>('/api/products/sync');
      setReport(r.report);
      invalidate('products', 'facets', 'collections');
      refetch(); refetchSync();
    } catch (e) { toast.error(errorMessage(e)); } finally { setSyncing(false); }
  };

  const toggleActive = async (p: Product) => {
    try {
      await api.put(`/api/products/${p.id}`, { ...p, collectionId: p.collectionId, active: !p.active });
      invalidate('products', 'facets');
      refetch();
    } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div>
      <PageHeader eyebrow="Administration" title="Manage Products" subtitle="The catalogue lives in this app’s own database. Import from artizia.co.in, then edit, add or archive products independently."
        actions={<>
          <Button onClick={runSync} loading={syncing} icon={<CloudDownload className="size-4" />}>Sync from website</Button>
          <Link to="/admin/products/new"><Button variant="primary" icon={<Plus className="size-4 text-accent-light" />}>Add product</Button></Link>
        </>} />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" className="pl-10" />
        </div>
        <div className="flex gap-2"><Chip active={view === 'active'} onClick={() => setView('active')}>Catalogue</Chip><Chip active={view === 'archived'} onClick={() => setView('archived')}>Archived</Chip></div>
        <span className="text-[12.5px] text-muted sm:ml-auto">{sync?.lastSync ? `Last synced ${formatDateTime(sync.lastSync.at)}` : 'Not synced from the website yet'}</span>
      </div>
      {isLoading ? <PageLoader /> : !list.length ? <div className="card"><EmptyState title={view === 'archived' ? 'No archived products' : 'No products'} /></div> : (
        <div className="card overflow-hidden">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="border-b border-line bg-neutral-50 text-left text-[11px] uppercase tracking-[0.12em] text-muted">
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">Collection</th>
                <th className="hidden px-4 py-3 font-medium lg:table-cell">Photos</th>
                <th className="hidden px-4 py-3 font-medium lg:table-cell">Availability</th>
                <th className="hidden px-4 py-3 text-right font-medium sm:table-cell">Default price</th>
                <th className="px-4 py-3 font-medium">Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((p) => (
                <tr key={p.id} className="cursor-pointer hover:bg-neutral-50" onClick={() => nav(`/admin/products/${p.id}`)}>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-3">
                      <img src={upl(slabOf(p)?.thumb)} alt="" className="h-10 w-16 shrink-0 rounded-md object-cover bg-neutral-100" />
                      <div>
                        <div className="font-medium">{p.name}</div>
                        <div className="text-[11.5px] text-muted">{p.code ? `No. ${p.code}` : <span className="text-orange-700">No colour code</span>} · {p.source === 'website' ? (p.syncEnabled ? 'synced with website' : 'website · manual edits') : 'added manually'}</div>
                      </div>
                    </div>
                  </td>
                  <td className="hidden px-4 py-2.5 md:table-cell">{p.collection || '—'}</td>
                  <td className="hidden px-4 py-2.5 lg:table-cell">
                    <div className="flex flex-wrap gap-1">{ROLES.filter((r) => p.images.some((i) => i.role === r)).map((r) => <Badge key={r} tone="muted">{ROLE_LABEL[r]}</Badge>)}</div>
                  </td>
                  <td className="hidden px-4 py-2.5 lg:table-cell">{AVAILABILITY_LABEL[p.availability]}</td>
                  <td className="num hidden px-4 py-2.5 text-right sm:table-cell">{p.defaultPrice ? formatMoney(p.defaultPrice) : '—'}</td>
                  <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                    {view === 'active' ? <Toggle checked={p.active} onChange={() => toggleActive(p)} label="" /> : (
                      <Button size="xs" icon={<ArchiveRestore className="size-3.5" />} onClick={async () => { await api.post(`/api/products/${p.id}/archive`, { archived: false }); invalidate('products'); refetch(); toast('Restored'); }}>Restore</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={!!report} onClose={() => setReport(null)} title="Sync complete" size="sm" footer={<Button variant="primary" onClick={() => setReport(null)}>Done</Button>}>
        {report ? (
          <div className="space-y-2 text-[14px]">
            <p><b>{report.added.length}</b> new product{report.added.length === 1 ? '' : 's'}{report.added.length ? `: ${report.added.join(', ')}` : ''}</p>
            <p><b>{report.updated.length}</b> updated{report.updated.length ? `: ${report.updated.join(', ')}` : ''}</p>
            <p><b>{report.imagesAdded}</b> new photo{report.imagesAdded === 1 ? '' : 's'}</p>
            <p className="text-muted">{report.unchanged.length} unchanged · {report.skipped.length} kept as manual</p>
            {report.missingOnWebsite.length ? <p className="rounded-md bg-orange-50 px-3 py-2 text-orange-700">No longer on the website (kept here): {report.missingOnWebsite.join(', ')}</p> : null}
            {report.errors.length ? <div className="rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800">{report.errors.map((e) => <div key={e}>{e}</div>)}</div> : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

const blank = {
  name: '', code: '', collectionId: null as number | null, description: '', vein: '', grain: '', finishes: ['Polished'], thicknesses: ['20 mm', '30 mm'],
  slabSize: '3300 × 1650 mm', colourFamily: '', applications: [] as string[], hsnCode: '', defaultPrice: null as number | null, defaultUnit: '',
  availability: 'available', active: true, visualizerUrl: '', view360Url: '', syncEnabled: false, sortOrder: 0,
};

export function ProductEditPage() {
  const { id: idParam } = useParams();
  const id = idParam ? Number(idParam) : null;
  const nav = useNavigate();
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  const { data: me } = useMe();
  const { data: collections } = useCollections();
  const { data: facets } = useFacets();
  const { data: product, refetch } = useQuery({ queryKey: ['product', id], queryFn: () => api.get<Product>(`/api/products/${id}`), enabled: !!id });
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [newCollection, setNewCollection] = useState(false);
  useTitle(product ? `Edit ${product.name}` : 'Add product');
  useEffect(() => {
    if (product) setF({
      name: product.name, code: product.code || '', collectionId: product.collectionId, description: product.description || '', vein: product.vein || '', grain: product.grain || '',
      finishes: product.finishes, thicknesses: product.thicknesses, slabSize: product.slabSize || '', colourFamily: product.colourFamily || '', applications: product.applications,
      hsnCode: product.hsnCode || '', defaultPrice: product.defaultPrice, defaultUnit: product.defaultUnit || '', availability: product.availability, active: product.active,
      visualizerUrl: product.visualizerUrl || '', view360Url: product.view360Url || '', syncEnabled: product.syncEnabled, sortOrder: product.sortOrder,
    });
  }, [product]);
  if (me && me.role !== 'admin') return <Navigate to="/staff" replace />;
  if (id && !product) return <PageLoader />;
  const set = (p: Partial<typeof blank>) => setF((x) => ({ ...x, ...p }));
  const list = (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean);

  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, availability: f.availability };
      const p = id ? await api.put<Product>(`/api/products/${id}`, body) : await api.post<Product>('/api/products', body);
      invalidate('products', 'facets', 'collections');
      qc.setQueryData(['product', p.id], p);
      toast(id ? 'Product saved' : 'Product added — now upload its photos');
      if (!id) nav(`/admin/products/${p.id}`, { replace: true });
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <div className="pb-10">
      <Breadcrumb items={[{ label: 'Manage Products', to: '/admin/products' }, { label: product?.name || 'New product' }]} />
      <PageHeader title={product?.name || 'Add product'} subtitle={product?.source === 'website' ? 'Imported from artizia.co.in' : undefined}
        actions={<>
          {product ? (
            <Button icon={product.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />} onClick={async () => {
              await api.post(`/api/products/${product.id}/archive`, { archived: !product.archived });
              invalidate('products', 'facets'); refetch(); toast(product.archived ? 'Restored to the catalogue' : 'Archived — hidden from the catalogue, kept on existing documents');
            }}>{product.archived ? 'Restore' : 'Archive'}</Button>
          ) : null}
          <Button variant="primary" loading={busy} onClick={save} icon={<Save className="size-4 text-accent-light" />}>{id ? 'Save' : 'Create product'}</Button>
        </>} />
      <div className="grid gap-5 xl:grid-cols-[1fr_420px]">
        <div className="flex flex-col gap-5">
          <Section title="Product">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Product name" required><Input value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
              <Field label="Colour code / SKU"><Input value={f.code} onChange={(e) => set({ code: e.target.value })} /></Field>
              <Field label="Collection">
                <div className="flex gap-2">
                  <Select value={f.collectionId ?? ''} onChange={(e) => set({ collectionId: Number(e.target.value) || null })}>
                    <option value="">—</option>
                    {collections?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                  <IconButton label="New collection" className="size-[38px] border border-line-strong" onClick={() => setNewCollection(true)}><Plus className="size-4" /></IconButton>
                </div>
              </Field>
              <Field label="Colour family">
                <Input value={f.colourFamily} list="families" onChange={(e) => set({ colourFamily: e.target.value })} />
                <datalist id="families">{facets?.allColourFamilies.map((x) => <option key={x} value={x} />)}</datalist>
              </Field>
              <Field label="Description" className="sm:col-span-2"><Textarea rows={3} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
              <Field label="Vein"><Input value={f.vein} onChange={(e) => set({ vein: e.target.value })} /></Field>
              <Field label="Grain"><Input value={f.grain} onChange={(e) => set({ grain: e.target.value })} /></Field>
            </div>
          </Section>
          <Section title="Specifications & pricing">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Finishes" hint="Comma-separated, e.g. Polished, Honed"><Input value={f.finishes.join(', ')} onChange={(e) => set({ finishes: list(e.target.value) })} /></Field>
              <Field label="Thicknesses" hint="Comma-separated, e.g. 20 mm, 30 mm"><Input value={f.thicknesses.join(', ')} onChange={(e) => set({ thicknesses: list(e.target.value) })} /></Field>
              <Field label="Slab size"><Input value={f.slabSize} onChange={(e) => set({ slabSize: e.target.value })} placeholder="3300 × 1650 mm" /></Field>
              <Field label="Applications" hint="Comma-separated"><Input value={f.applications.join(', ')} onChange={(e) => set({ applications: list(e.target.value) })} /></Field>
              <Field label="Default price (optional)" hint="Pre-fills the rate on new lines"><NumberInput value={f.defaultPrice} onChange={(v) => set({ defaultPrice: v })} /></Field>
              <Field label="Default price per">
                <Select value={f.defaultUnit} onChange={(e) => set({ defaultUnit: e.target.value })}><option value="">Use the global default</option><option value="sqft">Sq Ft</option><option value="sqm">Sq M</option><option value="slab">Slab</option></Select>
              </Field>
              <Field label="HSN code" hint="Leave empty to use the default from Settings"><Input value={f.hsnCode} onChange={(e) => set({ hsnCode: e.target.value })} /></Field>
              <Field label="Availability">
                <Select value={f.availability} onChange={(e) => set({ availability: e.target.value })}>{Object.entries(AVAILABILITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
              </Field>
              <Field label="Room visualiser link"><Input value={f.visualizerUrl} onChange={(e) => set({ visualizerUrl: e.target.value })} placeholder="https://…" /></Field>
              <Field label="360° view link"><Input value={f.view360Url} onChange={(e) => set({ view360Url: e.target.value })} placeholder="https://…" /></Field>
            </div>
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:gap-8">
              <Toggle checked={f.active} onChange={(v) => set({ active: v })} label="Active" hint="Inactive products are hidden from the sales catalogue" />
              {product?.source === 'website' ? <Toggle checked={f.syncEnabled} onChange={(v) => set({ syncEnabled: v })} label="Keep in sync with the website" hint="Turn off to protect your own edits to name, description and specs" /> : null}
            </div>
          </Section>
        </div>
        {product ? <ImagesPanel product={product} onChange={() => { refetch(); invalidate('products'); }} /> : (
          <Section title="Photos"><p className="text-[13.5px] text-muted">Create the product first, then upload the full slab, close-up and application photos.</p></Section>
        )}
      </div>
      <CollectionModal open={newCollection} onClose={() => setNewCollection(false)} onCreated={(cid) => { set({ collectionId: cid }); invalidate('collections'); }} />
    </div>
  );
}

function ImagesPanel({ product, onChange }: { product: Product; onChange: () => void }) {
  const [role, setRole] = useState<ImageRole>('slab');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const upload = async (files: FileList) => {
    const form = new FormData();
    form.append('role', role);
    Array.from(files).forEach((f) => form.append('files[]', f));
    setBusy(true);
    try { await api.upload(`/api/products/${product.id}/images`, form); toast('Photos uploaded'); onChange(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const missingCloseup = !product.images.some((i) => i.role === 'closeup');
  return (
    <Section title="Photos" description="The slab pattern is never altered — photos are only resized for fast loading.">
      {missingCloseup ? <p className="mb-3 rounded-md bg-orange-50 px-3 py-2 text-[12.5px] text-orange-700">No close-up photo yet — upload one so clients can see the texture and veining.</p> : null}
      <div className="grid grid-cols-2 gap-3">
        {product.images.map((im) => (
          <div key={im.id} className="group relative overflow-hidden rounded-md border border-line">
            <img src={upl(im.thumb)} alt="" className="aspect-[4/3] w-full object-cover" />
            <div className="flex items-center gap-1 border-t border-line bg-white p-1.5">
              <Select sm value={im.role} className="h-7 flex-1 text-[12px]" onChange={async (e) => { await api.put(`/api/products/${product.id}/images/${im.id}`, { role: e.target.value }); onChange(); }}>
                {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </Select>
              <IconButton label="Remove photo" className="size-7" onClick={async () => {
                if (!(await confirm({ title: 'Remove this photo?', message: 'It disappears from the catalogue. Documents already created keep showing it.', confirmLabel: 'Remove', tone: 'danger' }))) return;
                await api.del(`/api/products/${product.id}/images/${im.id}`); onChange();
              }}><Trash2 className="size-3.5" /></IconButton>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-end gap-2 border-t border-line pt-4">
        <Field label="Upload as" className="flex-1">
          <Select value={role} onChange={(e) => setRole(e.target.value as ImageRole)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select>
        </Field>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { if (e.target.files?.length) upload(e.target.files); e.target.value = ''; }} />
        <Button variant="primary" loading={busy} onClick={() => input.current?.click()} icon={<ImagePlus className="size-4 text-accent-light" />}>Choose photos</Button>
      </div>
    </Section>
  );
}

function CollectionModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: number) => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  useEffect(() => { if (open) { setName(''); setDescription(''); } }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="New collection" size="sm" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => {
      try { const r = await api.post<{ id: number }>('/api/collections', { name, description }); onCreated(r.id); onClose(); toast('Collection added'); } catch (e) { toast.error(errorMessage(e)); }
    }}>Add</Button></>}>
      <div className="grid gap-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Field label="Description"><Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

