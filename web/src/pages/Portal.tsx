import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, Download, ExternalLink, Maximize2, MessageCircle, Minus, Phone, Plus, Printer, Rotate3D, Search, UserRound, X } from 'lucide-react';
import { api, errorMessage, upl } from '../lib/api';
import { createStore } from '../lib/store';
import { useMediaQuery, useTitle } from '../lib/hooks';
import { buildRequestPdf, printBlob, saveBlob } from '../lib/pdf';
import { firstName, waNumber } from '../lib/contact';
import { ImageViewer, ROLE_LABEL } from '../components/catalogue';
import { QrCode } from '../components/QrCode';
import { RequestSheet, printRequestSheet } from '../components/RequestSheet';
import { Button, cn, Modal } from '../components/ui';
import { INDIAN_STATES } from '@shared/states';
import { tileLink } from '@shared/qr';
import type { RequestModel } from '@shared/request';
import type { ImageRole, ProductImage } from '@shared/types';

/* ------------------------------------------------------------------ data */

interface PortalImage { id: number; role: ImageRole; large: string; thumb: string; swatch: string; original: string }
interface PortalProduct {
  id: number; name: string; code: string | null; collection: string | null; colourFamily: string | null; description: string | null;
  vein: string | null; finishes: string[]; thicknesses: string[]; slabSize: string | null; availability: string; applications: string[];
  visualizerUrl: string | null; view360Url: string | null; images: PortalImage[];
}
interface PortalData {
  company: { displayName: string; tagline: string; legalName?: string; address?: string; phone: string; whatsapp: string; email: string; website: string; logo: string | null };
  collections: { name: string; description: string | null }[];
  products: PortalProduct[];
}

interface Pick { productId: number; thickness: string | null; slabs: number | null }
const picks = createStore<Pick[]>('artizia.portal.selection', []);

type Tab = 'surfaces' | 'selection' | 'details';
const TABS: { key: Tab; label: string; short: string }[] = [
  { key: 'surfaces', label: 'Choose surfaces', short: 'Surfaces' },
  { key: 'selection', label: 'Your selection', short: 'Selection' },
  { key: 'details', label: 'Your details', short: 'Details' },
];

interface Form {
  name: string; phone: string; email: string; city: string; state: string; clientType: string; company: string; message: string;
  reference: string; salespersonName: string; salespersonPhone: string; website: string;
}
const EMPTY_FORM: Form = {
  name: '', phone: '', email: '', city: '', state: '', clientType: '', company: '', message: '',
  reference: '', salespersonName: '', salespersonPhone: '', website: '',
};
// The salesperson is remembered on this device: from their personal link (/?sp=Name&spm=98290…) or the last request.
// Once known, every follow-up from the client (WhatsApp, call, the PDF) goes to that salesperson only.
const salesperson = createStore<{ name: string; phone: string }>('artizia.portal.salesperson', { name: '', phone: '' });
const freshForm = (): Form => ({ ...EMPTY_FORM, salespersonName: salesperson.get().name, salespersonPhone: salesperson.get().phone });
interface Sent { ref: string; name: string; phone: string; items: string[]; model: RequestModel }
interface Filters { collection: string; q: string }

const closeup = (p: PortalProduct) => p.images.find((i) => i.role === 'closeup') ?? p.images[0];
const digits = (s: string) => s.replace(/\D/g, '');
const roleName = (r: ImageRole) => (r === 'application' ? 'In a room' : ROLE_LABEL[r]);
const codeLine = (p: PortalProduct) => [p.code ? `No. ${p.code}` : null, p.collection].filter(Boolean).join(' · ');
const httpUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);
const togglePick = (p: PortalProduct) =>
  picks.set((s) => (s.some((x) => x.productId === p.id) ? s.filter((x) => x.productId !== p.id) : [...s, { productId: p.id, thickness: p.thicknesses[0] ?? null, slabs: null }]));

const I_AM = [
  { value: 'Individual', label: 'Homeowner' },
  { value: 'Architect', label: 'Architect' },
  { value: 'Interior Designer', label: 'Interior designer' },
  { value: 'Builder', label: 'Builder' },
  { value: 'Contractor', label: 'Contractor' },
  { value: 'Dealer', label: 'Dealer' },
];

/* ------------------------------------------------------------------ page */

