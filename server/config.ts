import fs from 'node:fs';
import path from 'node:path';

// node:sqlite is stable in practice but still prints an "experimental" warning.
const emit = process.emitWarning.bind(process);
process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
  if (String((warning as Error)?.message ?? warning).includes('SQLite')) return;
  return (emit as (...a: unknown[]) => void)(warning, ...rest);
}) as typeof process.emitWarning;

const ROOT = process.env.APP_ROOT || process.cwd();
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const dataDir = path.resolve(ROOT, process.env.DATA_DIR || 'data');

export const config = {
  root: ROOT,
  port: Number(process.env.PORT || 3001),
  isProd: process.env.NODE_ENV === 'production',
  dataDir,
  dbFile: path.join(dataDir, 'artizia.db'),
  uploadsDir: path.join(dataDir, 'uploads'),
  backupsDir: path.join(dataDir, 'backups'),
  assetsDir: path.join(ROOT, 'assets'),
  seedDir: path.join(ROOT, 'seed', 'catalogue'),
  webDist: path.join(ROOT, 'dist', 'web'),
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  /** Secure (HTTPS-only) session cookie: on when PUBLIC_URL is https, or force with COOKIE_SECURE=1/0. */
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' || process.env.COOKIE_SECURE === 'true' : /^https:\/\//i.test(process.env.PUBLIC_URL || ''),
  trustProxy: process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true',
  backupKeepDays: Number(process.env.BACKUP_KEEP_DAYS || 14),
  admin: {
    email: process.env.ADMIN_EMAIL || 'admin@artizia.co.in',
    name: process.env.ADMIN_NAME || 'Administrator',
    password: process.env.ADMIN_PASSWORD || '',
  },
  catalogueSource: process.env.CATALOGUE_SOURCE || 'https://artizia.co.in',
};

for (const dir of [config.dataDir, config.uploadsDir, config.backupsDir]) fs.mkdirSync(dir, { recursive: true });
