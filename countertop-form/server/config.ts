/**
 * Server configuration, read from environment variables (see .env.example).
 * Nothing secret is ever sent to the browser.
 */
import path from 'node:path';
import { DEFAULT_UPLOAD_LIMITS } from '../shared/files';
import type { UploadLimits } from '../shared/types';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

export interface AppConfig {
  rootDir: string;
  port: number;
  host: string;
  dataDir: string;
  cataloguePath: string;
  edgeProfilesPath: string;
  uploads: UploadLimits;
  trustProxy: boolean | number | string;
  publicBaseUrl: string;
  timeZone: string;
  minFillSeconds: number;
  rateLimit: { windowMinutes: number; max: number };
  email: {
    smtp: SmtpConfig | null;
    from: string;
    to: string[];
    attachUploadsMaxMb: number;
    /** Human-readable reasons email is not active (empty when fully configured). */
    missing: string[];
  };
  webhook: { url: string; secret: string } | null;
  admin: { user: string; password: string } | null;
  /** Fonts for the PDF specification sheet. Defaults to the bundled Open Sans (assets/fonts/). */
  pdfFonts: { regular: string; bold: string };
  /** Logo for the PDF header. Defaults to assets/artizia-logo.png. */
  pdfLogo: string;
  /** Disables Content-Security-Policy etc. that break the Vite dev server. */
  dev: boolean;
}

type Env = Record<string, string | undefined>;

const str = (env: Env, key: string, fallback = '') => (env[key] ?? fallback).trim();

function num(env: Env, key: string, fallback: number): number {
  const raw = str(env, key);
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Environment variable ${key} must be a number (got "${raw}").`);
  return n;
}

function bool(env: Env, key: string, fallback: boolean): boolean {
  const raw = str(env, key).toLowerCase();
  if (!raw) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw);
}

function parseTrustProxy(raw: string): boolean | number | string {
  if (!raw || raw === 'false') return false;
  if (raw === 'true') return true;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw; // e.g. "loopback" or a subnet list
}

export function loadConfig(env: Env = process.env, overrides: Partial<AppConfig> = {}): AppConfig {
  const rootDir = path.resolve(str(env, 'APP_ROOT') || process.cwd());
  const resolve = (p: string) => path.resolve(rootDir, p);

  const smtpHost = str(env, 'SMTP_HOST');
  const from = str(env, 'MAIL_FROM');
  const to = str(env, 'TEAM_EMAIL').split(',').map((s) => s.trim()).filter(Boolean);
  const missing: string[] = [];
  if (!smtpHost) missing.push('SMTP_HOST');
  if (!from) missing.push('MAIL_FROM');
  if (to.length === 0) missing.push('TEAM_EMAIL');
  const smtpPort = num(env, 'SMTP_PORT', 587);

  const webhookUrl = str(env, 'WEBHOOK_URL');
  const adminUser = str(env, 'ADMIN_USER');
  const adminPassword = str(env, 'ADMIN_PASSWORD');

  const config: AppConfig = {
    rootDir,
    port: num(env, 'PORT', 3000),
    host: str(env, 'HOST', '0.0.0.0'),
    dataDir: resolve(str(env, 'DATA_DIR', 'data')),
    cataloguePath: resolve(str(env, 'CATALOGUE_PATH', 'config/catalogue.json')),
    edgeProfilesPath: resolve(str(env, 'EDGE_PROFILES_PATH', 'config/edge-profiles.json')),
    uploads: {
      ...DEFAULT_UPLOAD_LIMITS,
      maxFileMb: num(env, 'MAX_FILE_MB', DEFAULT_UPLOAD_LIMITS.maxFileMb),
      maxFiles: num(env, 'MAX_FILES', DEFAULT_UPLOAD_LIMITS.maxFiles),
    },
    trustProxy: parseTrustProxy(str(env, 'TRUST_PROXY', 'false')),
    publicBaseUrl: str(env, 'PUBLIC_BASE_URL').replace(/\/+$/, ''),
    timeZone: str(env, 'TIMEZONE', 'UTC'),
    minFillSeconds: num(env, 'MIN_FILL_SECONDS', 8),
    rateLimit: {
      windowMinutes: num(env, 'RATE_LIMIT_WINDOW_MINUTES', 15),
      max: num(env, 'RATE_LIMIT_MAX', 10),
    },
    email: {
      smtp: smtpHost
        ? {
            host: smtpHost,
            port: smtpPort,
            secure: bool(env, 'SMTP_SECURE', smtpPort === 465),
            user: str(env, 'SMTP_USER'),
            pass: env.SMTP_PASS ?? '',
          }
        : null,
      from,
      to,
      attachUploadsMaxMb: num(env, 'EMAIL_ATTACH_UPLOADS_MAX_MB', 15),
      missing,
    },
    webhook: webhookUrl ? { url: webhookUrl, secret: env.WEBHOOK_SECRET ?? '' } : null,
    admin: adminUser && adminPassword ? { user: adminUser, password: adminPassword } : null,
    // PDF_FONT_REGULAR / PDF_FONT_BOLD override the bundled Open Sans as a pair.
    pdfFonts: str(env, 'PDF_FONT_REGULAR')
      ? {
          regular: resolve(str(env, 'PDF_FONT_REGULAR')),
          bold: str(env, 'PDF_FONT_BOLD') ? resolve(str(env, 'PDF_FONT_BOLD')) : '',
        }
      : { regular: resolve('assets/fonts/OpenSans-Regular.ttf'), bold: resolve('assets/fonts/OpenSans-Bold.ttf') },
    pdfLogo: resolve(str(env, 'PDF_LOGO', 'assets/artizia-logo.png')),
    dev: false,
    ...overrides,
  };

  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: config.timeZone });
  } catch {
    throw new Error(`TIMEZONE "${config.timeZone}" is not a valid IANA time zone (e.g. "Asia/Kolkata", "Europe/London").`);
  }
  if (adminUser && !adminPassword) throw new Error('ADMIN_USER is set but ADMIN_PASSWORD is empty.');
  if (config.admin && config.admin.password.length < 12) {
    throw new Error('ADMIN_PASSWORD must be at least 12 characters long.');
  }
  return config;
}

export function isEmailConfigured(config: AppConfig): boolean {
  return config.email.missing.length === 0 && config.email.smtp !== null;
}

/** One-line summary of each integration, printed at startup. */
export function describeIntegrations(config: AppConfig): string[] {
  return [
    `Database: SQLite at ${path.join(config.dataDir, 'submissions.db')}`,
    isEmailConfigured(config)
      ? `Email: enabled — notifications go to ${config.email.to.join(', ')} via ${config.email.smtp!.host}:${config.email.smtp!.port}`
      : `Email: NOT configured (missing ${config.email.missing.join(', ')}) — submissions are stored but no email is sent`,
    config.webhook
      ? `Webhook: enabled — ${new URL(config.webhook.url).host}${config.webhook.secret ? ' (signed)' : ' (unsigned: set WEBHOOK_SECRET)'}`
      : 'Webhook / Google Sheets: NOT configured (set WEBHOOK_URL)',
    config.admin ? 'Admin dashboard: enabled at /admin' : 'Admin dashboard: disabled (set ADMIN_USER and ADMIN_PASSWORD)',
  ];
}
