import { defineConfig } from '@playwright/test';

// End-to-end tests run against the production build served by the Express server (single Node app).
// Build first: npm run build. Sign-in uses the built-in MOCK identity provider (NODE_ENV=test; the server
// refuses it in production). The tests reset the auth tables of the E2E database, which must be a
// disposable *_test database: E2E_DATABASE_URL, else TEST_DATABASE_URL.
const PORT = Number(process.env.E2E_PORT ?? 3210);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = process.env.E2E_DATABASE_URL ?? process.env.TEST_DATABASE_URL ?? '';

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  // The suites share one database (users, sessions), so they run one at a time in a fixed order.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: BASE, trace: 'off' },
  webServer: {
    command: 'node apps/server/dist/index.js',
    url: `${BASE}/api/health`,
    reuseExistingServer: !process.env.CI,
    env: {
      PORT: String(PORT),
      NODE_ENV: 'test',
      LOG_LEVEL: 'warn',
      DATABASE_URL: DB,
      APP_BASE_URL: BASE,
      AUTH_MOCK_ENABLED: 'true',
      GOOGLE_CLIENT_ID: 'pulse-e2e',
      GOOGLE_CLIENT_SECRET: 'pulse-e2e-secret',
      GOOGLE_ALLOWED_DOMAINS: 'example.test',
      BOOTSTRAP_ADMIN_EMAILS: 'first.admin@example.test',
      SESSION_SECRET: 'e2e-only-session-secret-0123456789abcdef',
      RATE_LIMIT_AUTH_MAX: '10000',
      RATE_LIMIT_API_MAX: '100000',
    },
  },
});
