/**
 * End-to-end workflow test against a running server.
 *   npx tsx tests/e2e-api.ts [http://localhost:3001] [admin-email] <admin-password>
 * Creates a test client and documents (prefixed "E2E") — run it on a test database.
 */
import assert from 'node:assert/strict';

const BASE = process.argv[2] || 'http://localhost:3001';
const EMAIL = process.argv[3] || process.env.ADMIN_EMAIL || 'admin@artizia.co.in';
const PASSWORD = process.argv[4] || process.env.ADMIN_PASSWORD || '';
if (!PASSWORD) {
  console.error('Give the admin password: npx tsx tests/e2e-api.ts <url> <admin-email> <admin-password>  (or set ADMIN_PASSWORD)');
  process.exit(1);
}
let cookie = '';

async function api(method: string, url: string, body?: unknown, expect = [200, 201]) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'artizia', Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  if (!expect.includes(res.status)) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(data).slice(0, 300)}`);
  return { status: res.status, data: data as any, headers: res.headers };
}

const step = (s: string) => console.log(`✔ ${s}`);

// --- security basics
await api('GET', '/api/products', undefined, [401]);
{
  const r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  assert.equal(r.status, 403, 'POST without the CSRF header must be blocked');
}
await api('POST', '/api/auth/login', { email: EMAIL, password: 'wrong-password' }, [401]);
step('auth required, CSRF header enforced, wrong password rejected');

const login = await api('POST', '/api/auth/login', { email: EMAIL, password: PASSWORD });
assert.equal(login.data.user.role, 'admin');
step('signed in as admin');

// --- catalogue
const products = (await api('GET', '/api/products')).data;
assert.ok(products.length >= 30, 'catalogue imported');
const withImages = products.filter((p: any) => p.images.some((i: any) => i.role === 'closeup') && p.images.some((i: any) => i.role === 'slab'));
assert.ok(withImages.length >= 30, 'slab + close-up photos present');
const facets = (await api('GET', '/api/products/facets')).data;
assert.ok(facets.colourFamilies.length >= 3);
step(`catalogue: ${products.length} products, ${withImages.length} with slab + close-up; families: ${facets.colourFamilies.join(', ')}`);

// --- clients
const settings = (await api('GET', '/api/settings')).data.settings;
const client = (await api('POST', '/api/clients', {
  name: 'E2E Studio Interiors Pvt Ltd', contactPerson: 'Ananya Rao', phone: '+91 98290 00000', email: 'projects@example.com',
  billingAddress: '12 MI Road\nJaipur 302001', shippingSame: true, gstin: '', state: 'Rajasthan', country: 'India', clientType: 'Architect',
})).data;
assert.equal(client.stateCode, '08', 'state code filled from state');
const outOfState = (await api('POST', '/api/clients', {
  name: 'E2E Mumbai Builders', phone: '+91 22 0000 0000', billingAddress: 'Lower Parel, Mumbai', shippingSame: false,
  shippingAddress: 'Site: Worli, Mumbai', stateCode: '27', clientType: 'Builder',
})).data;
assert.equal(outOfState.state, 'Maharashtra');
await api('POST', '/api/clients', { name: '' }, [400]);
step('clients created (state ↔ code auto-filled), validation works');

// --- proforma
const pick = (i: number) => withImages[i % withImages.length];
const item = (p: any, extra: any = {}) => ({
  productId: p.id, isCustom: false, name: p.name, code: p.code, collection: p.collection, imageId: null,
  size: p.slabSize, thickness: p.thicknesses[0] ?? null, finish: p.finishes[0] ?? null, hsnCode: null,
  quantity: 58.61, unit: 'sqft', slabs: 1, rate: 450, discountType: 'percent', discountValue: 0, taxRate: 18, note: null, ...extra,
});
const basePayload = {
  clientId: client.id, issueDate: '2026-11-27', validUntil: '2026-12-12', dueDate: null, reference: 'E2E Residence, C-Scheme',
  placeOfSupply: null, placeOfSupplyCode: null, taxMode: 'auto', currency: 'INR', additionalDiscountType: 'percent', additionalDiscountValue: 0,
  charges: [], advanceAmount: 0, roundOff: true, paymentTerms: '50% advance, balance before dispatch', deliveryTerms: 'Ex-factory Jaipur',
  notes: 'Slabs reserved for 15 days.', terms: '', internalNotes: 'INTERNAL: client negotiating hard — floor price 420', showShowcase: true, showBank: true, salespersonId: null,
};
const pi = (await api('POST', '/api/documents', {
  ...basePayload, type: 'proforma',
  items: [
    item(pick(0), { quantity: 117.22, slabs: 2, rate: 450 }),
    item(pick(1), { rate: 520, discountType: 'percent', discountValue: 10, note: 'Book-matched pair for the island' }),
    item(pick(2), { unit: 'slab', quantity: 3, slabs: null, rate: 26500, discountType: 'amount', discountValue: 1500 }),
    { ...item(pick(0)), productId: null, isCustom: true, name: 'Edge profiling — full bullnose', code: null, collection: null, size: null, thickness: null, finish: null, quantity: 24, unit: 'rft', slabs: null, rate: 180, taxRate: 18 },
  ],
  additionalDiscountType: 'amount', additionalDiscountValue: 2000,
  charges: [{ label: 'Freight & handling', amount: 3500, taxRate: 18 }],
  advanceAmount: 25000,
})).data;
assert.match(pi.number, /^PI\/26-27\/\d{4}$/);
assert.equal(pi.status, 'draft');
assert.equal(pi.treatment, 'intra');
assert.equal(pi.items[0].imageSwatch?.endsWith('swatch.jpg'), true, 'image path resolved server-side');
const t = pi.totals;
assert.equal(t.cgstTotal, t.sgstTotal);
assert.equal(Math.round((t.taxableTotal + t.taxTotal + t.roundOff) * 100), Math.round(t.grandTotal * 100));
assert.equal(t.balance, Math.round((t.grandTotal - 25000) * 100) / 100);
step(`PI ${pi.number} created — taxable ${t.taxableTotal}, CGST ${t.cgstTotal} + SGST ${t.sgstTotal}, grand ${t.grandTotal}, balance ${t.balance}`);

// image path injection is ignored
const tamper = (await api('PUT', `/api/documents/${pi.id}`, { ...basePayload, items: [{ ...item(pick(0)), imageSwatch: '../../server/index.ts' }] })).data;
assert.ok(!String(tamper.items[0].imageSwatch).includes('..'));
// restore full items
const pi2 = (await api('PUT', `/api/documents/${pi.id}`, {
  ...basePayload,
  items: Array.from({ length: 20 }, (_, i) => item(pick(i), { quantity: 58.61 * ((i % 3) + 1), slabs: (i % 3) + 1, rate: 400 + i * 15, note: i % 5 === 0 ? 'Polished edges, cut-to-size as per drawing' : null })),
  additionalDiscountType: 'percent', additionalDiscountValue: 3,
  charges: [{ label: 'Freight & handling', amount: 8500, taxRate: 18 }],
  advanceAmount: 50000,
})).data;
assert.equal(pi2.items.length, 20);
step('PI updated to 20 lines; browser-sent image paths ignored');

// inter-state treatment
const piInter = (await api('POST', '/api/documents', { ...basePayload, type: 'proforma', clientId: outOfState.id, items: [item(pick(3))] })).data;
assert.equal(piInter.treatment, 'inter');
assert.ok(piInter.totals.igstTotal > 0 && piInter.totals.cgstTotal === 0);
step(`inter-state PI ${piInter.number} uses IGST (${piInter.totals.igstTotal})`);

// --- PDF data (the PDF itself is drawn in the browser from this client-safe model)
const model = (await api('GET', `/api/documents/${pi.id}/render`)).data;
assert.equal(model.doc.items.length, 20);
assert.equal(model.doc.internalNotes, undefined, 'render model never carries internal notes');
assert.ok(model.showcase.length >= 3 && model.showcase.every((p: any) => p.slab && p.closeup), 'showcase photos for the PDF');
assert.ok(model.company.displayName && Array.isArray(model.units));
assert.ok(model.showcase.some((p: any) => /^https:\/\//.test(p.tileUrl || '')), 'live tile-view links for the QR codes');
const single = (await api('POST', '/api/documents', { ...basePayload, type: 'proforma', items: [item(pick(4))], notes: null })).data;
await api('GET', `/api/documents/${single.id}/render`);
step(`PDF model ready (20 lines, ${model.showcase.length} showcase surfaces), no internal notes`);

// --- status + share link + public view
await api('POST', `/api/documents/${pi.id}/status`, { status: 'sent' });
const link = (await api('POST', `/api/documents/${pi.id}/share`, { days: 30 })).data;
assert.ok(link.token.length >= 30);
const anon = cookie; cookie = '';
const pub = (await api('GET', `/api/public/${link.token}`)).data;
assert.equal(pub.doc.internalNotes, undefined, 'internal notes never leave the server publicly');
assert.ok(!JSON.stringify(pub).includes('INTERNAL: client negotiating'), 'no internal note text in public payload');
assert.equal(pub.doc.events, undefined);
await api('GET', `/api/public/notarealtokennotarealtoken`, undefined, [404]);
await api('GET', `/api/documents/${pi.id}`, undefined, [401]);
cookie = anon;
const afterView = (await api('GET', `/api/documents/${pi.id}`)).data;
assert.equal(afterView.status, 'viewed', 'Sent → Viewed when the client opens the link');
await api('DELETE', `/api/documents/${pi.id}/share/${link.id}`);
cookie = '';
await api('GET', `/api/public/${link.token}`, undefined, [404]);
cookie = anon;
step('share link: public view hides internal notes, marks Viewed, revocation works');

// --- conversion
await api('POST', `/api/documents/${pi.id}/convert`, {}, [409]); // not approved yet
const inv = (await api('POST', `/api/documents/${pi.id}/convert`, { markApproved: true }, [201])).data;
assert.equal(inv.type, 'invoice');
assert.equal(inv.status, 'draft');
assert.equal(inv.number, null);
assert.equal(inv.sourceDocument.id, pi.id);
assert.equal(inv.items.length, 20);
assert.equal(inv.totals.grandTotal, pi2.totals.grandTotal, 'totals preserved');
assert.equal(inv.items[7].imageSwatch, pi2.items[7].imageSwatch, 'images preserved');
assert.equal(inv.items[7].rate, pi2.items[7].rate, 'prices preserved');
assert.equal(inv.advanceAmount, 50000, 'advance carried over');
assert.equal(inv.paymentTerms, basePayload.paymentTerms);
const piAfter = (await api('GET', `/api/documents/${pi.id}`)).data;
assert.equal(piAfter.status, 'converted');
assert.equal(piAfter.items.length, 20, 'PI preserved');
assert.equal(piAfter.derivedDocuments[0].id, inv.id);
await api('PUT', `/api/documents/${pi.id}`, { ...basePayload, items: [item(pick(0))] }, [403]); // PI locked
await api('POST', `/api/documents/${pi.id}/convert`, {}, [409]); // no double conversion
step(`converted to Final Invoice draft #${inv.id}: items, images, prices, taxes, advance, terms preserved; PI locked`);

