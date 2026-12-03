import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight, Download, ExternalLink, LayoutGrid, List, Maximize2, Plus, Rotate3D, Search, X, ZoomIn } from 'lucide-react';
import { upl } from '../lib/api';
import { useCollections, useFacets, useProducts } from '../lib/hooks';
import { uiPrefs } from '../lib/store';
import { Badge, Button, Chip, cn, EmptyState, IconButton, Modal, PageLoader, Segmented, Select } from './ui';
import type { ImageRole, Product, ProductImage } from '@shared/types';
import { tileLink } from '@shared/qr';
import { QrCode, downloadQrPng } from './QrCode';

export const ROLE_LABEL: Record<ImageRole, string> = { slab: 'Full Slab', closeup: 'Close-up', application: 'Application', detail: 'Detail', other: 'Photo' };
export const AVAILABILITY_LABEL: Record<string, string> = { available: 'Available', limited: 'Limited stock', on_order: 'On order', out_of_stock: 'Out of stock', discontinued: 'Discontinued' };
const FAMILY_SWATCH: Record<string, string> = {
  White: '#f3f1ec', Grey: '#a8a6a1', Black: '#2a2826', 'Beige & Cream': '#d8c9b0', Brown: '#6d5443', 'Green & Teal': '#4e7a75', Blue: '#5d7897',
};

export const imageOf = (p: Product, role: ImageRole): ProductImage | undefined => p.images.find((i) => i.role === role);
export const slabOf = (p: Product) => imageOf(p, 'slab') ?? p.images[0];
export const closeupOf = (p: Product) => imageOf(p, 'closeup') ?? imageOf(p, 'detail') ?? p.images[0];

function Img({ src, alt, className, eager }: { src?: string; alt: string; className?: string; eager?: boolean }) {
  const [loaded, setLoaded] = useState(false);
  if (!src) return <div className={cn('bg-neutral-100', className)} />;
  return (
    <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" onLoad={() => setLoaded(true)}
      className={cn(className, 'transition-opacity duration-300', loaded ? 'opacity-100' : 'img-skeleton opacity-100')} />
  );
}

/* ---------------------------------------------------------------- product card */

export function ProductCard({ p, selected, onToggle, onOpen }: { p: Product; selected: boolean; onToggle: () => void; onOpen: () => void }) {
  const slab = slabOf(p);
  const close = closeupOf(p);
  const unavailable = p.availability !== 'available';
  return (
    <div className={cn('group relative flex flex-col overflow-hidden rounded-md border bg-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift',
      selected ? 'border-accent ring-2 ring-accent/40' : 'border-line')}>
      <button type="button" onClick={onOpen} className="relative block aspect-[16/10] w-full overflow-hidden bg-neutral-100 text-left" aria-label={`View ${p.name}`}>
        <Img src={upl(slab?.thumb)} alt={`${p.name} slab`} className="absolute inset-0 size-full object-cover" />
        {close && close.id !== slab?.id ? (
          <Img src={upl(close.thumb)} alt={`${p.name} close-up`} className="absolute inset-0 size-full object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100 [@media(hover:none)]:hidden" />
        ) : null}
        <span className="pointer-events-none absolute bottom-2.5 left-2.5 rounded-md bg-black/35 px-2.5 py-1 text-[10.5px] uppercase tracking-[0.14em] text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
          Close-up
        </span>
      </button>
      <button type="button" onClick={onToggle} aria-pressed={selected} aria-label={selected ? `Remove ${p.name} from selection` : `Add ${p.name} to selection`}
        className={cn('absolute right-3 top-3 flex size-9 items-center justify-center rounded-md shadow-lift backdrop-blur transition-all',
          selected ? 'bg-accent text-white' : 'bg-white/90 text-ink hover:bg-ink hover:text-white')}>
        {selected ? <Check className="size-4.5" strokeWidth={2.2} /> : <Plus className="size-4.5" strokeWidth={2} />}
      </button>
      <button type="button" onClick={onOpen} className="flex flex-1 flex-col px-4 pb-4 pt-3.5 text-left">
        <div className="eyebrow text-[10px]">{p.collection || 'Uncategorised'}{p.code ? ` · No. ${p.code}` : ''}</div>
        <div className="display mt-1 text-[17px] text-ink">{p.name}</div>
        <div className="mt-1 text-[12.5px] text-muted">{[p.finishes.join(' / '), p.thicknesses.join(' · ')].filter(Boolean).join('  ·  ')}</div>
        {unavailable ? <div className="mt-2"><Badge tone={p.availability === 'limited' || p.availability === 'on_order' ? 'warning' : 'danger'}>{AVAILABILITY_LABEL[p.availability]}</Badge></div> : null}
      </button>
    </div>
  );
}

