import { config } from '../config';
import type { ImageRole } from '../../shared/types';

/**
 * Reads the public Artizia website: product API (/api/products), product
 * pages (structured data → slab size) and collection blurbs (data.js).
 * No database access here, so scripts can use it too.
 */

export const SLOT_ROLES: ImageRole[] = ['slab', 'closeup', 'application', 'detail'];
const UA = 'Mozilla/5.0 (compatible; ArtiziaSalesCatalogueSync/1.0)';

export interface RemoteImage { role: ImageRole; url: string; file?: string }
export interface RemoteProduct {
  slug: string;
  name: string;
  code: string | null;
  collection: string | null;
  description: string | null;
  vein: string | null;
  grain: string | null;
  finishes: string[];
  thicknesses: string[];
  slabSize: string | null;
  applications: string[];
  visualizerUrl: string | null;
  view360Url: string | null;
  updatedAt: string | null;
  images: RemoteImage[];
}
export interface RemoteCollection { name: string; description: string | null }
export interface RemoteCatalogue { source: string; fetchedAt: string; collections: RemoteCollection[]; products: RemoteProduct[] }

const clean = (s: unknown): string | null => {
  const v = String(s ?? '').trim();
  return v ? v : null;
};

/** "20 · 30 mm" → ["20 mm", "30 mm"] */
export function splitThickness(s?: string | null): string[] {
  if (!s) return [];
  const unit = /(mm|cm)\s*$/i.exec(s)?.[1]?.toLowerCase() || 'mm';
  return s.replace(/(mm|cm)/gi, '').split(/[·,/|&]|\band\b/).map((x) => x.trim()).filter(Boolean).map((x) => `${x} ${unit}`);
}
/** "Honed / Polished" → ["Honed", "Polished"] */
export const splitFinish = (s?: string | null): string[] =>
  (s || '').split(/[\/,·|&]/).map((x) => x.trim()).filter(Boolean);

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

export async function fetchBuffer(url: string): Promise<Buffer> {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

function slabSizeFromPage(html: string): string | null {
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const data = JSON.parse(m[1]);
      const graph = Array.isArray(data['@graph']) ? data['@graph'] : [data];
      for (const node of graph) {
        if (node['@type'] !== 'Product') continue;
        const prop = (node.additionalProperty || []).find((p: any) => /slab\s*size/i.test(p?.name || ''));
        if (prop?.value) return String(prop.value).trim();
      }
    } catch { /* ignore malformed blocks */ }
  }
  const meta = /Jumbo\s+(\d{3,4}\s*[×x]\s*\d{3,4}\s*mm)/i.exec(html);
  return meta ? meta[1] : null;
}

export async function fetchRemoteCatalogue(base = config.catalogueSource): Promise<RemoteCatalogue> {
  const list = JSON.parse(await fetchText(`${base}/api/products`));
  if (!Array.isArray(list)) throw new Error('Unexpected response from the website product API');

  let collections: RemoteCollection[] = [];
  try {
    const dataJs = await fetchText(`${base}/assets/js/data.js`);
    collections = [...dataJs.matchAll(/\{key:"([^"]+)",lead:"([^"]*)"/g)].map((m) => ({ name: m[1], description: m[2] || null }));
  } catch { /* collection blurbs are optional */ }

  const products = await mapLimit(list as any[], 6, async (p) => {
    let slabSize: string | null = null;
    try { slabSize = slabSizeFromPage(await fetchText(`${base}/quartz/${encodeURIComponent(p.slug)}`)); } catch { /* optional */ }
    const images: RemoteImage[] = [];
    (Array.isArray(p.images) ? p.images : []).forEach((src: string, i: number) => {
      if (!src || typeof src !== 'string') return;
      images.push({ role: SLOT_ROLES[i] || 'other', url: new URL(src, base).toString() });
    });
    return {
      slug: String(p.slug),
      name: clean(p.name) || String(p.slug),
      code: clean(p.code),
      collection: clean(p.coll),
      description: clean(p.desc),
      vein: clean(p.veinText),
      grain: clean(p.grain),
      finishes: splitFinish(p.finish),
      thicknesses: splitThickness(p.thickness),
      slabSize,
      applications: Array.isArray(p.apps) ? p.apps.map(String) : [],
      visualizerUrl: clean(p.viewInHome),
      view360Url: clean(p.view360),
      updatedAt: clean(p.updatedAt),
      images,
    } satisfies RemoteProduct;
  });

  for (const p of products) if (p.collection && !collections.find((c) => c.name === p.collection)) collections.push({ name: p.collection, description: null });
  return { source: base, fetchedAt: new Date().toISOString(), collections, products };
}

