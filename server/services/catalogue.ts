import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config';
import { all, get, json, run, tx } from '../db';
import { averageColour, classifyColour, processImage } from './images';
import { SLOT_ROLES, fetchBuffer, fetchRemoteCatalogue, type RemoteCatalogue, type RemoteImage } from './catalogue-remote';

export type { RemoteCatalogue, RemoteImage, RemoteProduct } from './catalogue-remote';

/**
 * Artizia catalogue import / synchronisation into our own database.
 * The website is only a source — products live here and can be managed
 * independently in the admin panel.
 */

export interface SyncReport {
  added: string[];
  updated: string[];
  unchanged: string[];
  skipped: string[];
  missingOnWebsite: string[];
  imagesAdded: number;
  errors: string[];
}

function upsertCollection(name: string | null, description: string | null, sortOrder?: number): number | null {
  if (!name) return null;
  const existing = get<{ id: number; description: string | null }>('SELECT id, description FROM collections WHERE name = ?', [name]);
  if (existing) {
    if (!existing.description && description) run('UPDATE collections SET description = ? WHERE id = ?', [description, existing.id]);
    return existing.id;
  }
  const max = get<{ m: number }>('SELECT COALESCE(MAX(sort_order), 0) AS m FROM collections')?.m ?? 0;
  return run('INSERT INTO collections (name, description, sort_order) VALUES (?, ?, ?)', [name, description, sortOrder ?? max + 10]).id;
}

