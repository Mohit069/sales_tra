import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAdmin, requireAuth } from '../auth';
import { all, get, json, run, tx } from '../db';
import { badRequest, idParam, notFound, parse } from '../http';
import { ProductSchema } from '../schemas';
import { processImage, COLOUR_FAMILIES } from '../services/images';
import { lastSync, syncFromWebsite } from '../services/catalogue';
import type { Product, ProductImage } from '../../shared/types';

export const catalogueRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 12 } });

const ROLE_ORDER = `CASE role WHEN 'slab' THEN 0 WHEN 'closeup' THEN 1 WHEN 'application' THEN 2 WHEN 'detail' THEN 3 ELSE 4 END`;

function rowToImage(r: Record<string, any>): ProductImage {
  return { id: r.id, role: r.role, original: r.original, large: r.large, thumb: r.thumb, swatch: r.swatch, print: r.print, width: r.width, height: r.height, sortOrder: r.sort_order };
}

function rowToProduct(r: Record<string, any>, images: ProductImage[]): Product {
  return {
    id: r.id,
    name: r.name,
    code: r.code,
    collectionId: r.collection_id,
    collection: r.collection_name ?? null,
    description: r.description,
    vein: r.vein,
    grain: r.grain,
    finishes: json(r.finishes, []),
    thicknesses: json(r.thicknesses, []),
    slabSize: r.slab_size,
    colourFamily: r.colour_family,
    applications: json(r.applications, []),
    hsnCode: r.hsn_code,
    defaultPrice: r.default_price,
    defaultUnit: r.default_unit,
    availability: r.availability,
    active: !!r.active,
    archived: !!r.archived,
    visualizerUrl: r.visualizer_url,
    view360Url: r.view360_url,
    source: r.source,
    sourceSlug: r.source_slug,
    syncEnabled: !!r.sync_enabled,
    sortOrder: r.sort_order,
    images,
    updatedAt: r.updated_at,
  };
}

const PRODUCT_SELECT = `SELECT p.*, c.name AS collection_name FROM products p LEFT JOIN collections c ON c.id = p.collection_id`;

export function loadProducts(where = '1=1', params: Record<string, unknown> = {}): Product[] {
  const rows = all(`${PRODUCT_SELECT} WHERE ${where} ORDER BY COALESCE(c.sort_order, 9999), p.sort_order, p.name`, params);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const imgs = all(`SELECT * FROM product_images WHERE deleted = 0 AND product_id IN (${ids.map(() => '?').join(',')}) ORDER BY ${ROLE_ORDER}, sort_order, id`, ids);
  const byProduct = new Map<number, ProductImage[]>();
  for (const i of imgs) {
    const list = byProduct.get(i.product_id) || [];
    list.push(rowToImage(i));
    byProduct.set(i.product_id, list);
  }
  return rows.map((r) => rowToProduct(r, byProduct.get(r.id) || []));
}

function loadProduct(id: number): Product {
  const p = loadProducts('p.id = :id', { id })[0];
  if (!p) throw notFound('Product not found');
  return p;
}

/* ---------------- collections ---------------- */

catalogueRouter.get('/collections', requireAuth, (_req, res) => {
  res.json(all(`SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.collection_id = c.id AND p.archived = 0) AS product_count
    FROM collections c ORDER BY sort_order, name`).map((c) => ({ id: c.id, name: c.name, description: c.description, sortOrder: c.sort_order, productCount: c.product_count })));
});

const CollectionSchema = z.object({ name: z.string().trim().min(1, 'Name is required').max(60), description: z.string().trim().max(500).optional().nullable(), sortOrder: z.coerce.number().int().optional() });

catalogueRouter.post('/collections', requireAdmin, (req, res) => {
  const c = parse(CollectionSchema, req.body);
  const max = get<{ m: number }>('SELECT COALESCE(MAX(sort_order),0) AS m FROM collections')!.m;
  const id = run('INSERT INTO collections (name, description, sort_order) VALUES (?, ?, ?)', [c.name, c.description || null, c.sortOrder ?? max + 10]).id;
  res.status(201).json({ id });
});

catalogueRouter.put('/collections/:id', requireAdmin, (req, res) => {
  const id = idParam(req);
  const c = parse(CollectionSchema, req.body);
  const r = run('UPDATE collections SET name = ?, description = ?, sort_order = COALESCE(?, sort_order) WHERE id = ?', [c.name, c.description || null, c.sortOrder ?? null, id]);
  if (!r.changes) throw notFound('Collection not found');
  res.json({ ok: true });
});