export function PortalPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ['portal'], queryFn: () => api.get<PortalData>('/api/portal/catalogue'), staleTime: 5 * 60_000 });
  const selection = picks.useStore();
  const [params, setParams] = useSearchParams();
  const raw = params.get('step');
  const tab: Tab = raw === 'selection' || raw === 'details' ? raw : 'surfaces';
  const [sent, setSent] = useState<Sent | null>(null);
  const [form, setForm] = useState<Form>(() => {
    // a salesperson's personal link (/?sp=Name&spm=98290…) fills in their name and number
    const name = (params.get('sp') || '').trim().slice(0, 120);
    const phone = (params.get('spm') || '').trim().slice(0, 30);
    if (name || phone) salesperson.set({ name, phone });
    return freshForm();
  });
  const [filters, setFilters] = useState<Filters>({ collection: 'All', q: '' });
  const [activeId, setActiveId] = useState<number | null>(null);
  useTitle(sent ? 'Thank you' : TABS.find((t) => t.key === tab)!.label);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [tab, sent]);

  // keep the address bar tidy once the personal link has been read
  useEffect(() => {
    if (!params.has('sp') && !params.has('spm')) return;
    const next = new URLSearchParams(params);
    next.delete('sp');
    next.delete('spm');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const sp = salesperson.useStore();
  const spWa = waNumber(sp.phone);

  // any tab can be opened at any time — nothing has to be completed first
  const go = useCallback((t: Tab) => {
    setSent(null);
    setParams(t === 'surfaces' ? {} : { step: t });
  }, [setParams]);

  // drop selections for products that no longer exist
  useEffect(() => {
    if (data) picks.set((s) => s.filter((x) => data.products.some((p) => p.id === x.productId)));
  }, [data]);

  if (isLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-white"><img src="/brand/logo-full-dark.png" alt="Artizia" className="w-[180px] animate-pulse" /></div>;
  }
  if (error || !data) {
    return <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-white px-6 text-center"><img src="/brand/logo-full-dark.png" alt="Artizia" className="mb-6 w-[170px]" /><p className="text-muted">We couldn’t load the collection. Please refresh the page.</p></div>;
  }
  const c = data.company;
  const current = sent ? null : tab;

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6 md:h-16">
          <button onClick={() => go('surfaces')} aria-label="Artizia — back to surfaces" className="shrink-0">
            <img src={c.logo ? upl(c.logo) : '/brand/logo-full-dark.png'} alt={c.displayName} className="h-8 w-auto md:h-10" />
          </button>
          <TabBar current={current} count={selection.length} onGo={go} className="mx-auto hidden md:flex" />
          {spWa || c.whatsapp ? (
            <a href={`https://wa.me/${spWa ?? digits(c.whatsapp)}`} target="_blank" rel="noopener noreferrer"
              aria-label={spWa ? `Chat with ${sp.name || 'your salesperson'} on WhatsApp` : 'Chat with us on WhatsApp'}
              className="ml-auto flex h-10 shrink-0 items-center gap-2 rounded-md bg-ink px-3 text-[13.5px] font-semibold text-white hover:bg-[#2b2b2b] sm:px-4 md:ml-0">
              <MessageCircle className="size-4" /> <span className="hidden sm:inline">{spWa ? `Chat with ${firstName(sp.name) || 'your salesperson'}` : 'Chat with us'}</span>
            </a>
          ) : null}
        </div>
        <TabBar current={current} count={selection.length} onGo={go} className="flex border-t border-line md:hidden" />
      </header>

      {sent ? (
        <Done data={data} sent={sent} onAgain={() => go('surfaces')} />
      ) : tab === 'surfaces' ? (
        <Surfaces data={data} filters={filters} setFilters={setFilters} activeId={activeId} setActiveId={setActiveId} onNext={() => go('selection')} />
      ) : tab === 'selection' ? (
        <Selection data={data} onGo={go} />
      ) : (
        <Details data={data} form={form} setForm={setForm} onGo={go}
          onSent={(d) => { setSent(d); picks.set([]); setForm(freshForm()); setParams({}, { replace: true }); }} />
      )}

      <footer className="mt-auto border-t border-line bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-8 text-center text-[13px] text-muted sm:flex-row sm:px-6 sm:text-left">
          <div>
            <div className="font-semibold text-ink">{c.displayName} · {c.tagline}</div>
            <div>{spWa ? [`Your salesperson: ${[sp.name, sp.phone].filter(Boolean).join(' · ')}`, c.website].filter(Boolean).join('  ·  ') : [c.phone, c.email, c.website].filter(Boolean).join('  ·  ')}</div>
          </div>
          <Link to="/login" className="text-[12px] text-faint hover:text-ink">Staff sign-in</Link>
        </div>
      </footer>
    </div>
  );
}

function TabBar({ current, count, onGo, className }: { current: Tab | null; count: number; onGo: (t: Tab) => void; className?: string }) {
  return (
    <nav aria-label="Steps" className={className}>
      {TABS.map((t, i) => {
        const on = t.key === current;
        return (
          <button key={t.key} onClick={() => onGo(t.key)} aria-current={on ? 'page' : undefined}
            className={cn('relative flex h-11 flex-1 items-center justify-center gap-2 px-2 text-[13.5px] transition-colors md:h-16 md:flex-none md:px-4 md:text-[14px]',
              on ? 'font-semibold text-ink' : 'text-muted hover:text-ink')}>
            <span className={cn('flex size-5 items-center justify-center rounded-md text-[11px] font-semibold', on ? 'bg-ink text-white' : 'bg-neutral-100 text-ink-2 ring-1 ring-inset ring-line-strong')}>{i + 1}</span>
            <span className="md:hidden">{t.short}</span>
            <span className="hidden md:inline">{t.label}</span>
            {t.key === 'selection' && count ? <span className="num rounded-md bg-ink px-1.5 text-[11px] font-semibold leading-[18px] text-white">{count}</span> : null}
            <span className={cn('absolute inset-x-2 bottom-0 h-0.5 rounded-md', on ? 'bg-ink' : 'bg-transparent')} />
          </button>
        );
      })}
    </nav>
  );
}

/* ------------------------------------------------------------------ tab 1: surfaces */

