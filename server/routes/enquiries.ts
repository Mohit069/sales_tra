import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth';
import { all, get, json, run, tx } from '../db';
import { HttpError, badRequest, conflict, idParam, notFound, parse } from '../http';
import { loadProducts } from './catalogue';
import { createDocument, logEvent } from '../services/documents';
import { getSettings } from '../services/settings';
import { addDaysISO, todayISO } from '../../shared/format';
import { stateByCode, stateByName } from '../../shared/states';
import { round, slabArea } from '../../shared/units';
import { tileLink } from '../../shared/qr';
import type { DocPayloadInput } from '../schemas';

/* =====================================================================
   Public client page — no sign-in. Clients browse the catalogue, pick
   surfaces and send their details. Only client-safe fields are exposed
   (no prices, no internal flags, no other clients' data).
   ===================================================================== */

export const portalRouter = Router();
export const enquiriesRouter = Router();

export interface EnquiryItem {
  productId: number;
  name: string;
  code: string | null;
  collection: string | null;
  thickness: string | null;
  finish: string | null;
  slabs: number | null;
  image: string | null;
}

portalRouter.get('/portal/catalogue', (_req, res) => {
  const s = getSettings();
  const products = loadProducts('p.archived = 0 AND p.active = 1').map((p) => ({
    id: p.id, name: p.name, code: p.code, collection: p.collection, colourFamily: p.colourFamily, description: p.description,
    vein: p.vein, finishes: p.finishes, thicknesses: p.thicknesses, slabSize: p.slabSize, availability: p.availability,
    applications: p.applications, visualizerUrl: p.visualizerUrl, view360Url: p.view360Url,
    images: p.images.map((i) => ({ id: i.id, role: i.role, large: i.large, thumb: i.thumb, swatch: i.swatch, original: i.original })),
  }));
  const collections = all(`SELECT c.name, c.description FROM collections c
    WHERE EXISTS (SELECT 1 FROM products p WHERE p.collection_id = c.id AND p.archived = 0 AND p.active = 1) ORDER BY c.sort_order, c.name`);
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    company: {
      displayName: s.company.displayName, tagline: s.company.tagline, legalName: s.company.legalName, address: s.company.address,
      phone: s.company.phone, whatsapp: s.company.whatsapp, email: s.company.email, website: s.company.website, logo: s.company.logo,
    },
    collections,
    products,
  });
});

/* simple per-IP limit for the public form */
const hits = new Map<string, number[]>();
function limit(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  if (recent.length >= 6) throw new HttpError(429, 'Too many requests from this device. Please call or WhatsApp us instead.');
  recent.push(now);
  hits.set(ip, recent);
}

const EnquirySchema = z.object({
  name: z.string().trim().min(2, 'Please enter your name').max(120),
  phone: z.string().trim().max(30).refine((v) => v.replace(/\D/g, '').length >= 10, 'Please enter a valid mobile number'),
  email: z.string().trim().max(160).optional().nullable().transform((v) => v || null)
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'E-mail address looks wrong'),
  company: z.string().trim().max(160).optional().nullable().transform((v) => v || null),
  city: z.string().trim().max(80).optional().nullable().transform((v) => v || null),
  state: z.string().trim().max(80).optional().nullable().transform((v) => v || null),
  clientType: z.string().trim().max(60).optional().nullable().transform((v) => v || null),
  message: z.string().trim().max(2000).optional().nullable().transform((v) => v || null),
  reference: z.string().trim().max(160).optional().nullable().transform((v) => v || null),
  salespersonName: z.string().trim().max(120).optional().nullable().transform((v) => v || null),
  salespersonPhone: z.string().trim().max(30).optional().nullable().transform((v) => v || null)
    .refine((v) => !v || v.replace(/\D/g, '').length >= 10, 'Salesperson contact number looks incomplete'),
  website: z.string().optional(), // honeypot — real people never fill this
  items: z.array(z.object({
    productId: z.number().int().positive(),
    thickness: z.string().trim().max(20).optional().nullable(),
    slabs: z.number().min(0).max(10000).optional().nullable(),
  })).max(40).default([]), // may be empty: the client can send their details first and let the team suggest surfaces
});