catalogueRouter.delete('/collections/:id', requireAdmin, (req, res) => {
  const id = idParam(req);
  const n = get<{ n: number }>('SELECT COUNT(*) AS n FROM products WHERE collection_id = ? AND archived = 0', [id])!.n;
  if (n) throw badRequest(`Move or archive the ${n} product${n === 1 ? '' : 's'} in this collection first`);
  run('DELETE FROM collections WHERE id = ?', [id]);
  res.json({ ok: true });
});

/* ---------------- products ---------------- */

catalogueRouter.get('/products', requireAuth, (req, res) => {
  const includeInactive = req.query.all === '1' && req.user!.role === 'admin';
  const where = includeInactive ? 'p.archived = 0' : 'p.archived = 0 AND p.active = 1';
  const archived = req.query.archived === '1' && req.user!.role === 'admin';
  res.json(loadProducts(archived ? 'p.archived = 1' : where));
});

catalogueRouter.get('/products/facets', requireAuth, (_req, res) => {
  const products = loadProducts('p.archived = 0 AND p.active = 1');
  const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter(Boolean) as string[])];
  const families = uniq(products.map((p) => p.colourFamily));
  res.json({
    colourFamilies: [...COLOUR_FAMILIES.filter((f) => families.includes(f)), ...families.filter((f) => !COLOUR_FAMILIES.includes(f))],
    finishes: uniq(products.flatMap((p) => p.finishes)).sort(),
    thicknesses: uniq(products.flatMap((p) => p.thicknesses)).sort((a, b) => parseFloat(a) - parseFloat(b)),
    allColourFamilies: COLOUR_FAMILIES,
  });
});

catalogueRouter.get('/products/popular', requireAuth, (_req, res) => {
  res.json(all(`SELECT product_id AS id, COUNT(*) AS n FROM document_items i JOIN documents d ON d.id = i.document_id
    WHERE product_id IS NOT NULL GROUP BY product_id ORDER BY n DESC LIMIT 12`));
});

catalogueRouter.get('/products/sync', requireAdmin, (_req, res) => {
  res.json({ lastSync: lastSync() });
});

catalogueRouter.post('/products/sync', requireAdmin, async (_req, res) => {
  const report = await syncFromWebsite();
  res.json({ report, lastSync: lastSync() });
});

catalogueRouter.get('/products/:id', requireAuth, (req, res) => {
  res.json(loadProduct(idParam(req)));
});

function writeProduct(id: number | null, p: z.infer<typeof ProductSchema>): number {
  const params = {
    name: p.name, code: p.code, collectionId: p.collectionId, description: p.description, vein: p.vein, grain: p.grain,
    finishes: JSON.stringify(p.finishes), thicknesses: JSON.stringify(p.thicknesses), slabSize: p.slabSize, colourFamily: p.colourFamily,
    applications: JSON.stringify(p.applications), hsn: p.hsnCode, price: p.defaultPrice, unit: p.defaultUnit, availability: p.availability,
    active: p.active, visualizer: p.visualizerUrl, view360: p.view360Url, sync: p.syncEnabled, sort: p.sortOrder,
  };
  if (id === null) {
    return run(
      `INSERT INTO products (name, code, collection_id, description, vein, grain, finishes, thicknesses, slab_size, colour_family, applications,
         hsn_code, default_price, default_unit, availability, active, visualizer_url, view360_url, source, sync_enabled, sort_order)
       VALUES (:name, :code, :collectionId, :description, :vein, :grain, :finishes, :thicknesses, :slabSize, :colourFamily, :applications,
         :hsn, :price, :unit, :availability, :active, :visualizer, :view360, 'manual', 0, :sort)`, params).id;
  }
  const r = run(
    `UPDATE products SET name=:name, code=:code, collection_id=:collectionId, description=:description, vein=:vein, grain=:grain,
       finishes=:finishes, thicknesses=:thicknesses, slab_size=:slabSize, colour_family=:colourFamily, applications=:applications,
       hsn_code=:hsn, default_price=:price, default_unit=:unit, availability=:availability, active=:active, visualizer_url=:visualizer,
       view360_url=:view360, sync_enabled=:sync, sort_order=:sort, updated_at=datetime('now')
     WHERE id=:id`, { ...params, id });
  if (!r.changes) throw notFound('Product not found');
  return id;
}

