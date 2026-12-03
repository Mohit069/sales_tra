import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { activeProducts, enabledEdgeProfiles } from '../../shared/catalogue';
import { collectFileRefs } from '../../shared/files';
import { submissionPayloadSchema } from '../../shared/schema';
import { buildSubmissionRecord, pieceLabel, specSections } from '../../shared/spec';
import type { PublicConfig } from '../../shared/types';
import { validateForm } from '../../shared/validation';
import type { AppConfig } from '../config';
import type { SubmissionStore } from '../db';
import type { ConfigFiles } from '../services/configFiles';
import type { Notifier } from '../services/notify';
import { generateSpecPdf } from '../services/pdf';
import { generateReference, generateToken, REFERENCE_RE, safeEqual } from '../services/reference';
import { matchAndValidateFiles, storeFiles, UploadError, type IncomingFile } from '../services/uploads';

export interface ApiDeps {
  config: AppConfig;
  store: SubmissionStore;
  configFiles: ConfigFiles;
  notifier: Notifier;
  log?: (msg: string) => void;
}

function ipSalt(dataDir: string): string {
  const file = path.join(dataDir, '.ip-salt');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(16).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

export function apiRouter(deps: ApiDeps): express.Router {
  const { config, store, configFiles, notifier } = deps;
  const log = deps.log ?? console.log;
  const router = express.Router();
  const salt = ipSalt(config.dataDir);

  router.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  router.get('/config', (_req, res, next) => {
    try {
      const catalogue = configFiles.catalogue();
      const body: PublicConfig = {
        catalogue: { ...catalogue, products: activeProducts(catalogue) },
        edgeProfiles: enabledEdgeProfiles(configFiles.edgeProfiles()),
        uploads: config.uploads,
      };
      res.set('Cache-Control', 'no-cache').json(body);
    } catch (err) {
      next(err);
    }
  });

  const limiter = rateLimit({
    windowMs: config.rateLimit.windowMinutes * 60 * 1000,
    limit: config.rateLimit.max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: 'rate_limited',
        message: 'Too many submissions from your connection. Please wait a few minutes and try again.',
      });
    },
  });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.uploads.maxFileMb * 1024 * 1024,
      files: config.uploads.maxFiles,
      fields: 4,
      fieldSize: 2 * 1024 * 1024,
      parts: config.uploads.maxFiles + 4,
    },
  }).any();

  const parseMultipart = (req: Request, res: Response, next: NextFunction) => {
    upload(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ error: 'too_large', message: `Each file must be ${config.uploads.maxFileMb} MB or smaller.` });
        }
        if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_PART_COUNT') {
          return res.status(400).json({ error: 'too_many_files', message: `You can attach up to ${config.uploads.maxFiles} files.` });
        }
        return res.status(400).json({ error: 'bad_request', message: 'The upload could not be read. Please try again.' });
      }
      next(err);
    });
  };

  router.post('/submissions', limiter, parseMultipart, async (req: Request, res: Response, next: NextFunction) => {
    let uploadsDir: string | null = null;
    try {
      // 1. Parse and shape-check the payload.
      let json: unknown;
      try {
        json = JSON.parse(String(req.body?.payload ?? ''));
      } catch {
        return res.status(400).json({ error: 'bad_request', message: 'The submission could not be read. Please try again.' });
      }
      const parsed = submissionPayloadSchema.safeParse(json);
      if (!parsed.success) {
        return res.status(400).json({ error: 'bad_request', message: 'Some of the submitted data was not in the expected format. Please refresh the page and try again.' });
      }
      const { form, meta } = parsed.data;

      // 2. Basic spam protection: honeypot + minimum time spent on the form.
      if (meta.website.trim() !== '' || meta.elapsedMs < config.minFillSeconds * 1000) {
        log(`[spam] rejected submission (honeypot=${meta.website !== ''}, elapsed=${Math.round(meta.elapsedMs)}ms)`);
        return res.status(400).json({ error: 'spam', message: 'Your submission could not be processed. If you are a person, please wait a moment and try again.' });
      }

      // 3. Business validation — the same rules the browser applies.
      const catalogue = configFiles.catalogue();
      const edgeProfiles = configFiles.edgeProfiles();
      const issues = validateForm(form, { catalogue, edgeProfiles, uploads: config.uploads });
      if (issues.length) {
        return res.status(400).json({ error: 'validation', message: 'Some details need attention before we can accept your submission.', issues });
      }

      // 4. Files: every declared file must arrive and pass type/size checks.
      const declared = collectFileRefs(form);
      const files = matchAndValidateFiles((req.files as IncomingFile[] | undefined) ?? [], declared, config.uploads);

      // 5. Reference number + structured record.
      let reference = generateReference();
      for (let i = 0; store.referenceExists(reference); i++) {
        if (i > 20) throw new Error('Could not allocate a unique reference number.');
        reference = generateReference();
      }
      const submittedAt = new Date().toISOString();
      const record = buildSubmissionRecord(form, { catalogue, edgeProfiles, reference, submittedAt });

      // 6. Persist files, then the database rows (one transaction).
      uploadsDir = path.join(config.dataDir, 'uploads', reference);
      const relatedName = (id: string | null) => {
        if (!id) return null;
        const pi = form.dimensions.pieces.findIndex((p) => p.id === id);
        if (pi >= 0) return pieceLabel(form.dimensions.pieces[pi].name, pi);
        const ci = form.cutouts.items.findIndex((c) => c.id === id);
        return ci >= 0 ? `Cutout ${ci + 1}` : null;
      };
      const stored = storeFiles(uploadsDir, files, relatedName);
      const token = generateToken();
      const ip = req.ip ?? '';
      const id = store.insertSubmission({
        record,
        form,
        files: stored,
        downloadToken: token,
        ipHash: ip ? crypto.createHash('sha256').update(salt + ip).digest('hex').slice(0, 32) : null,
        userAgent: String(req.get('user-agent') ?? '').slice(0, 300) || null,
      });
      uploadsDir = null; // committed — keep the files

      // 7. PDF specification sheet (a failure here never loses the submission).
      try {
        const pdf = await generateSpecPdf(record, specSections(record, { timeZone: config.timeZone }), {
          timeZone: config.timeZone,
          fonts: config.pdfFonts,
          logo: config.pdfLogo,
        });
        const pdfDir = path.join(config.dataDir, 'pdf');
        fs.mkdirSync(pdfDir, { recursive: true });
        const pdfPath = path.join(pdfDir, `${reference}.pdf`);
        fs.writeFileSync(pdfPath, pdf);
        store.setPdfPath(id, pdfPath);
      } catch (err) {
        log(`[pdf] Could not generate PDF for ${reference}: ${(err as Error).message}`);
      }

      log(`[submission] ${reference} stored (${record.dimensions.pieces.length} pieces, ${record.cutouts.items.length} cutouts, ${stored.length} files)`);
      res.status(201).json({
        reference,
        submittedAt,
        downloadUrl: `/api/submissions/${reference}/pdf?token=${encodeURIComponent(token)}`,
      });

      // 8. Notify the team after responding, so the client never waits on SMTP.
      setImmediate(() => {
        notifier.deliver(id).catch((err: Error) => log(`[notify] ${reference}: ${err.message}`));
      });
    } catch (err) {
      if (uploadsDir) fs.rmSync(uploadsDir, { recursive: true, force: true });
      if (err instanceof UploadError) {
        return res.status(err.status).json({ error: 'file', message: err.message });
      }
      next(err);
    }
  });

  router.get('/submissions/:reference/pdf', (req, res) => {
    const reference = String(req.params.reference);
    const token = String(req.query.token ?? '');
    const row = REFERENCE_RE.test(reference) ? store.getByReference(reference) : undefined;
    if (!row || !token || !safeEqual(token, row.download_token) || !row.pdf_path || !fs.existsSync(row.pdf_path)) {
      return res.status(404).json({ error: 'not_found', message: 'This specification sheet is not available.' });
    }
    res.set('Cache-Control', 'no-store');
    res.download(row.pdf_path, `Artizia-Specification-${reference}.pdf`, { dotfiles: 'allow' });
  });

  router.use((_req, res) => {
    res.status(404).json({ error: 'not_found', message: 'Not found.' });
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  router.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    log(`[error] ${err.stack ?? err.message}`);
    if (res.headersSent) return;
    res.status(500).json({ error: 'server', message: 'Something went wrong on our side. Your answers are still saved on this device — please try again shortly.' });
  });

  return router;
}
