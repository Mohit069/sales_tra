import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import type { AppConfig } from './config';
import { SubmissionStore } from './db';
import { adminRouter } from './routes/admin';
import { apiRouter } from './routes/api';
import { createConfigFiles, type ConfigFiles } from './services/configFiles';
import { createNotifier, type Notifier } from './services/notify';

export interface AppContext {
  app: express.Express;
  store: SubmissionStore;
  configFiles: ConfigFiles;
  notifier: Notifier;
}

export interface CreateAppOptions {
  /** Directory of the built client (dist/client). Omit to serve the API only. */
  clientDir?: string;
  /** Extra middleware mounted before the SPA fallback (used for the Vite dev server). */
  beforeFallback?: (app: express.Express) => void;
  notifier?: Notifier;
  log?: (msg: string) => void;
}

export function createApp(config: AppConfig, opts: CreateAppOptions = {}): AppContext {
  const log = opts.log ?? console.log;
  const store = new SubmissionStore(config.dataDir);
  const configFiles = createConfigFiles(config.cataloguePath, config.edgeProfilesPath);
  const notifier = opts.notifier ?? createNotifier(config, store, log);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(helmet({
    contentSecurityPolicy: config.dev ? false : {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }));

  app.use('/api', apiRouter({ config, store, configFiles, notifier, log }));
  app.use('/admin', adminRouter(config, store, notifier));

  opts.beforeFallback?.(app);

  if (opts.clientDir && fs.existsSync(path.join(opts.clientDir, 'index.html'))) {
    const clientDir = opts.clientDir;
    app.use(express.static(clientDir, {
      index: false,
      setHeaders: (res, file) => {
        if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }));
    app.get(/^\/(?!api\/|admin\/).*/, (_req, res) => {
      res.set('Cache-Control', 'no-cache').sendFile(path.join(clientDir, 'index.html'));
    });
  }

  return { app, store, configFiles, notifier };
}
