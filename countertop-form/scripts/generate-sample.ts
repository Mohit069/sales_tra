/**
 * Generates example outputs into docs/ so the team can see exactly what they receive:
 *   docs/sample-specification.pdf   — the PDF spec sheet (attached to emails, downloadable)
 *   docs/sample-email.html          — the notification email body
 *   docs/sample-submission.json     — the structured record (stored in the DB, sent to webhooks)
 * Uses fictional example data. Run: npm run sample:spec
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildSubmissionRecord, specSections } from '../shared/spec';
import { generateSpecPdf } from '../server/services/pdf';
import { renderEmailHtml } from '../server/services/specHtml';
import { EDGE_PROFILES, EMPTY_CATALOGUE, validForm } from '../tests/helpers';

const form = validForm();
form.contact.fullName = 'Sample Client';
form.contact.company = 'Example Design Studio';
form.contact.email = 'client@example.com';
form.contact.address = '12 Example Road';
form.surface.productName = '[Artizia product name as entered by the client]';
form.surface.finish = '';
form.cutouts.items.push({
  id: 'ct_tap', type: 'tap', typeOther: '', pieceId: 'pc_main', quantity: '1', shape: 'circular',
  length: { main: '', inches: '' }, width: { main: '', inches: '' }, diameter: { main: '35', inches: '' },
  reference: 'centre', x: { main: '900', inches: '' }, y: { main: '560', inches: '' }, notes: 'Behind the sink, centred', drawingFiles: [],
});
form.cutouts.selectedTypes.push('tap');
form.fabrication.drawingFiles = [{ id: 'f_plan', name: 'Kitchen layout.pdf', size: 482113, type: 'application/pdf' }];
form.fabrication.instructions = 'Please polish the island ends. Site access via service lift.';

const record = buildSubmissionRecord(form, {
  catalogue: EMPTY_CATALOGUE,
  edgeProfiles: EDGE_PROFILES,
  reference: 'ART-261102-7K3QF',
  submittedAt: '2026-11-02T10:15:00.000Z',
});
const timeZone = 'Asia/Kolkata';
const sections = specSections(record, { timeZone });
const out = path.resolve('docs');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'sample-submission.json'), JSON.stringify(record, null, 2));
fs.writeFileSync(path.join(out, 'sample-email.html'), renderEmailHtml(record, specSections(record, { timeZone }), { admin: 'https://<your-domain>/admin/submissions/ART-261102-7K3QF' }));
const pdf = await generateSpecPdf(record, sections, {
  timeZone,
  fonts: { regular: path.resolve('assets/fonts/OpenSans-Regular.ttf'), bold: path.resolve('assets/fonts/OpenSans-Bold.ttf') },
  logo: path.resolve('assets/artizia-logo.png'),
});
fs.writeFileSync(path.join(out, 'sample-specification.pdf'), pdf);
console.log(`Wrote docs/sample-specification.pdf (${pdf.length} bytes), docs/sample-email.html, docs/sample-submission.json`);
