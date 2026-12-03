/** Test fixtures shared by unit, API and browser tests (no JSON imports, so Playwright can load it). */
import { createEmptyForm } from '../../shared/defaults';
import type { FormData } from '../../shared/types';

/** A complete, valid submission: two pieces, a sink and a hob cutout, custom thickness, Ogee edge. */
export function validForm(): FormData {
  const f = createEmptyForm('IN');
  f.contact = {
    ...f.contact,
    fullName: 'Priya Sharma',
    company: 'Studio Lumen',
    role: 'interior-designer',
    mobile: { country: 'IN', number: '98765 43210' },
    whatsappSameAsMobile: true,
    email: 'priya@example.com',
    address: '12 Example Road, Bandra West',
    city: 'Mumbai',
    state: 'Maharashtra',
    country: 'IN',
    preferredContact: 'whatsapp',
  };
  f.project = {
    ...f.project,
    projectName: 'Sharma Residence — Kitchen',
    projectType: 'residential',
    applications: ['kitchen-countertop', 'kitchen-island'],
    stage: 'measured',
    installDate: '2026-12-15',
    pieceCount: '2',
    installationType: 'new',
  };
  f.surface = { ...f.surface, productName: 'Customer-entered colour name', finish: 'Polished if available', quantityUnit: 'unsure' };
  f.dimensions.unit = 'mm';
  f.dimensions.pieces = [
    { ...f.dimensions.pieces[0], id: 'pc_main', name: 'Main Kitchen Counter', length: { main: '3000', inches: '' }, width: { main: '600', inches: '' } },
    { id: 'pc_island', name: 'Kitchen Island', shape: 'rectangular', length: { main: '1800', inches: '' }, width: { main: '900', inches: '' }, quantity: '1', notes: '', drawingFiles: [] },
  ];
  f.cutouts = {
    noneRequired: false,
    selectedTypes: ['sink', 'hob'],
    items: [
      {
        id: 'ct_sink', type: 'sink', typeOther: '', pieceId: 'pc_main', quantity: '1', shape: 'rectangular',
        length: { main: '800', inches: '' }, width: { main: '450', inches: '' }, diameter: { main: '', inches: '' },
        reference: 'centre', x: { main: '900', inches: '' }, y: { main: '300', inches: '' }, notes: 'Undermount', drawingFiles: [],
      },
      {
        id: 'ct_hob', type: 'hob', typeOther: '', pieceId: 'pc_main', quantity: '1', shape: 'rectangular',
        length: { main: '560', inches: '' }, width: { main: '490', inches: '' }, diameter: { main: '', inches: '' },
        reference: 'front-left', x: { main: '2100', inches: '' }, y: { main: '55', inches: '' }, notes: '', drawingFiles: [],
      },
    ],
  };
  f.thickness = { choice: 'custom', customValue: '20', notes: '' };
  f.edge = { profileId: 'ogee', customRequirement: '', referenceFiles: [] };
  f.fabrication = { ...f.fabrication, backsplash: 'yes', backsplashHeight: { main: '100', inches: '' }, waterfall: 'no' };
  f.confirmAccuracy = true;
  return f;
}

/** 1×1 transparent PNG. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/** Minimal valid one-page PDF. */
export const TINY_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
  '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
  'latin1',
);

/** Starts like a JPEG. */
export const TINY_JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