// final edits then issue
const invEdited = (await api('PUT', `/api/documents/${inv.id}`, {
  ...basePayload, ...inv, clientId: client.id, items: inv.items.map((i: any, k: number) => (k === 0 ? { ...i, quantity: 120 } : i)),
})).data;
assert.equal(invEdited.items[0].quantity, 120);
const issued = (await api('POST', `/api/documents/${inv.id}/issue`, { issueDate: '2026-11-28' })).data;
assert.match(issued.number, /^INV\/26-27\/\d{4}$/);
assert.equal(issued.status, 'partially_paid', 'advance counts as received');
step(`Final Invoice ${issued.number} issued (status ${issued.status})`);

// payments
const bal = issued.balanceDue;
const p1 = (await api('POST', `/api/documents/${inv.id}/payments`, { date: '2026-11-30', amount: 10000, method: 'UPI', reference: 'UTR123' })).data;
assert.equal(p1.status, 'partially_paid');
const p2 = (await api('POST', `/api/documents/${inv.id}/payments`, { date: '2026-12-02', amount: Math.round((bal - 10000) * 100) / 100, method: 'Bank Transfer (NEFT/RTGS/IMPS)' })).data;
assert.equal(p2.status, 'paid');
assert.equal(p2.balanceDue, 0);
const invModel = (await api('GET', `/api/documents/${inv.id}/render`)).data;
assert.equal(invModel.doc.number, issued.number);
step('payments recorded → Paid, balance 0');

