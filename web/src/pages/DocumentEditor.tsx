import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowDown, ArrowUp, Copy, Eye, FileCheck2, Gem, Info, Lock, PackagePlus, PenLine, Plus, Save, StickyNote, Trash2, X,
} from 'lucide-react';
import { api, errorMessage, upl } from '../lib/api';
import { keys, useDocument, useInvalidate, useMe, useProducts, useSettings, useTitle, useUsers } from '../lib/hooks';
import { clearSelection, selection } from '../lib/store';
import { toast } from '../lib/toast';
import { computeEditor, customItem, editorRenderModel, fromFull, itemFromProduct, newDoc, snapshotOf, toPayload, type EditorDoc } from '../lib/doc';
import { CatalogueBrowser, ProductDetail } from '../components/catalogue';
import { ClientCard, ClientFormModal, ClientPicker } from '../components/ClientForm';
import { DocumentPaper } from '../components/doc/DocumentPaper';
import { Breadcrumb } from '../components/Layout';
import { IssueInvoiceModal } from '../components/docActions';
import { Badge, Button, cn, confirm, ErrorState, Field, IconButton, Input, NumberInput, PageLoader, Segmented, Select, StatusBadge, Textarea, Toggle } from '../components/ui';
import { TREATMENT_LABEL } from '@shared/docmodel';
import { addDaysISO, formatDate, formatMoney, formatNumber } from '@shared/format';
import { totalInWords, totalRows } from '@shared/render';
import { INDIAN_STATES, stateByCode } from '@shared/states';
import { round, slabArea, unitLabel } from '@shared/units';
import { CURRENCIES } from '@shared/defaults';
import type { Client, DocItem, DocType, DocumentFull, Product, Settings } from '@shared/types';

type View = 'edit' | 'split' | 'preview';

export function DocumentEditorPage() {
  const { id: idParam } = useParams();
  const id = idParam ? Number(idParam) : null;
  const [params] = useSearchParams();
  const type: DocType = params.get('type') === 'invoice' ? 'invoice' : 'proforma';
  const { data: settingsRes } = useSettings();
  const { data: me } = useMe();
  const { data: products } = useProducts();
  const { data: users } = useUsers();
  const existing = useDocument(id);

  if (!settingsRes || !products || (id && existing.isLoading)) return <PageLoader />;
  if (id && existing.error) return <ErrorState error={existing.error} onRetry={() => existing.refetch()} />;
  if (id && existing.data && !existing.data.editable) return <Locked doc={existing.data} />;
  return (
    <Editor
      key={id ?? `new-${type}`}
      initial={id && existing.data ? fromFull(existing.data) : null}
      type={type}
      settings={settingsRes.settings}
      products={products}
      users={users}
      me={me ?? null}
      clientParam={Number(params.get('client')) || null}
      fromSelection={params.get('from') === 'selection'}
    />
  );
}

function Locked({ doc }: { doc: DocumentFull }) {
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-md bg-neutral-100 text-accent-dark"><Lock className="size-5" /></div>
      <h1 className="display text-[22px]">{doc.number} is locked</h1>
      <p className="mt-2 text-[14px] text-muted">
        {doc.type === 'proforma' ? 'This Proforma Invoice has been converted into a Final Invoice, so it is kept exactly as it was sent. Duplicate it to prepare a revised quotation.' : 'Issued invoices are locked to keep your records accurate. An administrator can make corrections.'}
      </p>
      <Link to={`/documents/${doc.id}`} className="mt-6 inline-block"><Button variant="primary">Open {doc.number}</Button></Link>
    </div>
  );
}

