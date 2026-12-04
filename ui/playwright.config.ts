import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure', viewport: { width: 1440, height: 900 } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: [
    { command: 'node scripts/serve.mjs', url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI },
    // the real Go engine, headless, on a fixed port and token (tests only)
    { command: 'node scripts/run-engine.mjs', url: 'http://127.0.0.1:4180/api/v1/health', reuseExistingServer: !process.env.CI, timeout: 120_000 },
    // a second engine for tests that save and delete accounts, so they never disturb tests that expect an empty one
    { command: 'node scripts/run-engine.mjs', env: { ENGINE_PORT: '4181' }, url: 'http://127.0.0.1:4181/api/v1/health', reuseExistingServer: !process.env.CI, timeout: 120_000 },
  ],
})