export function ProductRow({ p, selected, onToggle, onOpen }: { p: Product; selected: boolean; onToggle: () => void; onOpen: () => void }) {
  const slab = slabOf(p);
  const close = closeupOf(p);
  return (
    <div className={cn('flex items-center gap-4 rounded-md border bg-white p-3 transition-shadow hover:shadow-soft', selected ? 'border-accent ring-2 ring-accent/30' : 'border-line')}>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-4 text-left">
        <Img src={upl(slab?.thumb)} alt="" className="h-16 w-32 shrink-0 rounded-md object-cover sm:h-20 sm:w-40" />
        {close ? <Img src={upl(close.swatch)} alt="" className="hidden size-16 shrink-0 rounded-md object-cover sm:block sm:size-20" /> : null}
        <div className="min-w-0">
          <div className="eyebrow text-[10px]">{p.collection}{p.code ? ` · No. ${p.code}` : ''}</div>
          <div className="display truncate text-[17px]">{p.name}</div>
          <div className="truncate text-[12.5px] text-muted">{[p.colourFamily, p.finishes.join(' / '), p.thicknesses.join(' · '), p.slabSize].filter(Boolean).join('  ·  ')}</div>
        </div>
      </button>
      <Button size="sm" variant={selected ? 'outline' : 'primary'} onClick={onToggle} icon={selected ? <Check className="size-4" /> : <Plus className="size-4" />}>
        {selected ? 'Selected' : 'Add'}
      </Button>
    </div>
  );
}

/* ---------------------------------------------------------------- full-screen zoom viewer */