function Editor({ initial, type, settings: s, products, users, me, clientParam, fromSelection }: {
  initial: EditorDoc | null; type: DocType; settings: Settings; products: Product[]; users: ReturnType<typeof useUsers>['data']; me: any;
  clientParam: number | null; fromSelection: boolean;
}) {
  const nav = useNavigate();
  const invalidate = useInvalidate();
  const [doc, setDoc] = useState<EditorDoc>(() => {
    if (initial) return initial;
    const d = newDoc(type, s, me);
    if (fromSelection) {
      d.items = selection.get().map((x) => products.find((p) => p.id === x.productId)).filter(Boolean).map((p) => itemFromProduct(p!, s));
    }
    return d;
  });
  const [saved, setSaved] = useState(() => JSON.stringify(initial ?? null));
  const [view, setView] = useState<View>('edit');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [issueOpen, setIssueOpen] = useState(false);
  const dirty = JSON.stringify(doc) !== saved;
  useTitle(doc.number ? `Edit ${doc.number}` : doc.type === 'invoice' ? 'Final Invoice' : 'New Proforma Invoice');

  // preselected client from ?client=
  useEffect(() => {
    if (!clientParam || doc.clientId) return;
    api.get<{ client: Client }>(`/api/clients/${clientParam}`).then((r) => setDoc((d) => ({ ...d, clientId: r.client.id, client: snapshotOf(r.client) }))).catch(() => {});
  }, [clientParam]); // eslint-disable-line react-hooks/exhaustive-deps

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !saving && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state === 'blocked') {
      confirm({ title: 'Leave without saving?', message: 'Your changes to this document have not been saved.', confirmLabel: 'Leave', tone: 'danger' })
        .then((ok) => (ok ? blocker.proceed() : blocker.reset()));
    }
  }, [blocker]);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const patch = useCallback((p: Partial<EditorDoc>) => setDoc((d) => ({ ...d, ...p })), []);
  const { treatment, totals } = useMemo(() => computeEditor(doc, s), [doc, s]);
  const model = useMemo(() => editorRenderModel(doc, s, products, users), [doc, s, products, users]);

  const validate = (): string[] => {
    const e: string[] = [];
    if (!doc.clientId) e.push('Select or create a client');
    if (!doc.items.length) e.push('Add at least one product');
    doc.items.forEach((it, i) => { if (!it.name.trim()) e.push(`Line ${i + 1}: enter a product name`); });
    if (doc.type === 'proforma' && doc.validUntil && doc.validUntil < doc.issueDate) e.push('“Valid until” is before the issue date');
    return e;
  };

  const save = async (then?: 'view' | 'issue') => {
    const e = validate();
    setErrors(e);
    if (e.length) { toast.error(e[0]); setView('edit'); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    setSaving(true);
    try {
      const body = toPayload(doc);
      const res = doc.id ? await api.put<DocumentFull>(`/api/documents/${doc.id}`, body) : await api.post<DocumentFull>('/api/documents', body);
      const next = fromFull(res);
      setDoc(next);
      setSaved(JSON.stringify(next));
      invalidate('documents', 'document', 'dashboard', 'clients', 'client');
      if (fromSelection && !doc.id) clearSelection();
      toast(doc.id ? 'Saved' : `${res.type === 'proforma' ? 'Proforma Invoice' : 'Invoice'} ${res.number ?? 'draft'} saved`);
      if (then === 'view') setTimeout(() => nav(`/documents/${res.id}`), 0);
      else if (then === 'issue') setIssueOpen(true);
      else if (!doc.id) setTimeout(() => nav(`/documents/${res.id}/edit`, { replace: true }), 0);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveRef.current(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const label = doc.type === 'proforma' ? 'Proforma Invoice' : 'Final Invoice';
  const listPath = doc.type === 'proforma' ? '/proformas' : '/invoices';

  const editor = (
    <div className="flex min-w-0 flex-col gap-5">
      {errors.length ? (
        <div className="flex gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>{errors.map((e) => <div key={e}>{e}</div>)}</div>
        </div>
      ) : null}
      {doc.type === 'invoice' && doc.sourceDocument && doc.status === 'draft' ? (
        <div className="flex gap-3 rounded-md border border-accent-light bg-accent-50 px-4 py-3 text-[13.5px] text-ink-2">
          <FileCheck2 className="mt-0.5 size-4 shrink-0 text-accent-dark" />
          <div>
            Converted from Proforma Invoice <Link className="font-medium text-accent-dark underline-offset-2 hover:underline" to={`/documents/${doc.sourceDocument.id}`}>{doc.sourceDocument.number}</Link> — client, products, images, prices, discounts, taxes, notes and terms were copied.
            Check the final quantities, pricing, shipping and payment details, then <b>issue</b> the invoice to give it its number.
          </div>
        </div>
      ) : null}
      <ClientSection doc={doc} patch={patch} />
      <ItemsSection doc={doc} setDoc={setDoc} settings={s} products={products} totals={totals} noTax={treatment === 'none'} />
      <AdjustmentsSection doc={doc} patch={patch} settings={s} />
      <DetailsSection doc={doc} patch={patch} settings={s} users={users} isAdmin={me?.role === 'admin'} />
    </div>
  );

  return (
    <div className="pb-24 lg:pb-0">
      <Breadcrumb items={[{ label: doc.type === 'proforma' ? 'Proforma Invoices' : 'Final Invoices', to: listPath }, { label: doc.number || (doc.id ? 'Draft' : `New ${label}`) }]} />
      <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="display text-[26px] sm:text-[28px]">{doc.number ? doc.number : doc.id ? `Draft ${label}` : `New ${label}`}</h1>
            {doc.id ? <StatusBadge status={doc.status} /> : null}
            {dirty ? <Badge tone="warning">Unsaved changes</Badge> : doc.id ? <Badge tone="muted">All changes saved</Badge> : null}
          </div>
          <p className="mt-1 text-[13.5px] text-muted">
            {doc.type === 'invoice' && !doc.number ? 'The invoice number is assigned when you issue it, so numbers stay consecutive.' : doc.id ? `Issued ${formatDate(doc.issueDate)}` : 'The PI number is assigned when you save.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={view} onChange={setView} options={[
            { value: 'edit', label: <span className="flex items-center gap-1.5"><PenLine className="size-3.5" />Edit</span> },
            { value: 'split', label: <span className="hidden items-center gap-1.5 2xl:flex">Side by side</span> },
            { value: 'preview', label: <span className="flex items-center gap-1.5"><Eye className="size-3.5" />Preview</span> },
          ].filter((o) => o.value !== 'split' || window.innerWidth >= 1536) as any} />
          <Button onClick={() => save()} loading={saving} icon={<Save className="size-4" />}>Save draft</Button>
          {doc.type === 'invoice' && doc.status === 'draft' ? (
            <Button variant="accent" onClick={() => save('issue')} disabled={saving} icon={<FileCheck2 className="size-4" />}>Save & issue</Button>
          ) : (
            <Button variant="primary" onClick={() => save('view')} disabled={saving} icon={<Eye className="size-4 text-accent-light" />}>Save & open</Button>
          )}
        </div>
      </div>

      {view === 'preview' ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 rounded-md border border-line bg-white p-3 sm:p-6"><DocumentPaper m={model} /></div>
          <SummaryPanel doc={doc} totals={totals} treatment={treatment} model={model} settings={s} onSave={() => save()} saving={saving} onEdit={() => setView('edit')} />
        </div>
      ) : view === 'split' ? (
        <div className="grid grid-cols-2 gap-6">
          {editor}
          <div className="sticky top-20 max-h-[calc(100vh-6rem)] self-start overflow-y-auto rounded-md border border-line bg-white p-4 scroll-thin"><DocumentPaper m={model} /></div>
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          {editor}
          <SummaryPanel doc={doc} totals={totals} treatment={treatment} model={model} settings={s} onSave={() => save()} saving={saving} onPreview={() => setView('preview')} />
        </div>
      )}

      {/* mobile sticky total */}
      <div className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white/95 px-4 py-3 backdrop-blur xl:hidden">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-[0.14em] text-muted">Grand total</div>
            <div className="num truncate text-[18px] font-semibold">{formatMoney(totals.grandTotal, doc.currency)}</div>
          </div>
          <Button size="sm" onClick={() => setView(view === 'preview' ? 'edit' : 'preview')}>{view === 'preview' ? 'Edit' : 'Preview'}</Button>
          <Button size="sm" variant="primary" loading={saving} onClick={() => save()}>Save</Button>
        </div>
      </div>

      {doc.id && issueOpen ? (
        <IssueInvoiceModal open docId={doc.id} defaultDate={doc.issueDate} onClose={() => setIssueOpen(false)}
          onIssued={(d) => { setSaved(JSON.stringify(fromFull(d))); nav(`/documents/${d.id}`); }} />
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- client */

function ClientSection({ doc, patch }: { doc: EditorDoc; patch: (p: Partial<EditorDoc>) => void }) {
  const [changing, setChanging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [full, setFull] = useState<Client | null>(null);
  useEffect(() => {
    if (!doc.clientId) { setFull(null); return; }
    api.get<{ client: Client }>(`/api/clients/${doc.clientId}`).then((r) => setFull(r.client)).catch(() => setFull(null));
  }, [doc.clientId]);
  const pick = (c: Client) => { patch({ clientId: c.id, client: snapshotOf(c), placeOfSupply: null, placeOfSupplyCode: null }); setFull(c); setChanging(false); };
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between">
        <div><div className="eyebrow">Step 1</div><h2 className="mt-1 text-[16px] font-medium">Client</h2></div>
      </div>
      {!doc.clientId || changing ? (
        <div className="space-y-2">
          <ClientPicker onPick={pick} autoFocus={changing} />
          {changing ? <button className="text-[12.5px] text-muted hover:text-ink" onClick={() => setChanging(false)}>Keep {doc.client.name}</button> : null}
        </div>
      ) : (
        <ClientCard client={{ ...(full || {}), ...doc.client, country: doc.client.country ?? undefined, clientType: full?.clientType ?? null }} onEdit={() => setEditing(true)} onChange={() => setChanging(true)} />
      )}
      <ClientFormModal open={editing} onClose={() => setEditing(false)} client={full} onSaved={(c) => { setFull(c); patch({ client: snapshotOf(c) }); }} />
    </section>
  );
}

/* ---------------------------------------------------------------- items */

function ProductPicker({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (ps: Product[]) => void }) {
  const { data: products } = useProducts();
  const [sel, setSel] = useState<number[]>([]);
  const [detail, setDetail] = useState<Product | null>(null);
  useEffect(() => { if (open) setSel([]); }, [open]);
  const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white" role="dialog" aria-modal="true" aria-label="Add products">
      <div className="flex items-center justify-between gap-4 border-b border-line bg-white px-4 py-3 sm:px-8">
        <div>
          <div className="eyebrow">Add to quotation</div>
          <div className="display text-[20px]">Choose surfaces</div>
        </div>
        <IconButton label="Close" onClick={onClose}><X className="size-5" /></IconButton>
      </div>
      <div className="scroll-thin flex-1 overflow-y-auto px-4 py-5 sm:px-8">
        <CatalogueBrowser compact selectedIds={new Set(sel)} onToggle={(p) => toggle(p.id)} onOpen={setDetail} />
      </div>
      <div className="flex items-center gap-3 border-t border-line bg-white px-4 py-3 sm:px-8">
        <div className="flex-1 text-[13.5px] text-muted">{sel.length ? `${sel.length} selected — each is added as its own line; you can add the same surface again with different specs.` : 'Tap + on the surfaces you want to add.'}</div>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!sel.length} onClick={() => { onAdd(sel.map((id) => products!.find((p) => p.id === id)!).filter(Boolean)); onClose(); }} icon={<Plus className="size-4 text-accent-light" />}>
          Add {sel.length || ''} to quotation
        </Button>
      </div>
      <ProductDetail p={detail} open={!!detail} onClose={() => setDetail(null)} selected={detail ? sel.includes(detail.id) : false} onToggle={detail ? () => toggle(detail.id) : undefined} actionLabel="Select for this quotation" />
    </div>
  );
}

function ItemsSection({ doc, setDoc, settings: s, products, totals, noTax }: { doc: EditorDoc; setDoc: React.Dispatch<React.SetStateAction<EditorDoc>>; settings: Settings; products: Product[]; totals: ReturnType<typeof computeEditor>['totals']; noTax: boolean }) {
  const [picker, setPicker] = useState(false);
  const update = (i: number, p: Partial<DocItem>) => setDoc((d) => ({ ...d, items: d.items.map((it, k) => (k === i ? { ...it, ...p } : it)) }));
  const move = (i: number, dir: -1 | 1) => setDoc((d) => {
    const items = [...d.items];
    const j = i + dir;
    if (j < 0 || j >= items.length) return d;
    [items[i], items[j]] = [items[j], items[i]];
    return { ...d, items };
  });
  const remove = (i: number) => setDoc((d) => ({ ...d, items: d.items.filter((_, k) => k !== i) }));
  const duplicate = (i: number) => setDoc((d) => ({ ...d, items: [...d.items.slice(0, i + 1), { ...d.items[i], id: undefined }, ...d.items.slice(i + 1)] }));

  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div><div className="eyebrow">Step 2</div><h2 className="mt-1 text-[16px] font-medium">Products <span className="text-muted">({doc.items.length})</span></h2></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => setPicker(true)} icon={<Gem className="size-4 text-accent-light" />}>Add from catalogue</Button>
          <Button onClick={() => setDoc((d) => ({ ...d, items: [...d.items, customItem(s)] }))} icon={<PackagePlus className="size-4" />}>Custom item</Button>
        </div>
      </div>
      {!doc.items.length ? (
        <button onClick={() => setPicker(true)} className="flex w-full flex-col items-center gap-2 rounded-md border border-dashed border-line-strong px-6 py-12 text-center hover:border-accent hover:bg-accent-50/40">
          <Gem className="size-6 text-accent" strokeWidth={1.5} />
          <span className="display text-[17px]">Add Artizia surfaces</span>
          <span className="text-[13px] text-muted">Pick from the catalogue — images, codes and specifications are filled in for you.</span>
        </button>
      ) : (
        <div className="flex flex-col gap-3">
          {doc.items.map((it, i) => (
            <ItemRow key={i} i={i} it={it} count={doc.items.length} settings={s} currency={doc.currency} product={products.find((p) => p.id === it.productId)}
              line={totals.lines[i]} noTax={noTax}
              onChange={(p) => update(i, p)} onMove={(d) => move(i, d)} onRemove={() => remove(i)} onDuplicate={() => duplicate(i)} />
          ))}
        </div>
      )}
      <ProductPicker open={picker} onClose={() => setPicker(false)} onAdd={(ps) => {
        setDoc((d) => ({ ...d, items: [...d.items, ...ps.map((p) => itemFromProduct(p, s))] }));
        toast(`${ps.length} surface${ps.length === 1 ? '' : 's'} added`);
      }} />
    </section>
  );
}

function ItemRow({ i, it, count, settings: s, currency, product, line, noTax, onChange, onMove, onRemove, onDuplicate }: {
  i: number; it: DocItem; count: number; settings: Settings; currency: string; product?: Product; line?: ReturnType<typeof computeEditor>['totals']['lines'][number]; noTax: boolean;
  onChange: (p: Partial<DocItem>) => void; onMove: (d: -1 | 1) => void; onRemove: () => void; onDuplicate: () => void;
}) {
  const [noteOpen, setNoteOpen] = useState(!!it.note);
  const area = slabArea(it.size, it.unit);
  const unitKnown = s.units.some((u) => u.key === it.unit);
  const [customUnit, setCustomUnit] = useState(!unitKnown);
  const rates = s.tax.rates.some((r) => r.rate === it.taxRate) ? s.tax.rates : [...s.tax.rates, { label: `GST ${it.taxRate}%`, rate: it.taxRate }];
  const listId = `l${i}`;
  return (
    <div className="group rounded-md border border-line bg-neutral-50/50 p-3.5 transition-colors focus-within:border-line-strong focus-within:bg-white sm:p-4">
      <div className="flex items-start gap-3.5">
        <div className="relative shrink-0">
          {it.imageThumb || it.imageSwatch ? (
            <img src={upl(it.imageSwatch || it.imageThumb)} alt="" className="size-16 rounded-md object-cover ring-1 ring-black/5" />
          ) : (
            <div className="flex size-16 items-center justify-center rounded-md bg-neutral-100 text-faint"><PackagePlus className="size-5" /></div>
          )}
          <span className="num absolute -left-1.5 -top-1.5 flex size-5 items-center justify-center rounded-md bg-ink text-[10.5px] text-white">{i + 1}</span>
        </div>
        <div className="min-w-0 flex-1">
          {it.isCustom || !it.productId ? (
            <div className="grid gap-2 sm:grid-cols-[1fr_140px]">
              <Input sm value={it.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="Item name (e.g. Edge profiling, cut-outs, installation)" aria-label="Item name" />
              <Input sm value={it.code || ''} onChange={(e) => onChange({ code: e.target.value || null })} placeholder="Code (optional)" aria-label="Code" />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="display text-[16px] leading-tight">{it.name}</span>
                {it.code ? <span className="text-[12.5px] tracking-wide text-muted">No. {it.code}</span> : null}
              </div>
              <div className="text-[12px] text-muted">{[it.collection ? `${it.collection} Collection` : null, product?.colourFamily].filter(Boolean).join(' · ')}</div>
            </>
          )}
          {it.isCustom ? <Badge tone="accent" className="mt-1.5">Custom item</Badge> : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <IconButton label="Add note" onClick={() => setNoteOpen((v) => !v)} className={it.note ? 'text-accent-dark' : ''}><StickyNote className="size-4" /></IconButton>
          <IconButton label="Duplicate line (same product, different specs)" onClick={onDuplicate}><Copy className="size-4" /></IconButton>
          <IconButton label="Move up" onClick={() => onMove(-1)} disabled={i === 0} className="hidden sm:inline-flex"><ArrowUp className="size-4" /></IconButton>
          <IconButton label="Move down" onClick={() => onMove(1)} disabled={i === count - 1} className="hidden sm:inline-flex"><ArrowDown className="size-4" /></IconButton>
          <IconButton label="Remove line" onClick={onRemove} className="hover:text-red-700"><Trash2 className="size-4" /></IconButton>
        </div>
      </div>

      <div className="mt-3.5 grid grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-6 lg:grid-cols-12 2xl:grid-cols-[1.35fr_0.8fr_0.9fr_1.55fr_0.7fr_1fr_1fr_0.8fr_1.15fr]">
        <Field label="Size" className="col-span-2 sm:col-span-3 lg:col-span-4 2xl:col-span-1">
          <Input sm value={it.size || ''} list={`${listId}-size`} onChange={(e) => onChange({ size: e.target.value || null })} placeholder="e.g. 3300 × 1650 mm" />
          <datalist id={`${listId}-size`}>{product?.slabSize ? <option value={product.slabSize} /> : null}</datalist>
        </Field>
        <Field label="Thickness" className="sm:col-span-1 lg:col-span-2 2xl:col-span-1">
          <Input sm value={it.thickness || ''} list={`${listId}-thk`} onChange={(e) => onChange({ thickness: e.target.value || null })} />
          <datalist id={`${listId}-thk`}>{(product?.thicknesses || ['20 mm', '30 mm']).map((t) => <option key={t} value={t} />)}</datalist>
        </Field>
        <Field label="Finish" className="sm:col-span-2 lg:col-span-2 2xl:col-span-1">
          <Input sm value={it.finish || ''} list={`${listId}-fin`} onChange={(e) => onChange({ finish: e.target.value || null })} />
          <datalist id={`${listId}-fin`}>{(product?.finishes || ['Polished', 'Honed']).map((t) => <option key={t} value={t} />)}</datalist>
        </Field>
        <Field className="col-span-2 sm:col-span-3 lg:col-span-4 2xl:col-span-1" label="Quantity" hint={area && it.unit !== 'slab' ? `${formatNumber(area, 2)} ${unitLabel(it.unit, s.units)} per slab` : undefined}>
          <div className="flex gap-1.5">
            <NumberInput sm value={it.quantity} onChange={(v) => onChange({ quantity: v ?? 0, slabs: area ? round((v ?? 0) / area, 2) : it.slabs })} aria-label="Quantity" className="min-w-[64px] flex-1" />
            {customUnit ? (
              <Input sm value={it.unit} onChange={(e) => onChange({ unit: e.target.value || 'nos' })} className="w-20" aria-label="Unit" onBlur={() => !it.unit && setCustomUnit(false)} />
            ) : (
              <Select sm value={it.unit} aria-label="Unit" className="w-[84px] shrink-0" onChange={(e) => {
                if (e.target.value === '__custom') { setCustomUnit(true); onChange({ unit: '' }); return; }
                const unit = e.target.value;
                const a = slabArea(it.size, unit);
                if (unit === 'slab') onChange({ unit, quantity: it.slabs || (area ? round(it.quantity / area, 2) : it.quantity), slabs: null });
                else if (a) { const slabs = it.unit === 'slab' ? it.quantity : it.slabs || 1; onChange({ unit, slabs, quantity: round(slabs * a, 2) }); }
                else onChange({ unit });
              }}>
                {s.units.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
                <option value="__custom">Custom…</option>
              </Select>
            )}
          </div>
        </Field>
        {area && it.unit !== 'slab' ? (
          <Field label="Slabs" className="sm:col-span-1 lg:col-span-2 2xl:col-span-1">
            <NumberInput sm value={it.slabs} onChange={(v) => onChange({ slabs: v, quantity: v ? round(v * area, 2) : it.quantity })} aria-label="Number of slabs" />
          </Field>
        ) : <div className="hidden lg:col-span-2 lg:block 2xl:col-span-1" />}
        <Field className="sm:col-span-2 lg:col-span-3 2xl:col-span-1" label={`Rate / ${unitLabel(it.unit, s.units) || 'unit'}`}>
          <NumberInput sm value={it.rate} onChange={(v) => onChange({ rate: v ?? 0 })} placeholder="0.00" aria-label="Rate" />
        </Field>
        <Field label="Discount" className="sm:col-span-2 lg:col-span-2 2xl:col-span-1">
          <div className="flex">
            <NumberInput sm value={it.discountValue} onChange={(v) => onChange({ discountValue: v ?? 0 })} className="min-w-0 rounded-r-none" aria-label="Discount" />
            <button type="button" onClick={() => onChange({ discountType: it.discountType === 'percent' ? 'amount' : 'percent' })}
              className="h-8 shrink-0 rounded-r-md border border-l-0 border-line-strong bg-neutral-100 px-2.5 text-[12.5px] font-medium text-ink-2 hover:bg-neutral-200" title="Switch between % and amount">
              {it.discountType === 'percent' ? '%' : currency === 'INR' ? '₹' : currency}
            </button>
          </div>
        </Field>
        <Field label="GST" className="sm:col-span-1 lg:col-span-2 2xl:col-span-1">
          <Select sm value={String(it.taxRate)} onChange={(e) => onChange({ taxRate: Number(e.target.value) })} disabled={noTax} aria-label="GST rate">
            {rates.map((r) => <option key={r.rate + r.label} value={r.rate}>{r.rate}%</option>)}
          </Select>
        </Field>
        <div className="col-span-2 flex flex-col items-end justify-end sm:col-span-1 lg:col-span-3 2xl:col-span-1">
          <div className="text-[11px] uppercase tracking-[0.12em] text-faint">Amount</div>
          <div className="num text-[17px] font-semibold text-ink">{formatMoney(line?.net ?? 0, currency)}</div>
          {line && line.discount > 0 ? <div className="num text-[11.5px] text-muted">after {formatMoney(line.discount, currency)} off</div> : null}
          {!noTax && line ? <div className="num text-[11.5px] text-muted">{formatMoney(line.total, currency)} incl. GST</div> : null}
        </div>
      </div>
      {noteOpen ? (
        <div className="mt-3">
          <Textarea rows={2} value={it.note || ''} onChange={(e) => onChange({ note: e.target.value || null })} placeholder="Note printed under this product (e.g. book-matched pair, cut-to-size, edge profile)…" aria-label="Line note" />
        </div>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- adjustments */

function AdjustmentsSection({ doc, patch, settings: s }: { doc: EditorDoc; patch: (p: Partial<EditorDoc>) => void; settings: Settings }) {
  const setCharge = (i: number, p: Partial<EditorDoc['charges'][number]>) => patch({ charges: doc.charges.map((c, k) => (k === i ? { ...c, ...p } : c)) });
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-4"><div className="eyebrow">Step 3</div><h2 className="mt-1 text-[16px] font-medium">Discounts, charges & advance</h2></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Additional discount" hint="Applied to the subtotal, before GST">
          <div className="flex">
            <NumberInput value={doc.additionalDiscountValue} onChange={(v) => patch({ additionalDiscountValue: v ?? 0 })} className="rounded-r-none" />
            <button type="button" onClick={() => patch({ additionalDiscountType: doc.additionalDiscountType === 'percent' ? 'amount' : 'percent' })}
              className="h-[38px] shrink-0 rounded-r-md border border-l-0 border-line-strong bg-neutral-100 px-3 text-[13px] font-medium hover:bg-neutral-200">
              {doc.additionalDiscountType === 'percent' ? '%' : doc.currency === 'INR' ? '₹' : doc.currency}
            </button>
          </div>
        </Field>
        <Field label="Advance received" hint="Shown on the document; balance is calculated">
          <NumberInput value={doc.advanceAmount} onChange={(v) => patch({ advanceAmount: v ?? 0 })} />
        </Field>
        <div className="flex items-end pb-2"><Toggle checked={doc.roundOff} onChange={(v) => patch({ roundOff: v })} label="Round total to nearest rupee" /></div>
      </div>
      <div className="mt-5">
        <div className="mb-2 text-[12px] font-medium text-ink-2">Shipping, transport & other charges</div>
        <div className="flex flex-col gap-2">
          {doc.charges.map((c, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_150px_150px_auto]">
              <Input sm value={c.label} onChange={(e) => setCharge(i, { label: e.target.value })} placeholder="e.g. Freight & handling" aria-label="Charge description" className="col-span-2 sm:col-span-1" />
              <NumberInput sm value={c.amount} onChange={(v) => setCharge(i, { amount: v ?? 0 })} placeholder="Amount" aria-label="Charge amount" />
              <Select sm value={c.taxRate === null ? 'none' : String(c.taxRate)} onChange={(e) => setCharge(i, { taxRate: e.target.value === 'none' ? null : Number(e.target.value) })} aria-label="GST on charge">
                <option value="none">No GST</option>
                {s.tax.rates.map((r) => <option key={r.label} value={r.rate}>GST {r.rate}%</option>)}
              </Select>
              <IconButton label="Remove charge" onClick={() => patch({ charges: doc.charges.filter((_, k) => k !== i) })}><Trash2 className="size-4" /></IconButton>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => patch({ charges: [...doc.charges, { label: 'Transport / freight', amount: 0, taxRate: s.tax.defaultRate }] })}>Transport charge</Button>
            <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => patch({ charges: [...doc.charges, { label: '', amount: 0, taxRate: s.tax.defaultRate }] })}>Other charge</Button>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- details & terms */

function DetailsSection({ doc, patch, settings: s, users, isAdmin }: { doc: EditorDoc; patch: (p: Partial<EditorDoc>) => void; settings: Settings; users: ReturnType<typeof useUsers>['data']; isAdmin: boolean }) {
  const posValue = doc.placeOfSupplyCode ?? '';
  const clientState = doc.client.stateCode ? stateByCode(doc.client.stateCode)?.name || doc.client.state : doc.client.state;
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-4"><div className="eyebrow">Step 4</div><h2 className="mt-1 text-[16px] font-medium">Dates, tax & terms</h2></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label={doc.type === 'invoice' && doc.status === 'draft' ? 'Invoice date (confirmed when issued)' : 'Date of issue'}>
          <Input type="date" value={doc.issueDate} onChange={(e) => e.target.value && patch({ issueDate: e.target.value })} />
        </Field>
        {doc.type === 'proforma' ? (
          <Field label="Valid until" hint={
            <span className="flex gap-2">{[7, 15, 30].map((n) => <button key={n} type="button" className="text-accent-dark hover:text-ink" onClick={() => patch({ validUntil: addDaysISO(doc.issueDate, n) })}>+{n} days</button>)}</span>
          }>
            <Input type="date" value={doc.validUntil || ''} onChange={(e) => patch({ validUntil: e.target.value || null })} />
          </Field>
        ) : (
          <Field label="Payment due date" hint={
            <span className="flex gap-2">{[0, 15, 30].map((n) => <button key={n} type="button" className="text-accent-dark hover:text-ink" onClick={() => patch({ dueDate: addDaysISO(doc.issueDate, n) })}>{n ? `+${n} days` : 'On receipt'}</button>)}</span>
          }>
            <Input type="date" value={doc.dueDate || ''} onChange={(e) => patch({ dueDate: e.target.value || null })} />
          </Field>
        )}
        <Field label="Reference / project name">
          <Input value={doc.reference || ''} onChange={(e) => patch({ reference: e.target.value || null })} placeholder="e.g. Mehta Residence, C-Scheme" />
        </Field>
        <Field label="Place of supply" hint="Decides CGST + SGST vs IGST">
          <Select value={posValue} onChange={(e) => {
            const v = e.target.value;
            if (!v) patch({ placeOfSupply: null, placeOfSupplyCode: null });
            else if (v === '96') patch({ placeOfSupply: 'Outside India', placeOfSupplyCode: '96' });
            else patch({ placeOfSupply: stateByCode(v)?.name || null, placeOfSupplyCode: v });
          }}>
            <option value="">Client’s state{clientState ? ` (${clientState})` : ''}</option>
            {INDIAN_STATES.map((st) => <option key={st.code} value={st.code}>{st.name} ({st.code})</option>)}
            <option value="96">Outside India (export)</option>
          </Select>
        </Field>
        <Field label="GST treatment">
          <Select value={doc.taxMode} onChange={(e) => patch({ taxMode: e.target.value as EditorDoc['taxMode'] })}>
            <option value="auto">Automatic (from place of supply)</option>
            <option value="intra">Intra-state — CGST + SGST</option>
            <option value="inter">Inter-state — IGST</option>
            <option value="none">No GST (export under LUT / exempt)</option>
          </Select>
        </Field>
        <Field label="Currency">
          <Select value={doc.currency} onChange={(e) => patch({ currency: e.target.value })}>
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
        {isAdmin && users?.length ? (
          <Field label="Salesperson">
            <Select value={doc.salespersonId ?? ''} onChange={(e) => patch({ salespersonId: Number(e.target.value) || null })}>
              {users.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </Select>
          </Field>
        ) : null}
      </div>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Field label="Payment terms"><Textarea rows={2} value={doc.paymentTerms || ''} onChange={(e) => patch({ paymentTerms: e.target.value || null })} placeholder="e.g. 50% advance with order, balance before dispatch" /></Field>
        <Field label="Delivery terms"><Textarea rows={2} value={doc.deliveryTerms || ''} onChange={(e) => patch({ deliveryTerms: e.target.value || null })} placeholder="e.g. Ex-factory Jaipur, dispatch within 7 days of payment" /></Field>
        <Field label="Notes (printed)"><Textarea rows={3} value={doc.notes || ''} onChange={(e) => patch({ notes: e.target.value || null })} /></Field>
        <Field label="Terms & conditions (printed)" hint={!doc.terms && !(doc.type === 'proforma' ? s.defaults.proformaTerms : s.defaults.invoiceTerms) ? 'Tip: an administrator can set default terms in Settings.' : undefined}>
          <Textarea rows={3} value={doc.terms || ''} onChange={(e) => patch({ terms: e.target.value || null })} />
        </Field>
      </div>
      <div className="mt-4 rounded-md border border-orange-200 bg-orange-50/60 p-4">
        <Field label={<span className="flex items-center gap-1.5"><Lock className="size-3.5" />Internal notes — never printed or shared with the client</span>}>
          <Textarea rows={2} value={doc.internalNotes || ''} onChange={(e) => patch({ internalNotes: e.target.value || null })} className="bg-white" placeholder="Negotiation notes, cost remarks, follow-ups…" />
        </Field>
      </div>
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:gap-8">
        {doc.type === 'proforma' ? <Toggle checked={doc.showShowcase} onChange={(v) => patch({ showShowcase: v })} label="Add “Selected Surfaces” page" hint="Large slab photo + close-up of each product" /> : null}
        <Toggle checked={doc.showBank} onChange={(v) => patch({ showBank: v })} label="Show bank details" hint={!s.bank.accountNumber ? 'Add bank details in Settings first' : undefined} />
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- summary */

function SummaryPanel({ doc, totals, treatment, model, settings: s, onSave, saving, onPreview, onEdit }: {
  doc: EditorDoc; totals: ReturnType<typeof computeEditor>['totals']; treatment: 'intra' | 'inter' | 'none'; model: ReturnType<typeof editorRenderModel>;
  settings: Settings; onSave: () => void; saving: boolean; onPreview?: () => void; onEdit?: () => void;
}) {
  const rows = totalRows(model);
  const companyState = stateByCode(s.company.stateCode)?.name || s.company.state;
  const pos = doc.placeOfSupply ?? doc.client.state;
  return (
    <aside className="hidden self-start xl:sticky xl:top-20 xl:block">
      <div className="card overflow-hidden">
        <div className="border-b border-line bg-neutral-50 px-5 py-4">
          <div className="eyebrow">Summary</div>
          <div className="mt-1 text-[12.5px] text-muted">{doc.items.length} line{doc.items.length === 1 ? '' : 's'} · {doc.client.name || 'No client yet'}</div>
        </div>
        <div className="px-5 py-4">
          <div className="space-y-1.5 text-[13.5px]">
            {rows.map((r, i) => r.kind === 'grand' ? (
              <div key={i} className="!mt-3 flex items-baseline justify-between border-y border-accent py-3">
                <span className="display text-[16px]">{r.label}</span>
                <span className="num text-[20px] font-semibold">{r.value}</span>
              </div>
            ) : (
              <div key={i} className={cn('flex justify-between gap-3', r.kind === 'muted' && 'text-muted', r.kind === 'sub' && 'border-t border-line pt-2 font-medium', r.kind === 'balance' && 'rounded-md bg-neutral-100 px-2 py-1.5 font-medium')}>
                <span>{r.label}</span><span className="num whitespace-nowrap">{r.value}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[12px] italic leading-snug text-muted">{totalInWords(model)}</p>
          <div className="mt-4 flex items-start gap-2 rounded-md bg-neutral-50 px-3 py-2.5 text-[12px] text-ink-2">
            <Info className="mt-0.5 size-3.5 shrink-0 text-accent-dark" />
            <span>{TREATMENT_LABEL[treatment]}{treatment !== 'none' && pos ? ` — supplier in ${companyState}, place of supply ${pos}` : ''}</span>
          </div>
        </div>
        <div className="flex flex-col gap-2 border-t border-line bg-neutral-50 px-5 py-4">
          {onPreview ? <Button variant="secondary" onClick={onPreview} icon={<Eye className="size-4" />}>Preview document</Button> : null}
          {onEdit ? <Button variant="secondary" onClick={onEdit} icon={<PenLine className="size-4" />}>Back to editing</Button> : null}
          <Button variant="primary" onClick={onSave} loading={saving} icon={<Save className="size-4 text-accent-light" />}>Save draft</Button>
          <p className="text-center text-[11px] text-faint">Ctrl + S saves at any time</p>
        </div>
      </div>
      {totals.grandTotal > 0 && doc.items.some((i) => !i.rate) ? (
        <p className="mt-3 flex gap-2 text-[12px] text-orange-700"><AlertTriangle className="size-3.5 shrink-0" /> Some lines have no rate yet.</p>
      ) : null}
    </aside>
  );
}