function Surfaces({ data, filters, setFilters, activeId, setActiveId, onNext }: {
  data: PortalData; filters: Filters; setFilters: (f: Filters) => void; activeId: number | null; setActiveId: (id: number) => void; onNext: () => void;
}) {
  const selection = picks.useStore();
  const wide = useMediaQuery('(min-width: 1024px)');
  const [sheet, setSheet] = useState(false);
  const [imgIndex, setImgIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const isPicked = (id: number) => selection.some((s) => s.productId === id);

  const list = useMemo(() => {
    const t = filters.q.trim().toLowerCase();
    return data.products.filter((p) => (filters.collection === 'All' || p.collection === filters.collection)
      && (!t || [p.name, p.code, p.collection, p.colourFamily].some((v) => (v || '').toLowerCase().includes(t))));
  }, [data.products, filters]);
  const active = list.find((p) => p.id === activeId) ?? list[0] ?? null;
  const at = active ? list.indexOf(active) : -1;
  useEffect(() => { setImgIndex(0); }, [active?.id]);

  const open = (p: PortalProduct) => { setActiveId(p.id); if (!wide) setSheet(true); };
  const move = (d: number) => {
    if (!list.length) return;
    const n = list[(at + d + list.length) % list.length];
    setActiveId(n.id);
    if (wide) requestAnimationFrame(() => document.getElementById(`surface-${n.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const chosen = selection.map((s) => data.products.find((p) => p.id === s.productId)).filter(Boolean) as PortalProduct[];

  const detail = (onClose?: () => void) => active ? (
    <SurfaceDetail p={active} index={imgIndex} onIndex={setImgIndex} onZoom={() => setZoom(true)}
      picked={isPicked(active.id)} onToggle={() => togglePick(active)}
      onPrev={list.length > 1 ? () => move(-1) : undefined} onNext={list.length > 1 ? () => move(1) : undefined}
      position={list.length > 1 ? `${at + 1} of ${list.length}` : undefined} onClose={onClose} />
  ) : null;

  return (
    <main className={cn('mx-auto w-full max-w-7xl px-4 pt-6 sm:px-6 lg:pt-8', selection.length ? 'pb-28' : 'pb-12')}>
      <div className="lg:grid lg:grid-cols-[minmax(340px,400px)_minmax(0,1fr)] lg:items-start lg:gap-8">
        <section aria-label="Surfaces">
          <h1 className="display text-[26px] sm:text-[30px]">Choose your surfaces</h1>
          <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
            Tap a surface to see it large. Tap <b className="font-semibold text-ink">Select</b> on the ones you like.
          </p>

          <div className="relative mt-5">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Search name or code" aria-label="Search surfaces"
              className="field h-11 rounded-md pl-10 text-[14.5px]" />
          </div>
          <div className="scroll-thin -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {['All', ...data.collections.map((x) => x.name)].map((name) => (
              <button key={name} onClick={() => setFilters({ ...filters, collection: name })} aria-pressed={filters.collection === name}
                className={cn('h-9 shrink-0 rounded-md border px-3.5 text-[13.5px] transition-colors', filters.collection === name ? 'border-ink bg-ink text-white' : 'border-line-strong bg-white text-ink-2 hover:border-ink-2')}>
                {name}
              </button>
            ))}
          </div>

          <div className="mb-2 mt-4 text-[12.5px] text-faint">{list.length} {list.length === 1 ? 'surface' : 'surfaces'}</div>
          {!list.length ? (
            <p className="rounded-md bg-white py-12 text-center text-muted">No surfaces match. <button className="font-semibold text-ink underline underline-offset-4" onClick={() => setFilters({ collection: 'All', q: '' })}>Show all</button></p>
          ) : (
            <ul className="flex flex-col gap-2">
              {list.map((p) => {
                const on = isPicked(p.id);
                const shown = wide && active?.id === p.id;
                const img = closeup(p);
                return (
                  <li key={p.id} id={`surface-${p.id}`} className="scroll-mb-28 scroll-mt-24">
                    <div className={cn('flex items-center rounded-md border bg-white transition-colors', shown ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-line-strong')}>
                      <button onClick={() => open(p)} aria-current={shown ? 'true' : undefined} className="flex min-w-0 flex-1 items-center gap-3 p-2 text-left">
                        <span className="relative shrink-0">
                          {img ? <img src={upl(img.swatch)} alt="" loading="lazy" className="size-14 rounded-md bg-neutral-100 object-cover" /> : <span className="block size-14 rounded-md bg-neutral-100" />}
                          {on ? <span className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-md bg-ink text-white ring-2 ring-white"><Check className="size-3" strokeWidth={3} /></span> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold text-ink">{p.name}</span>
                          <span className="block truncate text-[12.5px] text-muted">{codeLine(p)}</span>
                        </span>
                      </button>
                      <button onClick={() => togglePick(p)} aria-pressed={on} aria-label={on ? `Remove ${p.name} from your selection` : `Select ${p.name}`}
                        className={cn('mr-2 flex h-9 shrink-0 items-center gap-1 rounded-md px-3 text-[13px] font-semibold transition-colors',
                          on ? 'border border-ink bg-white text-ink' : 'bg-ink text-white hover:bg-[#2b2b2b]')}>
                        {on ? <><Check className="size-3.5" /> Selected</> : <><Plus className="size-3.5" /> Select</>}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {wide && active ? (
          <aside aria-label={`${active.name} — enlarged`} className="sticky top-[88px]">
            <div className={cn('scroll-thin overflow-y-auto rounded-md border border-line bg-white', selection.length ? 'max-h-[calc(100vh-11rem)]' : 'max-h-[calc(100vh-7rem)]')}>
              {detail()}
            </div>
          </aside>
        ) : null}
      </div>

      {!wide && sheet && active ? (
        <Modal open={!zoom} onClose={() => setSheet(false)} size="lg" bare>
          <div className="max-h-[94vh] overflow-y-auto">{detail(() => setSheet(false))}</div>
        </Modal>
      ) : null}
      {zoom && active?.images.length ? (
        <ImageViewer images={active.images as unknown as ProductImage[]} index={Math.min(imgIndex, active.images.length - 1)} title={active.name} onIndex={setImgIndex} onClose={() => setZoom(false)} />
      ) : null}

      {selection.length ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6">
            <div className="flex -space-x-3">
              {chosen.slice(0, 4).map((p) => <img key={p.id} src={upl(closeup(p)?.swatch)} alt={p.name} className="size-11 rounded-md object-cover ring-2 ring-white" />)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold">{selection.length} selected</div>
              <div className="hidden truncate text-[12.5px] text-muted sm:block">{chosen.map((p) => p.name).join(', ')}</div>
            </div>
            <button onClick={onNext} className="flex h-12 shrink-0 items-center gap-2 rounded-md bg-ink px-6 text-[15px] font-semibold text-white hover:bg-[#2b2b2b]">
              Next <ArrowRight className="size-4" />
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function SurfaceDetail({ p, index, onIndex, onZoom, picked, onToggle, onPrev, onNext, position, onClose }: {
  p: PortalProduct; index: number; onIndex: (i: number) => void; onZoom: () => void; picked: boolean; onToggle: () => void;
  onPrev?: () => void; onNext?: () => void; position?: string; onClose?: () => void;
}) {
  const img = p.images[index] ?? p.images[0];
  const specs = [
    ['Finish', p.finishes.join(' / ')],
    ['Thickness', p.thicknesses.join(' · ')],
    ['Slab size', p.slabSize],
    ['Pattern', p.vein],
  ].filter(([, v]) => v) as [string, string][];
  const round = 'flex size-10 items-center justify-center rounded-md bg-white/90 text-ink shadow-lift hover:bg-white';
  const tile = tileLink(p);
  const visualiser = httpUrl(p.visualizerUrl);
  const view360 = httpUrl(p.view360Url);
  return (
    <div>
      <div className="relative aspect-[16/10] max-h-[56vh] w-full overflow-hidden bg-[#f4f4f4]">
        {img ? (
          <button onClick={onZoom} className="absolute inset-0 cursor-zoom-in" aria-label={`Zoom in on ${p.name}`}>
            {/* the full slab is never cropped */}
            <img key={img.id} src={upl(img.large)} alt={`${p.name} — ${roleName(img.role)}`}
              className={cn('animate-fade size-full', img.role === 'slab' ? 'object-contain' : 'object-cover')} />
          </button>
        ) : null}
        <span className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-1.5 rounded-md bg-black/45 px-3 py-1.5 text-[12px] text-white backdrop-blur">
          <Maximize2 className="size-3.5" /> Tap to zoom
        </span>
        {onPrev ? <button onClick={onPrev} aria-label="Previous surface" className={cn(round, 'absolute left-3 top-1/2 -translate-y-1/2')}><ChevronLeft className="size-5" /></button> : null}
        {onNext ? <button onClick={onNext} aria-label="Next surface" className={cn(round, 'absolute right-3 top-1/2 -translate-y-1/2')}><ChevronRight className="size-5" /></button> : null}
        {onClose ? <button onClick={onClose} aria-label="Close" className={cn(round, 'absolute right-3 top-3')}><X className="size-5" /></button> : null}
      </div>

      {p.images.length > 1 ? (
        <div className="scroll-thin flex gap-2 overflow-x-auto px-5 pt-4 sm:px-6">
          {p.images.map((im, i) => (
            <button key={im.id} onClick={() => onIndex(i)} aria-pressed={i === index}
              className={cn('flex shrink-0 items-center gap-2 rounded-md border py-1 pl-1 pr-3 text-[12.5px] transition-colors', i === index ? 'border-ink text-ink' : 'border-line text-muted hover:text-ink')}>
              <img src={upl(im.swatch)} alt="" className="size-8 rounded-md object-cover" /> {roleName(im.role)}
            </button>
          ))}
        </div>
      ) : null}

      <div className="p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="eyebrow">{[p.collection ? `${p.collection} Collection` : null, p.code ? `No. ${p.code}` : null].filter(Boolean).join(' · ')}</div>
            <h2 className="display mt-1 text-[24px] sm:text-[28px]">{p.name}</h2>
          </div>
          <button onClick={onToggle} aria-pressed={picked}
            className={cn('flex h-12 shrink-0 items-center justify-center gap-2 rounded-md px-6 text-[15px] font-semibold transition-colors', picked ? 'border border-ink bg-white text-ink' : 'bg-ink text-white hover:bg-[#2b2b2b]')}>
            {picked ? <><Check className="size-4" /> Selected</> : <><Plus className="size-4" /> Select this surface</>}
          </button>
        </div>
        {p.description ? <p className="mt-3 text-[14.5px] leading-relaxed text-ink-2">{p.description}</p> : null}
        {specs.length ? (
          <dl className="mt-4 flex flex-wrap gap-2 text-[13px]">
            {specs.map(([k, v]) => (
              <div key={k} className="flex gap-1.5 rounded-md border border-line bg-neutral-50 px-3 py-1.5"><dt className="text-muted">{k}</dt><dd className="font-semibold text-ink">{v}</dd></div>
            ))}
          </dl>
        ) : null}
        {tile ? (
          <div className="mt-5 flex items-center gap-4 rounded-md border border-line p-3 sm:p-4">
            <a href={tile} target="_blank" rel="noopener noreferrer" className="hidden shrink-0 sm:block" aria-label={`Open the live tile view of ${p.name}`}>
              <QrCode value={tile} className="size-[112px]" label={`QR code: live tile view of ${p.name}`} />
            </a>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold text-ink">See it live in a room</div>
              <p className="mt-0.5 text-[13px] leading-snug text-muted">
                <span className="hidden sm:inline">Scan the code with your phone camera, or open it here.</span>
                <span className="sm:hidden">Try {p.name} in a kitchen, bathroom or living room.</span>
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {visualiser ? (
                  <a href={visualiser} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-md bg-ink px-4 text-[13.5px] font-semibold text-white hover:bg-[#2b2b2b]">
                    <ExternalLink className="size-4" /> Live tile view
                  </a>
                ) : null}
                {view360 ? (
                  <a href={view360} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-md bg-ink px-4 text-[13.5px] font-semibold text-white hover:bg-[#2b2b2b]">
                    <Rotate3D className="size-4" /> 360° view
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
        {position ? <div className="mt-4 text-right"><span className="num text-[12px] text-faint">{position}</span></div> : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ tab 2: selection */

function Selection({ data, onGo }: { data: PortalData; onGo: (t: Tab) => void }) {
  const selection = picks.useStore();
  const [zoom, setZoom] = useState<{ p: PortalProduct; i: number } | null>(null);
  const items = selection.map((s) => ({ s, p: data.products.find((x) => x.id === s.productId) })).filter((x) => x.p) as { s: Pick; p: PortalProduct }[];
  const update = (id: number, patch: Partial<Pick>) => picks.set((all) => all.map((x) => (x.productId === id ? { ...x, ...patch } : x)));
  const remove = (id: number) => picks.set((all) => all.filter((x) => x.productId !== id));

  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
      <h1 className="display text-[26px] sm:text-[30px]">Your selection</h1>
      <p className="mt-1.5 text-[14px] text-muted">Choose thickness and number of slabs if you know them. Not sure? Leave it — our team will help you.</p>

      {!items.length ? (
        <div className="mt-6 rounded-md border border-dashed border-line-strong bg-white px-6 py-10 text-center">
          <p className="text-[15.5px] font-semibold text-ink">You haven’t selected any surfaces yet.</p>
          <p className="mt-1 text-[13.5px] text-muted">Pick some now, or simply send us your details and we’ll help you choose.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button onClick={() => onGo('surfaces')} className="flex h-11 items-center gap-2 rounded-md bg-ink px-5 text-[14px] font-semibold text-white hover:bg-[#2b2b2b]">Choose surfaces</button>
            <button onClick={() => onGo('details')} className="flex h-11 items-center gap-2 rounded-md bg-ink px-5 text-[14px] font-semibold text-white hover:bg-[#2b2b2b]">Go to your details</button>
          </div>
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-3">
          {items.map(({ s, p }) => (
            <div key={p.id} className="flex gap-3 rounded-md border border-line bg-white p-3 sm:gap-4 sm:p-4">
              <button onClick={() => setZoom({ p, i: 0 })} aria-label={`See ${p.name} large`} className="shrink-0 cursor-zoom-in">
                <img src={upl(closeup(p)?.swatch)} alt="" className="size-20 rounded-md object-cover sm:size-24" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[16px] font-semibold text-ink">{p.name}</div>
                    <div className="truncate text-[12.5px] text-muted">{codeLine(p)}</div>
                    {tileLink(p) ? (
                      <a href={tileLink(p)!} target="_blank" rel="noopener noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-ink underline underline-offset-4 hover:text-ink-2">
                        Live tile view <ExternalLink className="size-3" />
                      </a>
                    ) : null}
                  </div>
                  <button type="button" onClick={() => remove(p.id)} aria-label={`Remove ${p.name}`} className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-neutral-100 hover:text-ink"><X className="size-4" /></button>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
                  {p.thicknesses.length > 1 ? (
                    <div className="flex items-center gap-1.5">
                      {p.thicknesses.map((t) => (
                        <button key={t} type="button" onClick={() => update(p.id, { thickness: t })} aria-pressed={s.thickness === t}
                          className={cn('h-9 rounded-md border px-3 text-[13px]', s.thickness === t ? 'border-ink bg-ink text-white' : 'border-line-strong text-ink-2')}>{t}</button>
                      ))}
                    </div>
                  ) : null}
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] text-muted">Slabs</span>
                    <div className="flex items-center rounded-md border border-line-strong">
                      <button type="button" aria-label="Fewer slabs" onClick={() => update(p.id, { slabs: s.slabs && s.slabs > 1 ? s.slabs - 1 : null })} className="flex size-9 items-center justify-center text-ink-2"><Minus className="size-4" /></button>
                      <span className="num w-10 text-center text-[14px]">{s.slabs ?? '—'}</span>
                      <button type="button" aria-label="More slabs" onClick={() => update(p.id, { slabs: (s.slabs ?? 0) + 1 })} className="flex size-9 items-center justify-center text-ink-2"><Plus className="size-4" /></button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        <button onClick={() => onGo('surfaces')} className="flex h-12 items-center justify-center gap-2 rounded-md bg-ink px-6 text-[15px] font-semibold text-white hover:bg-[#2b2b2b]">
          <ArrowLeft className="size-4" /> {items.length ? 'Add more surfaces' : 'Choose surfaces'}
        </button>
        <button onClick={() => onGo('details')} className="flex h-12 items-center justify-center gap-2 rounded-md bg-ink px-6 text-[15px] font-semibold text-white hover:bg-[#2b2b2b]">
          Next: your details <ArrowRight className="size-4" />
        </button>
      </div>

      {zoom ? <ImageViewer images={zoom.p.images as unknown as ProductImage[]} index={zoom.i} title={zoom.p.name} onIndex={(i) => setZoom({ ...zoom, i })} onClose={() => setZoom(null)} /> : null}
    </main>
  );
}

/* ------------------------------------------------------------------ tab 3: details */

function Details({ data, form: f, setForm, onGo, onSent }: {
  data: PortalData; form: Form; setForm: React.Dispatch<React.SetStateAction<Form>>; onGo: (t: Tab) => void; onSent: (d: Sent) => void;
}) {
  const selection = picks.useStore();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const items = selection.map((s) => ({ s, p: data.products.find((x) => x.id === s.productId) })).filter((x) => x.p) as { s: Pick; p: PortalProduct }[];
  const set = (patch: Partial<Form>) => setForm((x) => ({ ...x, ...patch }));
  const spKnown = f.salespersonName.trim().length >= 2 && digits(f.salespersonPhone).length >= 10;
  const [editSp, setEditSp] = useState(!spKnown);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (f.name.trim().length < 2) { setError('Please enter your name'); return; }
    if (digits(f.phone).length < 10) { setError('Please enter a valid mobile number'); return; }
    if (f.salespersonName.trim() && !f.salespersonPhone.trim()) { setError('Please enter the salesperson’s contact number'); return; }
    if (f.salespersonPhone.trim() && digits(f.salespersonPhone).length < 10) { setError('Salesperson contact number looks incomplete'); return; }
    if (f.salespersonPhone.trim() && f.salespersonName.trim().length < 2) { setError('Please enter the salesperson’s name'); return; }
    setBusy(true);
    try {
      const r = await api.post<{ ref: string }>('/api/portal/enquiries', { ...f, items: items.map(({ s }) => ({ productId: s.productId, thickness: s.thickness, slabs: s.slabs })) });
      const t = (v: string) => v.trim() || null;
      salesperson.set({ name: f.salespersonName.trim(), phone: f.salespersonPhone.trim() });
      const model: RequestModel = {
        ref: r.ref, createdAt: new Date().toISOString(), company: data.company,
        client: {
          name: f.name.trim(), phone: f.phone.trim(), email: t(f.email), company: f.clientType && f.clientType !== 'Individual' ? t(f.company) : null,
          city: t(f.city), state: t(f.state), clientType: t(f.clientType),
        },
        reference: t(f.reference), salesperson: { name: t(f.salespersonName), phone: t(f.salespersonPhone) }, message: t(f.message),
        items: items.map(({ s, p }) => ({
          name: p.name, code: p.code, collection: p.collection, size: p.slabSize, thickness: s.thickness ?? p.thicknesses[0] ?? null,
          finish: p.finishes[0] ?? null, slabs: s.slabs, image: closeup(p)?.swatch ?? null, tileUrl: tileLink(p),
        })),
      };
      onSent({ ref: r.ref, name: f.name.trim(), phone: f.phone.trim(), items: items.map(({ p }) => p.name), model });
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };

  const label = 'mb-1.5 block text-[13px] font-semibold text-ink';
  const input = 'field h-12 rounded-md text-[15px]';

  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
      <h1 className="display text-[26px] sm:text-[30px]">Your details</h1>
      <p className="mt-1.5 text-[14px] text-muted">We’ll use these only to send you your quotation.</p>

      <div className="mt-5 flex items-center gap-3 rounded-md border border-line bg-white p-3 sm:p-4">
        {items.length ? (
          <>
            <div className="flex shrink-0 -space-x-3">
              {items.slice(0, 4).map(({ p }) => <img key={p.id} src={upl(closeup(p)?.swatch)} alt="" className="size-10 rounded-md object-cover ring-2 ring-white" />)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold">{items.length} {items.length === 1 ? 'surface' : 'surfaces'} selected</div>
              <div className="truncate text-[12.5px] text-muted">{items.map(({ p }) => p.name).join(', ')}</div>
            </div>
            <button type="button" onClick={() => onGo('selection')} className="shrink-0 text-[13.5px] font-semibold text-ink underline underline-offset-4 hover:text-ink-2">Change</button>
          </>
        ) : (
          <>
            <div className="min-w-0 flex-1 text-[13.5px] text-muted">No surfaces selected — that’s fine, our team will suggest some for you.</div>
            <button type="button" onClick={() => onGo('surfaces')} className="shrink-0 text-[13.5px] font-semibold text-ink underline underline-offset-4 hover:text-ink-2">Choose surfaces</button>
          </>
        )}
      </div>

      <form onSubmit={submit} className="mt-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className={label} htmlFor="pn">Your name *</label><input id="pn" className={input} value={f.name} onChange={(e) => set({ name: e.target.value })} autoComplete="name" required /></div>
          <div><label className={label} htmlFor="pp">Mobile number *</label><input id="pp" className={input} value={f.phone} onChange={(e) => set({ phone: e.target.value })} type="tel" inputMode="tel" autoComplete="tel" placeholder="+91" required /></div>
          <div><label className={label} htmlFor="pe">E-mail <span className="font-normal text-faint">(optional)</span></label><input id="pe" className={input} value={f.email} onChange={(e) => set({ email: e.target.value })} type="email" autoComplete="email" /></div>
          <div><label className={label} htmlFor="pc">City</label><input id="pc" className={input} value={f.city} onChange={(e) => set({ city: e.target.value })} autoComplete="address-level2" /></div>
          <div className="sm:col-span-2">
            <span className={label}>I am a</span>
            <div className="flex flex-wrap gap-2">
              {I_AM.map((o) => (
                <button key={o.value} type="button" onClick={() => set({ clientType: f.clientType === o.value ? '' : o.value })} aria-pressed={f.clientType === o.value}
                  className={cn('h-10 rounded-md border px-4 text-[14px]', f.clientType === o.value ? 'border-ink bg-ink text-white' : 'border-line-strong bg-white text-ink-2')}>{o.label}</button>
              ))}
            </div>
          </div>
          {f.clientType && f.clientType !== 'Individual' ? (
            <div><label className={label} htmlFor="pf">Company / firm</label><input id="pf" className={input} value={f.company} onChange={(e) => set({ company: e.target.value })} autoComplete="organization" /></div>
          ) : null}
          <div>
            <label className={label} htmlFor="ps">State</label>
            <select id="ps" className={input} value={f.state} onChange={(e) => set({ state: e.target.value })}>
              <option value="">Select…</option>
              {INDIAN_STATES.map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="pr">Reference <span className="font-normal text-faint">(optional)</span></label>
            <input id="pr" className={input} value={f.reference} onChange={(e) => set({ reference: e.target.value })} maxLength={160} placeholder="e.g. referred by, project or site name" />
          </div>
          {spKnown && !editSp ? (
            <div className="sm:col-span-2">
              <span className={label}>Your salesperson</span>
              <div className="flex items-center gap-3 rounded-md border border-line bg-neutral-50 p-3 sm:p-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-ink text-white"><UserRound className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold text-ink">{f.salespersonName.trim()} · <span className="num">{f.salespersonPhone.trim()}</span></div>
                  <div className="text-[12.5px] text-muted">All further messages about this request go to {firstName(f.salespersonName)} only.</div>
                </div>
                <button type="button" onClick={() => setEditSp(true)} className="shrink-0 text-[13.5px] font-semibold text-ink underline underline-offset-4 hover:text-ink-2">Change</button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <label className={label} htmlFor="psn">Salesperson name {f.salespersonPhone.trim() ? '*' : <span className="font-normal text-faint">(optional)</span>}</label>
                <input id="psn" className={input} value={f.salespersonName} onChange={(e) => set({ salespersonName: e.target.value })} maxLength={120} autoComplete="off" />
              </div>
              <div>
                <label className={label} htmlFor="psp">Salesperson contact no. {f.salespersonName.trim() ? '*' : <span className="font-normal text-faint">(optional)</span>}</label>
                <input id="psp" className={input} value={f.salespersonPhone} onChange={(e) => set({ salespersonPhone: e.target.value })} maxLength={30} type="tel" inputMode="tel" autoComplete="off" placeholder="+91" />
              </div>
              {spKnown ? <p className="-mt-2 text-[12.5px] text-muted sm:col-span-2">All further messages about this request will go to {firstName(f.salespersonName)} only.</p> : null}
            </>
          )}
          <div className="sm:col-span-2">
            <label className={label} htmlFor="pm">About your project <span className="font-normal text-faint">(optional)</span></label>
            <textarea id="pm" rows={3} className="field rounded-md text-[15px]" value={f.message} onChange={(e) => set({ message: e.target.value })} placeholder="e.g. Kitchen countertop and island, about 60 sq ft" />
          </div>
          {/* honeypot: hidden from people, bots fill it */}
          <input tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" value={f.website} onChange={(e) => set({ website: e.target.value })} name="website" />
        </div>
        {error ? <p className="mt-5 rounded-md bg-red-50 px-4 py-3 text-[14px] text-red-800">{error}</p> : null}
        <Button type="submit" variant="primary" size="lg" loading={busy} className="mt-8 h-14 w-full rounded-md text-[16px]" icon={!busy ? <ArrowRight className="size-5" /> : undefined}>
          Send my request
        </Button>
        <p className="mt-3 text-center text-[12.5px] text-faint">
          Free, no obligation. You get a PDF of your request straight away; {spKnown ? `${firstName(f.salespersonName)} will contact you shortly.` : 'our team usually replies the same working day.'}
        </p>
      </form>
    </main>
  );
}

/* ------------------------------------------------------------------ thank you */

// requests whose PDF was already saved automatically (survives React's double effects in development)
const autoSaved = new Set<string>();

function Done({ data, sent, onAgain }: { data: PortalData; sent: Sent; onAgain: () => void }) {
  const c = data.company;
  const pdf = useRef<Promise<{ blob: Blob; name: string }> | null>(null);
  const [pdfState, setPdfState] = useState<'working' | 'ready' | 'failed'>('working');
  // why this browser could not make the PDF (shown small, so a screenshot tells us)
  const [pdfError, setPdfError] = useState<string | null>(null);
  const failed = (e: unknown) => {
    console.error('Proforma Request PDF could not be made', e);
    pdf.current = null;
    setPdfError((e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 180));
    setPdfState('failed');
  };
  const getPdf = () => {
    if (!pdf.current) pdf.current = buildRequestPdf(sent.model);
    return pdf.current;
  };
  useEffect(() => {
    let live = true;
    getPdf().then(({ blob, name }) => {
      if (!live) return;
      setPdfState('ready');
      if (!autoSaved.has(sent.ref)) { autoSaved.add(sent.ref); saveBlob(blob, name); }
    }).catch((e) => { if (live) failed(e); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sent.ref]);
  const again = async (print: boolean) => {
    setPdfState('working');
    try {
      const { blob, name } = await getPdf();
      setPdfState('ready');
      if (print) printBlob(blob); else saveBlob(blob, name);
    } catch (e) { failed(e); }
  };
  // with a salesperson on the request, every follow-up goes to them only
  const sp = sent.model.salesperson;
  const spWa = waNumber(sp.phone);
  const spName = sp.name?.trim() || 'your salesperson';
  const hello = spWa ? `Hello ${firstName(sp.name) || 'there'}` : 'Hello Artizia';
  const wa = sent.items.length
    ? `${hello}, I just sent Artizia quotation request ${sent.ref} for: ${sent.items.join(', ')}. — ${sent.name}`
    : `${hello}, I just sent Artizia quotation request ${sent.ref}. — ${sent.name}`;
  const waTo = spWa ?? (c.whatsapp ? digits(c.whatsapp) : null);
  const callTo = spWa ? sp.phone : c.phone;
  return (
    <main className="mx-auto w-full max-w-xl px-4 pb-20 pt-10 sm:px-6 sm:pt-14">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-ink text-white"><Check className="size-5" strokeWidth={2.5} /></span>
        <div className="eyebrow">Request received · {sent.ref}</div>
      </div>
      <h1 className="display mt-5 text-[28px] sm:text-[32px]">Thank you, {sent.name.split(' ')[0]}.</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
        {spWa ? (
          <>Your request is with your Artizia salesperson <b className="font-semibold text-ink">{sp.name || sp.phone}</b>, who will contact you on <b className="font-semibold text-ink">{sent.phone}</b> shortly with your quotation.</>
        ) : (
          <>Your request has reached the Artizia team. We will contact you on <b className="font-semibold text-ink">{sent.phone}</b> shortly with your quotation.</>
        )}
      </p>
      <dl className="mt-6 divide-y divide-line rounded-md border border-line text-[14px]">
        <div className="flex justify-between gap-4 px-4 py-3"><dt className="text-muted">Request no.</dt><dd className="num font-semibold text-ink">{sent.ref}</dd></div>
        <div className="flex justify-between gap-4 px-4 py-3">
          <dt className="shrink-0 text-muted">Surfaces</dt>
          <dd className="text-right font-semibold text-ink">{sent.items.length ? sent.items.join(', ') : 'To be suggested'}</dd>
        </div>
        {spWa ? <div className="flex justify-between gap-4 px-4 py-3"><dt className="text-muted">Your salesperson</dt><dd className="text-right font-semibold text-ink">{[sp.name, sp.phone].filter(Boolean).join(' · ')}</dd></div> : null}
      </dl>
      <div className="mt-4 rounded-md border border-line p-4 sm:p-5">
        <div className="text-[15px] font-semibold text-ink">Your Proforma Request (PDF)</div>
        {pdfState === 'failed' ? (
          <>
            {/* this browser can't run the PDF engine (e.g. an older iPhone): its own print screen saves the same page as a PDF */}
            <RequestSheet m={sent.model} />
            <p className="mt-0.5 text-[13px] text-muted">
              This phone’s browser can’t make the PDF file by itself. Tap <b className="font-semibold text-ink">Save as PDF</b>: the print screen opens. On iPhone, tap the Share icon there, then <b className="font-semibold text-ink">Save to Files</b>.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button onClick={printRequestSheet} icon={<Download className="size-4" />}>Save as PDF</Button>
              <Button onClick={printRequestSheet} icon={<Printer className="size-4" />}>Print</Button>
            </div>
            <p className="mt-2 text-[11px] leading-snug text-faint">
              {pdfError ? `Reason: ${pdfError} · ` : ''}
              <button type="button" onClick={() => again(false)} className="underline underline-offset-2">Try the PDF file again</button>
            </p>
          </>
        ) : (
          <>
            <p className="mt-0.5 text-[13px] text-muted">
              {pdfState === 'working' ? 'Preparing your PDF…' : `Request ${sent.ref} with your surfaces, reference and salesperson${sent.model.items.some((i) => i.tileUrl) ? ', and a QR code to see each surface live' : ''}.`}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button onClick={() => again(false)} loading={pdfState === 'working'} icon={pdfState !== 'working' ? <Download className="size-4" /> : undefined}>Download PDF</Button>
              <Button onClick={() => again(true)} disabled={pdfState === 'working'} icon={<Printer className="size-4" />}>Print</Button>
            </div>
          </>
        )}
      </div>
      <div className="mt-6 flex flex-col gap-2.5">
        {waTo ? (
          <a href={`https://wa.me/${waTo}?text=${encodeURIComponent(wa)}`} target="_blank" rel="noopener noreferrer"
            className="flex h-12 items-center justify-center gap-2 rounded-md bg-ink text-[15px] font-semibold text-white hover:bg-[#2b2b2b]">
            <MessageCircle className="size-5" /> {spWa ? `Message ${spName} on WhatsApp` : 'Message us on WhatsApp'}
          </a>
        ) : null}
        {callTo ? (
          <a href={`tel:${callTo.replace(/[^\d+]/g, '')}`} className="flex h-12 items-center justify-center gap-2 rounded-md bg-ink text-[15px] font-semibold text-white hover:bg-[#2b2b2b]">
            <Phone className="size-4" /> {spWa ? `Call ${spName} · ${callTo}` : `Call ${callTo}`}
          </a>
        ) : null}
        <button onClick={onAgain} className="mt-3 text-[14px] font-semibold text-ink underline underline-offset-4">Start a new selection</button>
      </div>
    </main>
  );
}