async function addImage(productId: number, img: RemoteImage, load: (img: RemoteImage) => Promise<Buffer>, sortOrder: number) {
  const buf = await load(img);
  const base = `${img.role}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const v = await processImage(buf, `products/${productId}`, base);
  run(
    `INSERT INTO product_images (product_id, role, original, large, thumb, swatch, print, width, height, source_url, sort_order)
     VALUES (:pid, :role, :original, :large, :thumb, :swatch, :print, :w, :h, :src, :so)`,
    { pid: productId, role: img.role, ...v, w: v.width, h: v.height, src: img.url, so: sortOrder },
  );
  return buf;
}

async function suggestColourFamily(productId: number) {
  const row = get<{ original: string; name: string }>(
    `SELECT original, (SELECT name FROM products WHERE id = product_id) AS name FROM product_images WHERE product_id = ? AND deleted = 0
     ORDER BY CASE role WHEN 'closeup' THEN 0 WHEN 'slab' THEN 1 ELSE 2 END, sort_order LIMIT 1`, [productId]);
  if (!row) return;
  const buf = await fs.readFile(path.join(config.uploadsDir, row.original));
  const c = await averageColour(buf);
  run(`UPDATE products SET colour_family = ? WHERE id = ? AND (colour_family IS NULL OR colour_family = '')`, [classifyColour(c.r, c.g, c.b, row.name), productId]);
}

/**
 * Import / update products.
 *  - New products are added with all their photos.
 *  - Existing website products with "sync" switched on get their website
 *    fields refreshed and any NEW photos added. Prices, HSN, availability,
 *    colour family and photos the admin added or removed are never touched.
 *  - Products whose sync is off are left exactly as they are.
 */
export async function importCatalogue(cat: RemoteCatalogue, load: (img: RemoteImage) => Promise<Buffer>): Promise<SyncReport> {
  const report: SyncReport = { added: [], updated: [], unchanged: [], skipped: [], missingOnWebsite: [], imagesAdded: 0, errors: [] };

  cat.collections.forEach((c, i) => upsertCollection(c.name, c.description, (i + 1) * 10));

  for (const [index, p] of cat.products.entries()) {
    try {
      const existing = get<Record<string, any>>('SELECT * FROM products WHERE source_slug = ?', [p.slug]);
      const collectionId = upsertCollection(p.collection, cat.collections.find((c) => c.name === p.collection)?.description ?? null);
      const fields = {
        name: p.name,
        code: p.code,
        collection_id: collectionId,
        description: p.description,
        vein: p.vein,
        grain: p.grain,
        finishes: JSON.stringify(p.finishes),
        thicknesses: JSON.stringify(p.thicknesses),
        slab_size: p.slabSize,
        applications: JSON.stringify(p.applications),
        visualizer_url: p.visualizerUrl,
        view360_url: p.view360Url,
        source_updated_at: p.updatedAt,
      };

      let productId: number;
      let changed = false;
      if (!existing) {
        productId = tx(() => run(
          `INSERT INTO products (name, code, collection_id, description, vein, grain, finishes, thicknesses, slab_size, applications,
             visualizer_url, view360_url, source, source_slug, source_updated_at, sort_order)
           VALUES (:name, :code, :collection_id, :description, :vein, :grain, :finishes, :thicknesses, :slab_size, :applications,
             :visualizer_url, :view360_url, 'website', :slug, :source_updated_at, :sort)`,
          { ...fields, slug: p.slug, sort: (index + 1) * 10 },
        ).id);
        report.added.push(p.name);
      } else {
        productId = existing.id;
        if (!existing.sync_enabled) { report.skipped.push(p.name); continue; }
        changed = Object.entries(fields).some(([k, v]) => (existing[k] ?? null) !== (v ?? null));
        if (changed) {
          run(
            `UPDATE products SET name=:name, code=:code, collection_id=:collection_id, description=:description, vein=:vein, grain=:grain,
               finishes=:finishes, thicknesses=:thicknesses, slab_size=COALESCE(:slab_size, slab_size), applications=:applications,
               visualizer_url=:visualizer_url, view360_url=:view360_url, source_updated_at=:source_updated_at, updated_at=datetime('now')
             WHERE id=:id`,
            { ...fields, id: productId },
          );
        }
      }

      // photos: add those we have never seen (an image the admin deleted is remembered and not re-added)
      const known = new Set(all<{ source_url: string }>('SELECT source_url FROM product_images WHERE product_id = ? AND source_url IS NOT NULL', [productId]).map((r) => r.source_url));
      let added = 0;
      for (const [i, img] of p.images.entries()) {
        if (known.has(img.url)) continue;
        await addImage(productId, img, load, (SLOT_ROLES.indexOf(img.role) + 1 || 9) * 10 + i);
        added++;
      }
      report.imagesAdded += added;
      if (existing) (changed || added ? report.updated : report.unchanged).push(p.name);
      await suggestColourFamily(productId);
    } catch (e) {
      report.errors.push(`${p.name}: ${(e as Error).message}`);
    }
  }

  const remoteSlugs = new Set(cat.products.map((p) => p.slug));
  for (const r of all<{ name: string; source_slug: string }>(`SELECT name, source_slug FROM products WHERE source = 'website' AND archived = 0`)) {
    if (!remoteSlugs.has(r.source_slug)) report.missingOnWebsite.push(r.name);
  }
  run(
    `INSERT INTO settings (key, value) VALUES ('last_sync', :v) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    { v: JSON.stringify({ at: new Date().toISOString(), source: cat.source, report: { ...report, added: report.added.length, updated: report.updated.length } }) },
  );
  return report;
}

/** Live sync from the website (admin button). */
export async function syncFromWebsite(): Promise<SyncReport> {
  const cat = await fetchRemoteCatalogue();
  return importCatalogue(cat, (img) => fetchBuffer(img.url));
}

/** First start: load the bundled snapshot in seed/catalogue (works offline). */
export async function seedCatalogueIfEmpty() {
  const n = get<{ n: number }>('SELECT COUNT(*) AS n FROM products')?.n ?? 0;
  if (n > 0) return;
  const file = path.join(config.seedDir, 'catalogue.json');
  let cat: RemoteCatalogue;
  try {
    cat = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    console.log('[catalogue] no bundled snapshot found — use Products → "Sync from website" to import');
    return;
  }
  console.log(`[catalogue] importing ${cat.products.length} Artizia products from bundled snapshot…`);
  const report = await importCatalogue(cat, async (img) => {
    if (img.file) return fs.readFile(path.join(config.seedDir, 'images', img.file));
    return fetchBuffer(img.url);
  });
  console.log(`[catalogue] ${report.added.length} products, ${report.imagesAdded} photos imported${report.errors.length ? `, ${report.errors.length} errors` : ''}`);
  for (const e of report.errors) console.warn('  ', e);
}

export function lastSync() {
  const row = get<{ value: string }>(`SELECT value FROM settings WHERE key = 'last_sync'`);
  return json<Record<string, unknown> | null>(row?.value, null);
}
