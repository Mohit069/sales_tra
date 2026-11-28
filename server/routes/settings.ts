import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAdmin, requireAuth } from '../auth';
import { badRequest, parse } from '../http';
import { getSettings, saveSettings } from '../services/settings';
import { processBrandImage } from '../services/images';
import { peekNextNumber, setNextNumber } from '../services/documents';
import { mergeSettings } from '../../shared/defaults';
import type { Settings } from '../../shared/types';

export const settingsRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

settingsRouter.get('/settings', requireAuth, (_req, res) => {
  res.json({ settings: getSettings(), numbering: { proforma: peekNextNumber('proforma'), invoice: peekNextNumber('invoice') } });
});

const TaxRate = z.object({ label: z.string().trim().min(1).max(40), rate: z.coerce.number().min(0).max(100) });
const Unit = z.object({ key: z.string().trim().min(1).max(20), label: z.string().trim().min(1).max(30) });

settingsRouter.put('/settings', requireAdmin, (req, res) => {
  const body = req.body as Partial<Settings>;
  const current = getSettings();
  const next = mergeSettings({
    company: { ...current.company, ...(body.company || {}), logo: current.company.logo, signature: current.company.signature },
    bank: { ...current.bank, ...(body.bank || {}) },
    numbering: { ...current.numbering, ...(body.numbering || {}) },
    tax: { ...current.tax, ...(body.tax || {}) },
    defaults: { ...current.defaults, ...(body.defaults || {}) },
    units: body.units || current.units,
  });
  parse(z.array(TaxRate).min(1, 'Keep at least one tax rate'), next.tax.rates);
  parse(z.array(Unit).min(1, 'Keep at least one unit'), next.units);
  if (!/\{SEQ\}/i.test(next.numbering.proformaFormat) || !/\{SEQ\}/i.test(next.numbering.invoiceFormat)) {
    throw badRequest('Number formats must contain {SEQ}');
  }
  if (!['fy', 'year', 'never'].includes(next.numbering.reset)) throw badRequest('Invalid numbering reset option');
  next.numbering.padding = Math.max(1, Math.min(8, Math.round(Number(next.numbering.padding) || 4)));
  next.defaults.proformaValidityDays = Math.max(0, Math.round(Number(next.defaults.proformaValidityDays) || 0));
  next.defaults.invoiceDueDays = Math.max(0, Math.round(Number(next.defaults.invoiceDueDays) || 0));
  next.defaults.shareLinkDays = Math.max(0, Math.round(Number(next.defaults.shareLinkDays) || 0));
  next.tax.defaultRate = Number(next.tax.defaultRate) || 0;
  next.company.gstin = (next.company.gstin || '').toUpperCase().replace(/\s/g, '');
  res.json({ settings: saveSettings(next) });
});

settingsRouter.post('/settings/numbering', requireAdmin, (req, res) => {
  const { type, next } = parse(z.object({ type: z.enum(['proforma', 'invoice']), next: z.coerce.number().int().min(1) }), req.body);
  res.json(setNextNumber(type, next));
});

settingsRouter.post('/settings/brand/:kind', requireAdmin, upload.single('file'), async (req, res) => {
  const kind = req.params.kind;
  if (kind !== 'logo' && kind !== 'signature') throw badRequest('Unknown image type');
  const s = getSettings();
  if (req.body?.remove === '1') {
    s.company[kind] = null;
  } else {
    if (!req.file) throw badRequest('Choose an image file');
    if (!/^image\/(png|jpe?g|webp)$/.test(req.file.mimetype)) throw badRequest('Use a PNG, JPG or WebP image');
    s.company[kind] = await processBrandImage(req.file.buffer, kind);
  }
  res.json({ settings: saveSettings(s) });
});