portalRouter.post('/portal/enquiries', (req, res) => {
  const body = parse(EnquirySchema, req.body);
  // a salesperson needs both a name and a number, so the client's follow-ups can go to them
  if (body.salespersonName && !body.salespersonPhone) throw badRequest('Please enter the salesperson’s contact number');
  if (body.salespersonPhone && (!body.salespersonName || body.salespersonName.length < 2)) throw badRequest('Please enter the salesperson’s name');
  if (body.website) { res.status(201).json({ ref: 'ENQ-0000' }); return; } // silently drop bots
  limit(req.ip || 'unknown');
  const items: EnquiryItem[] = body.items.map((it) => {
    const p = loadProducts('p.id = :id AND p.archived = 0', { id: it.productId })[0];
    if (!p) throw badRequest('One of the selected surfaces is no longer available — please refresh the page');
    const img = p.images.find((i) => i.role === 'closeup') ?? p.images[0];
    return {
      productId: p.id, name: p.name, code: p.code, collection: p.collection,
      thickness: it.thickness && p.thicknesses.includes(it.thickness) ? it.thickness : p.thicknesses[0] ?? null,
      finish: p.finishes[0] ?? null, slabs: it.slabs ? round(it.slabs, 2) : null, image: img?.swatch ?? null,
    };
  });
  const st = stateByName(body.state);
  const ref = tx(() => {
    const seq = get<{ value: number }>(`INSERT INTO counters (key, value) VALUES ('enquiry', 1) ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value`)!.value;
    const r = `ENQ-${String(seq).padStart(4, '0')}`;
    run(
      `INSERT INTO enquiries (ref, name, phone, email, company, city, state, state_code, client_type, message, reference, salesperson_name, salesperson_phone, items, user_agent)
       VALUES (:ref, :name, :phone, :email, :company, :city, :state, :code, :type, :message, :reference, :spName, :spPhone, :items, :ua)`,
      {
        ref: r, ...body, state: st?.name ?? body.state, code: st?.code ?? null, type: body.clientType, spName: body.salespersonName, spPhone: body.salespersonPhone,
        items: JSON.stringify(items), ua: (req.get('user-agent') || '').slice(0, 250),
      },
    );
    return r;
  });
  res.status(201).json({ ref });
});

/* =====================================================================
   Staff side (sign-in required)
   ===================================================================== */

/** Slab size and live tile-view link of every product, to complete request lines (they keep only what the client chose). */
function productExtras() {
  const out = new Map<number, { size: string | null; tileUrl: string | null }>();
  for (const p of all<Record<string, any>>('SELECT id, slab_size, visualizer_url, view360_url FROM products')) {
    out.set(p.id, { size: p.slab_size ?? null, tileUrl: tileLink({ visualizerUrl: p.visualizer_url, view360Url: p.view360_url }) });
  }
  return out;
}

