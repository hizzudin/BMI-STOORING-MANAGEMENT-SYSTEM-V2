import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;
const BASE_URL = `http://localhost:${PORT}`;
// A slow local machine may need longer to start the API and the web app (E2E_SERVER_START_MS);
// CI keeps the 120 s default.
const SERVER_START_MS = Number(process.env.E2E_SERVER_START_MS ?? 120_000);
const inCi = Boolean(process.env.CI);
const API_PORT = 3001;
const LOCAL_TEST_DATABASE_URL = 'postgres://bmi:bmi_local_dev@localhost:5432/bmi_dev';
// TASK-205: one file storage folder for the API under test and the e2e seed (e2e/global-setup.ts),
// which runs in apps/api, so both resolve the same absolute path.
process.env.STORAGE_FS_ROOT ??= resolve('.data/e2e-storage');

// The API under test runs on the bmi_e2e database that e2e/global-setup.ts rebuilds (TASK-104).
function e2eDatabaseUrl(): string {
  const url = new URL(process.env.TEST_DATABASE_URL ?? LOCAL_TEST_DATABASE_URL);
  url.pathname = '/bmi_e2e';
  return url.toString();
}

// Runs against the production build: `pnpm e2e` builds first through Turborepo.
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  forbidOnly: inCi,
  retries: inCi ? 1 : 0,
  // Every spec shares one e2e database and accounts whose roles change during the run (FLW-AM-03
  // moves the System Admin role), so the specs run one at a time.
  workers: 1,
  reporter: inCi ? 'github' : 'list',
  // A sign-in hashes with the production scrypt cost, which takes seconds on a slow machine.
  expect: { timeout: 20_000 },
  use: { baseURL: BASE_URL, trace: 'on-first-retry' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // The web app's /api proxy points at this port (next.config.ts); stop a local dev API first.
      command: 'node ../api/dist/main.js',
      url: `http://localhost:${API_PORT}/health`,
      env: {
        PORT: String(API_PORT),
        DATABASE_URL: e2eDatabaseUrl(),
        WEB_ORIGIN: BASE_URL,
        // The browser sends a file to the web app's own origin (design.md 5.22: no CORS on the API).
        STORAGE_PUBLIC_URL: `${BASE_URL}/api`,
        // TASK-212 (DEC-172 [B3]): the E2E API has no worker process, so the PDF renders in-process;
        // the BullMQ path is covered by the Redis-backed API integration test.
        PDF_RENDER_INLINE: '1',
      },
      reuseExistingServer: false,
      timeout: SERVER_START_MS,
    },
    {
      command: `pnpm exec next start -p ${PORT}`,
      url: BASE_URL,
      reuseExistingServer: !inCi,
      timeout: SERVER_START_MS,
    },
  ],
});
