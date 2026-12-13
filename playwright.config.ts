import { defineConfig, devices } from '@playwright/test';

const PORT = 4318;
const ISOLATED = /(perf|offline)\.spec\.ts/;
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: 3,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    acceptDownloads: true,
    launchOptions: { executablePath: process.env.CHROMIUM ?? '/usr/sbin/chromium-browser' },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `node tools/serve-dist.ts apps/web/dist --port ${PORT} --log`,
    port: PORT,
    reuseExistingServer: true,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } }, testIgnore: ISOLATED },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'], viewport: { width: 360, height: 760 } },
      grep: /@mobile/,
      testIgnore: ISOLATED,
    },
    // timing budgets and the server request log need the machine to themselves: run with --workers=1
    { name: 'isolated', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 }, trace: 'off' }, testMatch: ISOLATED },
  ],
});
