// SNAD E2E — critical paths, run against the local dev/prod server on :3000.
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT ?? 3000);
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: 1,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    locale: 'ar',
  },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'chromium-mobile',
      use: { ...devices['iPhone 13'], browserName: 'chromium' }, // chromium device emulation (webkit binary not installed in this env)
    },
    {
      // ORDER 17-R3: tablet surface — Chromium device emulation of a real
      // tablet profile (physical hardware is not available in the isolated
      // lab; this is the honest tablet posture, recorded in the release notes)
      name: 'chromium-tablet',
      use: { ...devices['iPad Pro 11'], browserName: 'chromium' },
    },
  ],
  webServer: process.env.SNAD_E2E_EXTERNAL
    ? undefined
    : {
        command: 'npm run start',
        url: baseURL,
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
