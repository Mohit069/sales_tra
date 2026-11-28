import { config } from './config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { migrate } from './db';
import { ensureAdmin, loadUser } from './auth';
import { HttpError, errorHandler } from './http';
import { seedCatalogueIfEmpty } from './services/catalogue';
import { authRouter } from './routes/auth';
import { settingsRouter } from './routes/settings';
import { catalogueRouter } from './routes/catalogue';
import { clientsRouter } from './routes/clients';
import { documentsRouter, publicRouter } from './routes/documents';
import { insightsRouter } from './routes/insights';
import { backupRouter, scheduleBackups } from './routes/backup';
import { enquiriesRouter, portalRouter } from './routes/enquiries';

migrate();
ensureAdmin();

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      // 'wasm-unsafe-eval': the PDF engine (WebAssembly) runs in the browser
      'script-src': ["'self'", "'wasm-unsafe-eval'"],
      'img-src': ["'self'", 'data:', 'blob:'],
      'style-src': ["'self'", "'unsafe-inline'"],
      'font-src': ["'self'", 'data:'],
      'connect-src': ["'self'", 'data:', 'blob:'],
      'worker-src': ["'self'", 'blob:'],
      'frame-src': ["'self'", 'blob:'],
      'object-src': ["'none'"],
      'frame-ancestors': ["'self'"],
      'upgrade-insecure-requests': config.cookieSecure ? [] : null,
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'same-origin' },
}));
app.use(compression());
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));

/* CSRF guard: state-changing API calls must come from our own pages (custom header → preflight cross-site). */
app.use('/api', (req: Request, _res: Response, next: NextFunction) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.get('x-requested-with') !== 'artizia') {
    return next(new HttpError(403, 'Request blocked'));
  }
  next();
});

app.use('/api', loadUser);
/* a temporary password must be replaced before anything else can be done */
app.use('/api', (req: Request, _res: Response, next: NextFunction) => {
  if (req.user?.mustChangePassword && !['/auth/me', '/auth/password', '/auth/logout'].includes(req.path) && !req.path.startsWith('/public/') && !req.path.startsWith('/portal/')) {
    return next(new HttpError(403, 'Please change your temporary password first'));
  }
  next();
});
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api', publicRouter);
app.use('/api', portalRouter);
app.use('/api', authRouter);
app.use('/api', settingsRouter);
app.use('/api', catalogueRouter);
app.use('/api', clientsRouter);
app.use('/api', documentsRouter);
app.use('/api', insightsRouter);
app.use('/api', backupRouter);
app.use('/api', enquiriesRouter);
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

const longCache = { maxAge: '365d', immutable: true, index: false as const };
app.use('/uploads', express.static(config.uploadsDir, longCache));
app.use('/fonts', express.static(path.join(config.assetsDir, 'fonts'), { maxAge: '30d', index: false }));
app.use('/brand', express.static(path.join(config.assetsDir, 'brand'), { maxAge: '7d', index: false }));

/* the built web app (production) — any other path serves the single-page app */
if (fs.existsSync(path.join(config.webDist, 'index.html'))) {
  app.use(express.static(config.webDist, { index: false, maxAge: '1h', setHeaders: (res, p) => {
    if (p.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } }));
  app.get(/^(?!\/(api|uploads|fonts|brand)\/).*/, (req, res) => {
    if (req.path.startsWith('/p/')) res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(config.webDist, 'index.html'));
  });
}

app.use(errorHandler);

app.listen(config.port, () => {
  console.log(`[artizia] listening on http://localhost:${config.port}  (data: ${config.dataDir})`);
  seedCatalogueIfEmpty().catch((e) => console.error('[catalogue] seed failed', e));
  scheduleBackups();
});
