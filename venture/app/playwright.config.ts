import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';

const APP_PORT = 3100;
const FIXTURE_PORT = 4010;
const WORKER_HEALTH_PORT = 4011;

export const testEnv: Record<string, string> = {
  APP_ENV: 'test',
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgres://indexsiren:indexsiren@localhost:5432/indexsiren_test',
  APP_URL: `http://localhost:${APP_PORT}`,
  APP_SECRET: 'e2e-test-secret-0123456789abcdef',
  SSRF_TEST_ALLOW_HOSTS: '127.0.0.1,localhost',
  STRIPE_SECRET_KEY: '',
  STRIPE_WEBHOOK_SECRET: 'whsec_e2e_test_secret',
  RESEND_API_KEY: '',
  CRAWL_RPS: '20',
  TRUSTED_PROXY_HOPS: '1',
  WORKER_HEALTH_PORT: String(WORKER_HEALTH_PORT),
  FIXTURE_PORT: String(FIXTURE_PORT),
};

// Use the preinstalled Chromium when present (no `playwright install` needed).
const chromiumPath = ['/opt/pw-browsers/chromium', process.env.PW_CHROMIUM_PATH].find((p) => p && fs.existsSync(p) && fs.statSync(p).isFile());

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    trace: 'off',
    ...devices['Desktop Chrome'],
    launchOptions: chromiumPath ? { executablePath: chromiumPath } : {},
  },
  webServer: [
    {
      command: 'npx tsx tests/fixtures/server.ts',
      port: FIXTURE_PORT,
      env: testEnv,
      reuseExistingServer: false,
    },
    {
      command: 'npx tsx tests/e2e/reset-db.ts && npx tsx src/worker/index.ts',
      port: WORKER_HEALTH_PORT,
      env: testEnv,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npx next build && NODE_ENV=production PORT=${APP_PORT} npx tsx server.ts`,
      port: APP_PORT,
      env: testEnv,
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