export function ImageViewer({ images, index, title, onClose, onIndex }: { images: ProductImage[]; index: number; title: string; onClose: () => void; onIndex: (i: number) => void }) {
  const [zoom, setZoom] = useState(1);
  const [origin, setOrigin] = useState({ x: 50, y: 50 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const img = images[index];
  const next = useCallback((d: number) => { setZoom(1); onIndex((index + d + images.length) % images.length); }, [index, images.length, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') next(1);
      if (e.key === 'ArrowLeft') next(-1);
      if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(5, z + 0.5));
      if (e.key === '-') setZoom((z) => Math.max(1, z - 0.5));
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [next, onClose]);

  const point = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
  };

  return createPortal(
    <div className="animate-fade fixed inset-0 z-[60] flex flex-col bg-[#0f0e0d] text-white" role="dialog" aria-modal="true" aria-label={`${title} — ${ROLE_LABEL[img.role]}`}>
      <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <div className="display truncate text-[17px]">{title}</div>
          <div className="text-[11px] uppercase tracking-[0.16em] text-white/50">{ROLE_LABEL[img.role]} · {index + 1} / {images.length}</div>
        </div>
        <div className="flex items-center gap-1">
          <span className="mr-2 hidden text-[12px] text-white/45 sm:inline">{zoom > 1 ? 'Drag to move · click to reset' : 'Click the photo to zoom in'}</span>
          <button className="rounded-md p-2 text-white/70 hover:bg-white/10 hover:text-white" onClick={() => setZoom((z) => (z >= 4 ? 1 : z + 1))} aria-label="Zoom"><ZoomIn className="size-5" /></button>
          <button className="rounded-md p-2 text-white/70 hover:bg-white/10 hover:text-white" onClick={onClose} aria-label="Close"><X className="size-6" /></button>
        </div>
      </div>
      <div
        className={cn('relative flex-1 touch-none select-none overflow-hidden', zoom > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in')}
        onWheel={(e) => setZoom((z) => Math.min(5, Math.max(1, z - e.deltaY * 0.002)))}
        onPointerDown={(e) => {
          if (zoom > 1) drag.current = { x: e.clientX, y: e.clientY, ox: origin.x, oy: origin.y };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (zoom > 1 && drag.current) {
            const r = e.currentTarget.getBoundingClientRect();
            const dx = ((e.clientX - drag.current.x) / r.width) * 100 / (zoom - 1);
            const dy = ((e.clientY - drag.current.y) / r.height) * 100 / (zoom - 1);
            setOrigin({ x: Math.min(100, Math.max(0, drag.current.ox - dx)), y: Math.min(100, Math.max(0, drag.current.oy - dy)) });
          } else if (zoom > 1 && e.pointerType === 'mouse' && !drag.current) {
            setOrigin(point(e));
          }
        }}
        onPointerUp={(e) => {
          const moved = drag.current && (Math.abs(e.clientX - drag.current.x) > 4 || Math.abs(e.clientY - drag.current.y) > 4);
          drag.current = null;
          if (moved) return;
          if (zoom === 1) { setOrigin(point(e)); setZoom(2.5); } else setZoom(1);
        }}
      >
        <img src={upl(img.original)} alt={`${title} ${ROLE_LABEL[img.role]}`} draggable={false}
          className="absolute inset-0 m-auto max-h-full max-w-full object-contain transition-transform duration-200 ease-out"
          style={{ transform: `scale(${zoom})`, transformOrigin: `${origin.x}% ${origin.y}%` }} />
        {images.length > 1 ? (
          <>
            <button onPointerUp={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onClick={() => next(-1)} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-md bg-white/10 p-3 backdrop-blur hover:bg-white/20" aria-label="Previous photo"><ChevronLeft className="size-6" /></button>
            <button onPointerUp={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onClick={() => next(1)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md bg-white/10 p-3 backdrop-blur hover:bg-white/20" aria-label="Next photo"><ChevronRight className="size-6" /></button>
          </>
        ) : null}
      </div>
      <div className="flex justify-center gap-2 overflow-x-auto px-4 py-3">
        {images.map((im, i) => (
          <button key={im.id} onClick={() => { setZoom(1); onIndex(i); }} className={cn('relative shrink-0 overflow-hidden rounded-md ring-2 transition', i === index ? 'ring-accent' : 'ring-transparent opacity-60 hover:opacity-100')}>
            <img src={upl(im.swatch)} alt="" className="size-14 object-cover" />
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}

/* ---------------------------------------------------------------- product detail */

export function ProductDetail({ p, open, onClose, selected, onToggle, actionLabel }: { p: Product | null; open: boolean; onClose: () => void; selected?: boolean; onToggle?: () => void; actionLabel?: string }) {
  const [active, setActive] = useState(0);
  const [viewer, setViewer] = useState(false);
  useEffect(() => { setActive(0); setViewer(false); }, [p?.id]);
  if (!p) return null;
  const images = p.images;
  const img = images[active];
  const specs: [string, string | null | undefined][] = [
    ['Colour code', p.code],
    ['Collection', p.collection],
    ['Colour family', p.colourFamily],
    ['Vein', p.vein],
    ['Grain', p.grain],
    ['Finish', p.finishes.join(' / ')],
    ['Thickness', p.thicknesses.join(' · ')],
    ['Slab size', p.slabSize],
    ['Availability', AVAILABILITY_LABEL[p.availability]],
  ];
  return (
    <>
      <Modal open={open && !viewer} onClose={onClose} size="xl" bare>
        <div className="grid max-h-[94vh] overflow-y-auto lg:grid-cols-[1.45fr_1fr] lg:overflow-hidden">
          <div className="flex flex-col bg-neutral-100 lg:max-h-[94vh]">
            <button type="button" className="group relative flex min-h-[260px] flex-1 items-center justify-center overflow-hidden p-4 sm:p-6" onClick={() => img && setViewer(true)} aria-label="Open full-screen zoom">
              {img ? <img key={img.id} src={upl(img.large)} alt={`${p.name} — ${ROLE_LABEL[img.role]}`} className="animate-fade max-h-[62vh] w-full rounded-md object-contain shadow-soft" /> : <div className="text-muted">No photos yet</div>}
              {img ? (
                <span className="absolute bottom-6 right-6 flex items-center gap-1.5 rounded-md bg-black/45 px-3 py-1.5 text-[12px] text-white backdrop-blur transition group-hover:bg-black/60">
                  <Maximize2 className="size-3.5" /> Full screen & zoom
                </span>
              ) : null}
            </button>
            {images.length > 1 ? (
              <div className="flex gap-2.5 overflow-x-auto px-4 pb-4 sm:px-6">
                {images.map((im, i) => (
                  <button key={im.id} onClick={() => setActive(i)} className={cn('shrink-0 text-left', i === active ? '' : 'opacity-70 hover:opacity-100')}>
                    <img src={upl(im.swatch)} alt="" className={cn('size-[72px] rounded-md object-cover ring-2 transition', i === active ? 'ring-accent' : 'ring-transparent')} />
                    <div className={cn('mt-1 text-[10.5px] uppercase tracking-[0.12em]', i === active ? 'text-accent-dark' : 'text-muted')}>{ROLE_LABEL[im.role]}</div>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <div className="relative flex flex-col p-6 sm:p-8 lg:max-h-[94vh] lg:overflow-y-auto">
            <IconButton label="Close" onClick={onClose} className="absolute right-4 top-4"><X className="size-5" /></IconButton>
            <div className="eyebrow">{p.collection} Collection</div>
            <h2 className="display mt-2 text-[30px] text-ink">{p.name}</h2>
            {p.code ? <div className="mt-1 text-[14px] tracking-[0.08em] text-muted">No. {p.code}</div> : null}
            {p.description ? <p className="mt-5 text-[14.5px] leading-relaxed text-ink-2">{p.description}</p> : null}
            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-5">
              {specs.filter(([, v]) => v).map(([k, v]) => (
                <div key={k}><dt className="text-[11px] uppercase tracking-[0.12em] text-faint">{k}</dt><dd className="mt-0.5 text-[14px] text-ink">{v}</dd></div>
              ))}
            </dl>
            {p.applications.length ? (
              <div className="mt-5">
                <div className="text-[11px] uppercase tracking-[0.12em] text-faint">Applications</div>
                <div className="mt-2 flex flex-wrap gap-1.5">{p.applications.map((a) => <span key={a} className="rounded-md bg-neutral-100 px-2.5 py-1 text-[12px] text-ink-2">{a}</span>)}</div>
              </div>
            ) : null}
            {tileLink(p) ? (
              <div className="mt-5 flex items-center gap-4 rounded-md border border-line p-3">
                <QrCode value={tileLink(p)!} className="size-[96px] shrink-0" label={`QR code: live tile view of ${p.name}`} />
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-ink">Live tile view QR</div>
                  <p className="mt-0.5 text-[12.5px] leading-snug text-muted">Clients scan it to see {p.name} in a room. It is also printed beside this surface on Proformas and Invoices.</p>
                  <button type="button" onClick={() => downloadQrPng(tileLink(p)!, `Artizia-${p.name.replace(/[^A-Za-z0-9]+/g, '-')}-QR.png`)}
                    className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong px-3 text-[12.5px] hover:bg-neutral-50">
                    <Download className="size-3.5" /> Download QR (PNG)
                  </button>
                </div>
              </div>
            ) : null}
            {p.visualizerUrl || p.view360Url ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {p.visualizerUrl ? <a href={p.visualizerUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-2 rounded-md border border-line-strong px-3.5 text-[13px] hover:bg-neutral-50"><ExternalLink className="size-4 text-accent-dark" /> Visualise in a room</a> : null}
                {p.view360Url ? <a href={p.view360Url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-2 rounded-md border border-line-strong px-3.5 text-[13px] hover:bg-neutral-50"><Rotate3D className="size-4 text-accent-dark" /> 360° room view</a> : null}
              </div>
            ) : null}
            {onToggle ? (
              <div className="mt-auto pt-8">
                <Button size="lg" variant={selected ? 'secondary' : 'primary'} className="w-full" onClick={onToggle} icon={selected ? <Check className="size-4" /> : <Plus className="size-4 text-accent-light" />}>
                  {selected ? 'Selected — tap to remove' : actionLabel || 'Add to quotation'}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </Modal>
      {viewer && img ? <ImageViewer images={images} index={active} title={p.name} onIndex={setActive} onClose={() => setViewer(false)} /> : null}
    </>
  );
}

/* ---------------------------------------------------------------- browser (grid + filters) */

export function CatalogueBrowser({ selectedIds, onToggle, onOpen, compact }: { selectedIds: Set<number>; onToggle: (p: Product) => void; onOpen: (p: Product) => void; compact?: boolean }) {
  const { data: products, isLoading } = useProducts();
  const { data: collections } = useCollections();
  const { data: facets } = useFacets();
  const prefs = uiPrefs.useStore();
  const [q, setQ] = useState('');
  const [collection, setCollection] = useState<string>('all');
  const [family, setFamily] = useState<string>('all');
  const [finish, setFinish] = useState<string>('all');
  const [thickness, setThickness] = useState<string>('all');
  const [onlySelected, setOnlySelected] = useState(false);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (products || []).filter((p) =>
      (collection === 'all' || p.collection === collection) &&
      (family === 'all' || p.colourFamily === family) &&
      (finish === 'all' || p.finishes.includes(finish)) &&
      (thickness === 'all' || p.thicknesses.includes(thickness)) &&
      (!onlySelected || selectedIds.has(p.id)) &&
      (!t || [p.name, p.code, p.collection, p.colourFamily, p.vein, p.description].some((v) => (v || '').toLowerCase().includes(t))));
  }, [products, q, collection, family, finish, thickness, onlySelected, selectedIds]);

  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const p of products || []) if (p.collection) c.set(p.collection, (c.get(p.collection) || 0) + 1);
    return c;
  }, [products]);

  if (isLoading) return <PageLoader label="Loading the collection…" />;
  const anyFilter = q || collection !== 'all' || family !== 'all' || finish !== 'all' || thickness !== 'all' || onlySelected;
  const reset = () => { setQ(''); setCollection('all'); setFamily('all'); setFinish('all'); setThickness('all'); setOnlySelected(false); };

  return (
    <div>
      <div className={cn('mb-5 flex flex-col gap-3', !compact && 'z-10 -mx-1 bg-white/90 px-1 pb-3 pt-1 backdrop-blur-md md:sticky md:top-16')}>
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, colour code, collection…" aria-label="Search products"
              className="field h-11 pl-10 text-[14.5px]" />
            {q ? <button onClick={() => setQ('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink" aria-label="Clear search"><X className="size-4" /></button> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select sm value={family} onChange={(e) => setFamily(e.target.value)} aria-label="Colour family" className="w-auto min-w-[150px]">
              <option value="all">All colours</option>
              {facets?.colourFamilies.map((f) => <option key={f} value={f}>{f}</option>)}
            </Select>
            {facets && facets.finishes.length > 1 ? (
              <Select sm value={finish} onChange={(e) => setFinish(e.target.value)} aria-label="Finish" className="w-auto">
                <option value="all">All finishes</option>
                {facets.finishes.map((f) => <option key={f} value={f}>{f}</option>)}
              </Select>
            ) : null}
            {facets && facets.thicknesses.length > 1 ? (
              <Select sm value={thickness} onChange={(e) => setThickness(e.target.value)} aria-label="Thickness" className="w-auto">
                <option value="all">All thicknesses</option>
                {facets.thicknesses.map((f) => <option key={f} value={f}>{f}</option>)}
              </Select>
            ) : null}
            <Segmented size="sm" value={prefs.catalogueView} onChange={(v) => uiPrefs.set((s) => ({ ...s, catalogueView: v }))}
              options={[{ value: 'grid', label: <LayoutGrid className="size-4" aria-label="Grid view" /> }, { value: 'list', label: <List className="size-4" aria-label="List view" /> }]} />
          </div>
        </div>
        <div className="scroll-thin -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <Chip active={collection === 'all'} onClick={() => setCollection('all')}>All <span className="num text-[11px] opacity-60">{products?.length}</span></Chip>
          {collections?.filter((c) => counts.get(c.name)).map((c) => (
            <Chip key={c.id} active={collection === c.name} onClick={() => setCollection(c.name)}>{c.name} <span className="num text-[11px] opacity-60">{counts.get(c.name)}</span></Chip>
          ))}
          <span className="mx-1 w-px shrink-0 bg-line" />
          {facets?.colourFamilies.map((f) => (
            <Chip key={f} active={family === f} onClick={() => setFamily(family === f ? 'all' : f)}>
              <span className="size-3 rounded-md ring-1 ring-black/10" style={{ background: FAMILY_SWATCH[f] || '#ccc' }} />{f}
            </Chip>
          ))}
          {selectedIds.size ? <Chip active={onlySelected} onClick={() => setOnlySelected((v) => !v)}><Check className="size-3.5" /> Selected ({selectedIds.size})</Chip> : null}
        </div>
        <div className="flex items-center justify-between text-[12.5px] text-muted">
          <span>{filtered.length} of {products?.length} surfaces</span>
          {anyFilter ? <button className="text-accent-dark hover:text-ink" onClick={reset}>Clear filters</button> : null}
        </div>
      </div>

      {!filtered.length ? (
        <EmptyState icon={<Search className="size-5" />} title="No surfaces match" action={<Button onClick={reset}>Clear filters</Button>}>
          Try a different name or colour code, or clear the filters.
        </EmptyState>
      ) : prefs.catalogueView === 'grid' ? (
        <div className={cn('grid gap-4 sm:gap-5', compact ? 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4')}>
          {filtered.map((p) => <ProductCard key={p.id} p={p} selected={selectedIds.has(p.id)} onToggle={() => onToggle(p)} onOpen={() => onOpen(p)} />)}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filtered.map((p) => <ProductRow key={p.id} p={p} selected={selectedIds.has(p.id)} onToggle={() => onToggle(p)} onOpen={() => onOpen(p)} />)}
        </div>
      )}
    </div>
  );
}
