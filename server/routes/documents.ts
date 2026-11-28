import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth';
import { config } from '../config';
import { badRequest, idParam, parse } from '../http';
import { DocPayloadSchema, PaymentSchema } from '../schemas';
import {
  addPayment, buildRenderModel, convertToInvoice, createDocument, createShareLink, deleteDocument, deletePayment, documentIdForToken,
  duplicateDocument, issueInvoice, listDocuments, loadDocument, revokeShareLink, setStatus, shareUrl, updateDocument,
} from '../services/documents';
import { getSettings } from '../services/settings';
import { pdfFileName, renderPdf } from '../pdf/render';

export const documentsRouter = Router();
export const publicRouter = Router();

export const originOf = (req: Request) => config.publicUrl || `${req.protocol}://${req.get('host')}`;

documentsRouter.get('/documents', requireAuth, (req, res) => {
  const q = req.query;
  const type = q.type === 'proforma' || q.type === 'invoice' ? q.type : undefined;
  res.json(listDocuments({
    type,
    status: typeof q.status === 'string' ? q.status : undefined,
    q: typeof q.q === 'string' ? q.q : undefined,
    clientId: q.client ? Number(q.client) : undefined,
    salespersonId: q.salesperson ? Number(q.salesperson) : undefined,
    from: typeof q.from === 'string' && q.from ? q.from : undefined,
    to: typeof q.to === 'string' && q.to ? q.to : undefined,
    limit: q.limit ? Number(q.limit) : 100,
    offset: q.offset ? Number(q.offset) : 0,
  }));
});

documentsRouter.post('/documents', requireAuth, (req, res) => {
  const type = req.body?.type === 'invoice' ? 'invoice' : 'proforma';
  const id = createDocument(type, parse(DocPayloadSchema, req.body), req.user!);
  res.status(201).json(loadDocument(id, req.user, originOf(req)));
});

documentsRouter.get('/documents/:id', requireAuth, (req, res) => {
  res.json(loadDocument(idParam(req), req.user, originOf(req)));
});

documentsRouter.put('/documents/:id', requireAuth, (req, res) => {
  const id = idParam(req);
  updateDocument(id, parse(DocPayloadSchema, req.body), req.user!);
  res.json(loadDocument(id, req.user, originOf(req)));
});

documentsRouter.delete('/documents/:id', requireAuth, (req, res) => {
  deleteDocument(idParam(req), req.user!);
  res.json({ ok: true });
});

documentsRouter.post('/documents/:id/status', requireAuth, (req, res) => {
  const id = idParam(req);
  const { status, note } = parse(z.object({ status: z.string().min(1), note: z.string().max(300).optional().nullable() }), req.body);
  setStatus(id, status, req.user!, note);
  res.json(loadDocument(id, req.user, originOf(req)));
});

documentsRouter.post('/documents/:id/convert', requireAuth, (req, res) => {
  const invoiceId = convertToInvoice(idParam(req), req.user!, { markApproved: req.body?.markApproved === true });
  res.status(201).json(loadDocument(invoiceId, req.user, originOf(req)));
});

documentsRouter.post('/documents/:id/issue', requireAuth, (req, res) => {
  const id = idParam(req);
  const date = typeof req.body?.issueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.issueDate) ? req.body.issueDate : null;
  issueInvoice(id, req.user!, date);
  res.json(loadDocument(id, req.user, originOf(req)));
});

documentsRouter.post('/documents/:id/duplicate', requireAuth, (req, res) => {
  const newId = duplicateDocument(idParam(req), req.user!);
  res.status(201).json(loadDocument(newId, req.user, originOf(req)));
});

documentsRouter.post('/documents/:id/payments', requireAuth, (req, res) => {
  const id = idParam(req);
  addPayment(id, parse(PaymentSchema, req.body), req.user!);
  res.status(201).json(loadDocument(id, req.user, originOf(req)));
});

documentsRouter.delete('/documents/:id/payments/:paymentId', requireAuth, (req, res) => {
  const id = idParam(req);
  deletePayment(id, idParam(req, 'paymentId'), req.user!);
  res.json(loadDocument(id, req.user, originOf(req)));
});

documentsRouter.post('/documents/:id/share', requireAuth, (req, res) => {
  const id = idParam(req);
  const raw = req.body?.days;
  const days = raw === null || raw === 0 ? null : Number(raw ?? getSettings().defaults.shareLinkDays) || null;
  const link = createShareLink(id, req.user!, days);
  res.status(201).json({ ...link, url: shareUrl(link.token, originOf(req)) });
});

documentsRouter.delete('/documents/:id/share/:linkId', requireAuth, (req, res) => {
  const id = idParam(req);
  revokeShareLink(id, idParam(req, 'linkId'), req.user!);
  res.json(loadDocument(id, req.user, originOf(req)));
});

documentsRouter.get('/documents/:id/render', requireAuth, (req, res) => {
  res.json(buildRenderModel(loadDocument(idParam(req), req.user)));
});

documentsRouter.get('/documents/:id/pdf', requireAuth, async (req, res) => {
  const model = buildRenderModel(loadDocument(idParam(req), req.user));
  const pdf = await renderPdf(model);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${pdfFileName(model)}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
});

/* ---------------- public client view (secure share links) ---------------- */

publicRouter.get('/public/:token', (req, res) => {
  const id = documentIdForToken(String(req.params.token), true);
  const model = buildRenderModel(loadDocument(id));
  if (model.doc.type === 'invoice' && model.doc.status === 'draft') throw badRequest('This document is not ready yet');
  res.setHeader('Cache-Control', 'no-store');
  res.json(model);
});

publicRouter.get('/public/:token/pdf', async (req, res) => {
  const id = documentIdForToken(String(req.params.token), false);
  const model = buildRenderModel(loadDocument(id));
  const pdf = await renderPdf(model);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${pdfFileName(model)}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.send(pdf);
});