// --- lists, dashboard, reports, search
const list = (await api('GET', '/api/documents?type=proforma&status=converted')).data;
assert.ok(list.rows.some((r: any) => r.id === pi.id && r.convertedTo?.id === inv.id));
const dash = (await api('GET', '/api/dashboard?period=all')).data;
assert.ok(dash.kpis.proformas >= 3 && dash.topProducts.length > 0);
for (const r of ['products-quoted', 'products-ordered', 'client-sales', 'monthly', 'pending', 'converted', 'outstanding', 'salespeople']) {
  await api('GET', `/api/reports/${r}?from=2026-04-01&to=2027-03-31`);
}
const csv = await api('GET', '/api/reports/client-sales.csv');
assert.ok((csv.data as Buffer).toString('utf8').includes('E2E Studio Interiors'));
const search = (await api('GET', `/api/search?q=${encodeURIComponent('E2E')}`)).data;
assert.ok(search.documents.length && search.clients.length);
const client360 = (await api('GET', `/api/clients/${client.id}`)).data;
assert.ok(client360.products.length >= 3 && client360.stats.invoiced > 0);
step('lists, dashboard, 8 reports + CSV, global search, client history all respond');

// --- duplicate + delete rules
const dup = (await api('POST', `/api/documents/${pi.id}/duplicate`)).data;
assert.equal(dup.status, 'draft');
assert.notEqual(dup.number, pi.number);
await api('DELETE', `/api/documents/${inv.id}`, undefined, [403]); // issued invoice can't be deleted
await api('DELETE', `/api/documents/${dup.id}`);
step('duplicate as new PI; issued invoices cannot be deleted');