catalogueRouter.post('/products', requireAdmin, (req, res) => {
  const p = parse(ProductSchema, req.body);
  if (!p.sortOrder) p.sortOrder = (get<{ m: number }>('SELECT COALESCE(MAX(sort_order),0) AS m FROM products')!.m) + 10;
  res.status(201).json(loadProduct(writeProduct(null, p)));
});

catalogueRouter.put('/products/:id', requireAdmin, (req, res) => {
  const id = idParam(req);
  res.json(loadProduct(writeProduct(id, parse(ProductSchema, req.body))));
});

/** Archive (kept for history and existing documents) or restore. */
catalogueRouter.post('/products/:id/archive', requireAdmin, (req, res) => {
  const id = idParam(req);
  const archived = req.body?.archived !== false;
  const r = run(`UPDATE products SET archived = ?, updated_at = datetime('now') WHERE id = ?`, [archived, id]);
  if (!r.changes) throw notFound('Product not found');
  res.json({ ok: true });
});

/** Permanent delete — only when the product was never used on a document. */
catalogueRouter.delete('/products/:id', requireAdmin, (req, res) => {
  const id = idParam(req);
  const used = get<{ n: number }>('SELECT COUNT(*) AS n FROM document_items WHERE product_id = ?', [id])!.n;
  if (used) throw badRequest(`This product appears on ${used} document line${used === 1 ? '' : 's'} — archive it instead`);
  run('DELETE FROM products WHERE id = ?', [id]);
  res.json({ ok: true });
});

/* ---------------- product images ---------------- */

const ROLES = ['slab', 'closeup', 'application', 'detail', 'other'] as const;

catalogueRouter.post('/products/:id/images', requireAdmin, upload.array('files[]', 12), async (req, res) => {
  const id = idParam(req);
  loadProduct(id);
  const role = ROLES.includes(req.body?.role) ? req.body.role : 'other';
  const files = (req.files as Express.Multer.File[]) || [];
  if (!files.length) throw badRequest('Choose at least one image');
  for (const f of files) if (!/^image\/(jpe?g|png|webp|avif|tiff)$/.test(f.mimetype)) throw badRequest(`${f.originalname}: use JPG, PNG or WebP images`);
  const max = get<{ m: number }>('SELECT COALESCE(MAX(sort_order),0) AS m FROM product_images WHERE product_id = ?', [id])!.m;
  for (const [i, f] of files.entries()) {
    const v = await processImage(f.buffer, `products/${id}`, `${role}-${Date.now().toString(36)}${i}`);
    run(
      `INSERT INTO product_images (product_id, role, original, large, thumb, swatch, print, width, height, sort_order)
       VALUES (:pid, :role, :original, :large, :thumb, :swatch, :print, :w, :h, :so)`,
      { pid: id, role, ...v, w: v.width, h: v.height, so: max + 10 * (i + 1) },
    );
  }
  run(`UPDATE products SET updated_at = datetime('now') WHERE id = ?`, [id]);
  res.status(201).json(loadProduct(id));
});

catalogueRouter.put('/products/:id/images/:imageId', requireAdmin, (req, res) => {
  const id = idParam(req);
  const imageId = idParam(req, 'imageId');
  const b = parse(z.object({ role: z.enum(ROLES).optional(), sortOrder: z.coerce.number().int().optional() }), req.body);
  const r = run('UPDATE product_images SET role = COALESCE(?, role), sort_order = COALESCE(?, sort_order) WHERE id = ? AND product_id = ?', [b.role ?? null, b.sortOrder ?? null, imageId, id]);
  if (!r.changes) throw notFound('Image not found');
  res.json(loadProduct(id));
});

/** Images are hidden, never physically deleted: issued documents may still show them. */
catalogueRouter.delete('/products/:id/images/:imageId', requireAdmin, (req, res) => {
  const id = idParam(req);
  const imageId = idParam(req, 'imageId');
  const r = run('UPDATE product_images SET deleted = 1 WHERE id = ? AND product_id = ?', [imageId, id]);
  if (!r.changes) throw notFound('Image not found');
  res.json(loadProduct(id));
});

catalogueRouter.post('/products/reorder', requireAdmin, (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.number().int().positive()).max(1000) }), req.body);
  tx(() => ids.forEach((id, i) => run('UPDATE products SET sort_order = ? WHERE id = ?', [(i + 1) * 10, id])));
  res.json({ ok: true });
});