function rowToEnquiry(r: Record<string, any>, extras = productExtras()) {
  return {
    id: r.id, ref: r.ref, name: r.name, phone: r.phone, email: r.email, company: r.company, city: r.city, state: r.state,
    clientType: r.client_type, message: r.message, reference: r.reference ?? null, salespersonName: r.salesperson_name ?? null, salespersonPhone: r.salesperson_phone ?? null,
    items: json<EnquiryItem[]>(r.items, []).map((it) => ({ ...it, size: extras.get(it.productId)?.size ?? null, tileUrl: extras.get(it.productId)?.tileUrl ?? null })),
    status: r.status,
    clientId: r.client_id, documentId: r.document_id, documentNumber: r.document_number ?? null, handledBy: r.handled_by_name ?? null,
    staffNote: r.staff_note, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

const SELECT = `SELECT e.*, d.number AS document_number, u.name AS handled_by_name FROM enquiries e
  LEFT JOIN documents d ON d.id = e.document_id LEFT JOIN users u ON u.id = e.handled_by`;

enquiriesRouter.get('/enquiries/count', requireAuth, (_req, res) => {
  res.json({ new: get<{ n: number }>(`SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new'`)!.n });
});

enquiriesRouter.get('/enquiries', requireAuth, (req, res) => {
  const status = String(req.query.status || '');
  const q = String(req.query.q || '').trim();
  const where: string[] = ['1=1'];
  const p: Record<string, unknown> = {};
  if (status && status !== 'all') { where.push('e.status = :status'); p.status = status; }
  if (q) {
    where.push('(e.name LIKE :q OR e.phone LIKE :q OR e.company LIKE :q OR e.ref LIKE :q OR e.city LIKE :q OR e.items LIKE :q OR e.reference LIKE :q OR e.salesperson_name LIKE :q)');
    p.q = `%${q}%`;
  }
  const extras = productExtras();
  res.json(all(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY e.id DESC LIMIT 500`, p).map((r) => rowToEnquiry(r, extras)));
});

enquiriesRouter.post('/enquiries/:id/status', requireAuth, (req, res) => {
  const id = idParam(req);
  const { status, note } = parse(z.object({ status: z.enum(['new', 'contacted', 'quoted', 'closed']), note: z.string().max(1000).optional().nullable() }), req.body);
  const r = run(`UPDATE enquiries SET status = ?, staff_note = COALESCE(?, staff_note), handled_by = ?, updated_at = datetime('now') WHERE id = ?`, [status, note ?? null, req.user!.id, id]);
  if (!r.changes) throw notFound('Enquiry not found');
  res.json(rowToEnquiry(get(`${SELECT} WHERE e.id = ?`, [id])!));
});

/** Turn a client's request into a client record + Proforma Invoice draft in one click. */
enquiriesRouter.post('/enquiries/:id/convert', requireAuth, (req, res) => {
  const id = idParam(req);
  const user = req.user!;
  const docId = tx(() => {
    const e = get<Record<string, any>>('SELECT * FROM enquiries WHERE id = ?', [id]);
    if (!e) throw notFound('Enquiry not found');
    if (e.document_id && get('SELECT 1 FROM documents WHERE id = ?', [e.document_id])) throw conflict('A Proforma Invoice already exists for this request', { documentId: e.document_id });

    // find the client by mobile number, or create them
    let clientId: number | null = e.client_id;
    if (!clientId) {
      const digits = String(e.phone).replace(/\D/g, '').slice(-10);
      const match = all<{ id: number; phone: string }>(`SELECT id, phone FROM clients WHERE archived = 0 AND phone IS NOT NULL`).find((c) => c.phone.replace(/\D/g, '').slice(-10) === digits);
      clientId = match?.id ?? run(
        `INSERT INTO clients (name, contact_person, phone, email, billing_address, shipping_same, state, state_code, country, client_type, notes, created_by)
         VALUES (:name, :contact, :phone, :email, :addr, 1, :state, :code, 'India', :type, :notes, :uid)`,
        {
          name: e.company || e.name, contact: e.company ? e.name : null, phone: e.phone, email: e.email, addr: e.city,
          state: e.state ?? null, code: e.state_code ?? (e.state ? stateByName(e.state)?.code ?? null : null),
          type: e.client_type, notes: [`From online request ${e.ref}${e.message ? `: ${e.message}` : ''}`, e.reference ? `Reference: ${e.reference}` : null].filter(Boolean).join('\n'), uid: user.id,
        },
      ).id;
    }

    const s = getSettings();
    const items = json<EnquiryItem[]>(e.items, []).map((it) => {
      const p = loadProducts('p.id = :id', { id: it.productId })[0];
      const unit = p?.defaultUnit || s.defaults.unit || 'sqft';
      const area = slabArea(p?.slabSize, unit);
      const slabs = it.slabs || 1;
      return {
        productId: p ? p.id : null, isCustom: !p, name: it.name, code: it.code, collection: it.collection, imageId: null,
        size: p?.slabSize ?? null, thickness: it.thickness, finish: it.finish, hsnCode: p?.hsnCode || s.tax.defaultHsn || null,
        quantity: area ? round(slabs * area, 2) : slabs, unit: area ? unit : 'slab', slabs: area ? slabs : null,
        rate: p?.defaultPrice ?? 0, discountType: 'percent' as const, discountValue: 0, taxRate: s.tax.defaultRate, note: null,
      };
    });
    if (!items.length) {
      // the client sent only their details: start the PI with one editable line so it can be saved
      items.push({
        productId: null, isCustom: true, name: 'Surface to be selected', code: null, collection: null, imageId: null, size: null, thickness: null,
        finish: null, hsnCode: s.tax.defaultHsn || null, quantity: 0, unit: s.defaults.unit || 'sqft', slabs: null, rate: 0,
        discountType: 'percent', discountValue: 0, taxRate: s.tax.defaultRate, note: null,
      });
    }
    const today = todayISO();
    // the salesperson on the request, if they have a staff account (same mobile, else same name); otherwise whoever converts it
    const spName = String(e.salesperson_name || '').trim().toLowerCase();
    const spDigits = String(e.salesperson_phone || '').replace(/\D/g, '').slice(-10);
    const staff = all<{ id: number; name: string; phone: string | null }>('SELECT id, name, phone FROM users WHERE active = 1');
    const sp = (spDigits.length === 10 ? staff.find((u) => String(u.phone || '').replace(/\D/g, '').slice(-10) === spDigits) : undefined)
      ?? (spName ? staff.find((u) => u.name.trim().toLowerCase() === spName) : undefined);
    const internal = [
      e.message ? `Client’s message: ${e.message}` : null,
      e.salesperson_name || e.salesperson_phone ? `Salesperson on the request: ${[e.salesperson_name, e.salesperson_phone].filter(Boolean).join(' · ')}` : null,
    ].filter(Boolean).join('\n');
    const payload: DocPayloadInput = {
      clientId, issueDate: today, validUntil: addDaysISO(today, s.defaults.proformaValidityDays || 15), dueDate: null,
      reference: [e.reference, `Online request ${e.ref}`, e.city].filter(Boolean).join(' · ').slice(0, 200),
      placeOfSupply: null, placeOfSupplyCode: null, taxMode: 'auto', currency: s.defaults.currency || 'INR',
      additionalDiscountType: 'percent', additionalDiscountValue: 0, charges: [], advanceAmount: 0, roundOff: s.tax.roundOff,
      paymentTerms: s.defaults.paymentTerms || null, deliveryTerms: s.defaults.deliveryTerms || null, notes: s.defaults.proformaNotes || null,
      terms: s.defaults.proformaTerms || null, internalNotes: internal || null,
      showShowcase: s.defaults.showShowcase, showBank: s.defaults.showBank, salespersonId: sp?.id ?? user.id, items,
    };
    const newId = createDocument('proforma', payload, user);
    logEvent(newId, 'created', `Created from online request ${e.ref}`, user.id);
    run(`UPDATE enquiries SET status = 'quoted', client_id = ?, document_id = ?, handled_by = ?, updated_at = datetime('now') WHERE id = ?`, [clientId, newId, user.id, id]);
    return newId;
  });
  res.status(201).json({ documentId: docId });
});

export { stateByCode };
