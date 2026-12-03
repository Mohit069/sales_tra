import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests run against the production build (`npm run build` first).
 * Two servers: the real (empty) catalogue on :3201 and the sample catalogue on :3202.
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

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3201',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel, viewport: { width: 1360, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel } },
  ],
  webServer: [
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
