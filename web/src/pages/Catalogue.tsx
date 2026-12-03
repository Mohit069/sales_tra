import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, QrCode as QrIcon, X } from 'lucide-react';
import { CatalogueBrowser, ProductDetail, slabOf } from '../components/catalogue';
import { Button, PageHeader } from '../components/ui';
import { upl } from '../lib/api';
import { useCollections, useProducts, useTitle } from '../lib/hooks';
import { clearSelection, selection, toggleSelected } from '../lib/store';
import { buildQrLabelsPdf, saveBlob } from '../lib/pdf';
import { errorMessage } from '../lib/api';
import { toast } from '../lib/toast';
import { tileLink } from '@shared/qr';

export function CataloguePage() {
  useTitle('Product Catalogue');
  const { data: products } = useProducts();
  const { data: collections } = useCollections();
  const picked = selection.useStore();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const selectedIds = useMemo(() => new Set(picked.map((p) => p.productId)), [picked]);
  const openId = Number(params.get('product')) || null;
  const open = products?.find((p) => p.id === openId) || null;
  const pickedProducts = picked.map((s) => products?.find((p) => p.id === s.productId)).filter(Boolean) as NonNullable<typeof products>;
  const [labelsBusy, setLabelsBusy] = useState(false);
  // printable QR stickers for samples and slabs: the selected surfaces, or every surface with a live tile view
  const printLabels = async () => {
    const pool = pickedProducts.length ? pickedProducts : (products || []).filter((p) => p.active && !p.archived);
    const labels = pool.map((p) => ({ name: p.name, code: p.code, collection: p.collection, url: tileLink(p) })).filter((l) => l.url) as { name: string; code: string | null; collection: string | null; url: string }[];
    if (!labels.length) { toast.error('None of these surfaces has a live tile-view link yet'); return; }
    setLabelsBusy(true);
    try {
      const blob = await buildQrLabelsPdf(labels, null);
      saveBlob(blob, `Artizia-QR-labels-${labels.length}.pdf`);
      toast(`${labels.length} QR label${labels.length === 1 ? '' : 's'} ready to print`);
    } catch (err) { toast.error(errorMessage(err)); } finally { setLabelsBusy(false); }
  };
  const setOpen = (id: number | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('product', String(id)); else next.delete('product');
    setParams(next, { replace: !id });
  };

  return (
    <div className={picked.length ? 'pb-28' : ''}>
      <PageHeader
        eyebrow="The Collection"
        title="Artizia Quartz Surfaces"
        subtitle={products ? `${products.length} engineered quartz surfaces across ${collections?.filter((c) => c.productCount).length ?? ''} collections. Tap a surface to see the full slab, its close-up texture and specifications; tap + to add it to a quotation.` : undefined}
        actions={products?.length ? (
          <Button onClick={printLabels} loading={labelsBusy} icon={!labelsBusy ? <QrIcon className="size-4" /> : undefined}>
            {picked.length ? `QR labels for ${picked.length} selected` : 'QR labels (PDF)'}
          </Button>
        ) : undefined}
      />
      <CatalogueBrowser selectedIds={selectedIds} onToggle={(p) => toggleSelected(p.id)} onOpen={(p) => setOpen(p.id)} />
      <ProductDetail p={open} open={!!open} onClose={() => setOpen(null)} selected={open ? selectedIds.has(open.id) : false} onToggle={open ? () => toggleSelected(open.id) : undefined} />

      {picked.length ? (
        <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur-md lg:left-[256px]">
          <div className="mx-auto flex max-w-[1500px] items-center gap-4 px-4 py-3 sm:px-6 lg:px-8">
            <div className="flex -space-x-3">
              {pickedProducts.slice(0, 6).map((p) => (
                <img key={p.id} src={upl(slabOf(p)?.swatch)} alt={p.name} title={p.name} className="size-11 rounded-md object-cover ring-2 ring-white" />
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-medium">{picked.length} surface{picked.length === 1 ? '' : 's'} selected</div>
              <div className="hidden truncate text-[12.5px] text-muted sm:block">{pickedProducts.map((p) => p.name).join(', ')}</div>
            </div>
            <Button variant="ghost" size="sm" onClick={clearSelection} icon={<X className="size-4" />}><span className="hidden sm:inline">Clear</span></Button>
            <Button variant="primary" onClick={() => nav('/documents/new?from=selection')} icon={<ArrowRight className="size-4 text-accent-light" />}>
              Create Proforma
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