// --- roles: a salesperson can sell but not administer
const salesEmail = `e2e.sales.${Date.now()}@example.com`;
await api('POST', '/api/users', { name: 'E2E Salesperson', email: salesEmail, phone: '+91 98290 54321', role: 'sales', active: true, password: 'Temp1234x' }, [201]);
const adminCookie = cookie; cookie = '';
await api('POST', '/api/auth/login', { email: salesEmail, password: 'Temp1234x' });
await api('GET', '/api/products', undefined, [403]); // must change the temporary password first
await api('POST', '/api/auth/password', { current: 'Temp1234x', next: 'weak' }, [400]);
await api('POST', '/api/auth/password', { current: 'Temp1234x', next: 'NewPass5678' });
await api('POST', '/api/auth/login', { email: salesEmail, password: 'NewPass5678' });
await api('GET', '/api/products');
const salesPi = (await api('POST', '/api/documents', { ...basePayload, type: 'proforma', items: [item(pick(5))] })).data;
assert.equal(salesPi.salesperson, 'E2E Salesperson');
await api('PUT', '/api/settings', { company: { displayName: 'Hacked' } }, [403]);
await api('POST', '/api/products', { name: 'Nope' }, [403]);
await api('GET', '/api/backup/database', undefined, [403]);
await api('POST', '/api/products/sync', {}, [403]);
await api('POST', '/api/users', { name: 'x', email: 'x@example.com', role: 'admin', password: 'Abcdefg123' }, [403]);
cookie = adminCookie;
step('salesperson: forced password change, can quote, cannot change settings/products/users/backups');

// --- client page request with reference + salesperson → staff inbox → Proforma
const portal = (await api('GET', '/api/portal/catalogue')).data;
assert.ok('address' in portal.company && 'legalName' in portal.company, 'company address for the request PDF');
const withTile = portal.products.find((p: any) => p.visualizerUrl);
const enqBody = {
  name: 'E2E Portal Client', phone: '+91 98290 12345', city: 'Jaipur', reference: 'E2E Ref — Sharma residence',
  salespersonName: 'Field Sales Name', salespersonPhone: '98290 54321', items: [{ productId: withTile.id, thickness: withTile.thicknesses[0], slabs: 3 }],
};
const savedCookie = cookie; cookie = '';
await api('POST', '/api/portal/enquiries', { ...enqBody, salespersonPhone: '123' }, [400]);
await api('POST', '/api/portal/enquiries', { ...enqBody, salespersonPhone: '' }, [400]); // a salesperson name needs their number
const enq = (await api('POST', '/api/portal/enquiries', enqBody, [201])).data;
cookie = savedCookie;
const inbox = (await api('GET', `/api/enquiries?q=${encodeURIComponent('Sharma residence')}`)).data;
const row = inbox.find((e: any) => e.ref === enq.ref);
assert.ok(row, 'request found by its reference');
assert.equal(row.reference, enqBody.reference);
assert.equal(row.salespersonName, 'Field Sales Name');
assert.equal(row.salespersonPhone, '98290 54321');
assert.equal(row.items[0].tileUrl, withTile.visualizerUrl, 'request line carries the live tile-view link');
assert.equal(row.items[0].size, withTile.slabSize);
const conv = (await api('POST', `/api/enquiries/${row.id}/convert`, undefined, [201])).data;
const piFromReq = (await api('GET', `/api/documents/${conv.documentId}`)).data;
assert.ok(piFromReq.reference.startsWith(enqBody.reference) && piFromReq.reference.includes(enq.ref), 'reference carried to the Proforma');
assert.equal(piFromReq.salesperson, 'E2E Salesperson', 'salesperson matched to their staff account by mobile number');
assert.ok(piFromReq.internalNotes.includes('98290 54321'), 'salesperson contact kept in internal notes');
step(`client request ${enq.ref} with reference + salesperson → Proforma ${piFromReq.number}`);

// --- backup
const bk = await api('GET', '/api/backup/database');
assert.ok((bk.data as Buffer).subarray(0, 15).toString().startsWith('SQLite format 3'));
step('database backup downloads');

console.log('\nAll end-to-end checks passed.');
