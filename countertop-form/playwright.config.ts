import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests run against the production build (`npm run build` first).
 * Two servers: the real (empty) catalogue on :3201 and the sample catalogue on :3202.
 * E2E_TARGET=php runs the same tests against the PHP edition instead (`npm run build:php` first;
 * PHP_BIN if php is not on PATH), served from /countertop/ on :3211 and :3212.
 * Uses Playwright's bundled Chromium by default (`npx playwright install chromium`),
 * or an installed browser via PW_CHANNEL=msedge / PW_CHANNEL=chrome.
 */
const stamp = Date.now();
const channel = process.env.PW_CHANNEL || undefined;
const serverEnv = (port: number, extra: Record<string, string> = {}) => ({
  PORT: String(port),
  HOST: '127.0.0.1',
  DATA_DIR: `tests/.tmp/e2e-${port}-${stamp}`,
  MIN_FILL_SECONDS: '1',
  RATE_LIMIT_MAX: '1000',
  ADMIN_USER: 'artizia-admin',
  ADMIN_PASSWORD: 'e2e-test-password-1',
  ...extra,
});

const php = process.env.E2E_TARGET === 'php';
const phpBin = process.env.PHP_BIN || (process.platform === 'win32' && fs.existsSync('C:/xampp/php/php.exe') ? 'C:/xampp/php/php.exe' : 'php');
const phpServer = (port: number, extra: Record<string, string> = {}) => ({
  command: `"${phpBin}" -d upload_max_filesize=20M -d post_max_size=40M -S 127.0.0.1:${port} -t dist/php php/dev-router.php`,
  url: `http://127.0.0.1:${port}/countertop/api/health`,
  env: {
    COUNTERTOP_CONFIG: path.resolve('tests/e2e/php-e2e-config.php'),
    CT_DATA_DIR: path.resolve(`tests/.tmp/e2e-php-${port}-${stamp}`),
    ...extra,
  },
  reuseExistingServer: false,
});

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: php ? 'http://127.0.0.1:3211/countertop/' : 'http://127.0.0.1:3201',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel, viewport: { width: 1360, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel } },
  ],
  webServer: php ? [
    phpServer(3211),
    phpServer(3212, { CT_CATALOGUE: path.resolve('config/catalogue.sample.json') }),
  ] : [
    {
      command: 'node --disable-warning=ExperimentalWarning dist/server/index.js',
      url: 'http://127.0.0.1:3201/api/health',
      env: serverEnv(3201),
      reuseExistingServer: false,
    },
    {
      command: 'node --disable-warning=ExperimentalWarning dist/server/index.js',
      url: 'http://127.0.0.1:3202/api/health',
      env: serverEnv(3202, { CATALOGUE_PATH: 'config/catalogue.sample.json' }),
      reuseExistingServer: false,
    },
  ],
});
