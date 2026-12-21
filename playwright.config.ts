import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests against a production build (`npm run build` first) and a dedicated test database
 * seeded with labelled DEMO DATA. No AI calls are made (ANTHROPIC_API_KEY is unset).
 * Set PLAYWRIGHT_CHROME_PATH to use a system Chrome instead of the bundled browser.
 */
const PORT = 3100;
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "postgres://cip:cip@localhost:5432/cip_test";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    launchOptions: process.env.PLAYWRIGHT_CHROME_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROME_PATH } : {},
  },
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { DATABASE_URL, ANTHROPIC_API_KEY: "", AI_PROVIDER: "disabled", NODE_ENV: "production", SESSION_SECRET: "e2e-session-secret-e2e-session-secret-123", APP_ENCRYPTION_KEY: "1".repeat(64) },
  },
});
