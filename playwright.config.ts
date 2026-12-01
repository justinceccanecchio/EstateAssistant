import { defineConfig, devices } from "@playwright/test";

// Override with E2E_PORT if something else is already using this port.
const PORT = Number(process.env.E2E_PORT) || 3217;
// Approved admin addresses for the test server. Real addresses can be supplied at run time
// (E2E_ADMIN_EMAILS) so they never need to be committed; placeholders otherwise.
export const E2E_ADMIN_EMAILS = process.env.E2E_ADMIN_EMAILS || "admin-one@admins.test,admin-two@admins.test,admin-three@admins.test";
// Approved addresses used by the admin onboarding test (/admin/signin → Create admin account).
// A local stand-in for Google (tests/e2e/fake-google.mjs), so no real Google account or credentials are involved.
export const FAKE_GOOGLE_PORT = Number(process.env.E2E_GOOGLE_PORT) || 3219;
export const E2E_GOOGLE_ADMIN = "google-admin@admins.test";
export const E2E_ONBOARD_EMAILS = process.env.E2E_ONBOARD_EMAILS || "onboard-one@admins.test,onboard-two@admins.test,onboard-three@admins.test";

/**
 * E2E tests run against a production build with the deterministic mock AI
 * provider and an isolated local data directory — no paid APIs are called.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    acceptDownloads: true,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile\.spec\.ts/ },
    { name: "home-mobile", use: { ...devices["Pixel 7"] }, testMatch: /marketing\.spec\.ts/, grep: /@responsive/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: [
    { command: `node tests/e2e/fake-google.mjs ${FAKE_GOOGLE_PORT}`, url: `http://localhost:${FAKE_GOOGLE_PORT}/.well-known/openid-configuration`, reuseExistingServer: false },
    {
    // Wipe e2e data before the server starts (the demo company is re-seeded on first request).
    command: `node -e "require('fs').rmSync('.data-e2e',{recursive:true,force:true})" && npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/pricing`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: {
      AI_PROVIDER: "mock",
      // Allow the non-secure session cookie over http://localhost under `next start`.
      E2E: "1",
      // The sample company and its one-click sign-in exist only for development and tests.
      ENABLE_DEMO_COMPANY: "true",
      // Test email transport: messages go to the local test data file (counted as delivered).
      EMAIL_TRANSPORT: "outbox",
      // The suite creates many accounts from one address; real servers keep the default of 10/hour.
      SIGNUP_LIMIT_PER_HOUR: "1000",
      PLATFORM_ADMIN_EMAILS: `${E2E_ADMIN_EMAILS},${E2E_ONBOARD_EMAILS},${E2E_GOOGLE_ADMIN}`,
      // Short stall threshold so the stalled-analysis retry path is testable.
      ANALYSIS_STALE_MS: "5000",
      DATA_DIR: ".data-e2e",
      DEMO_SEED: "true",
      APP_URL: `http://localhost:${PORT}`,
      NEXT_PUBLIC_SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      // Never use real services or keys from .env.local in tests.
      RESEND_API_KEY: "",
      ANTHROPIC_API_KEY: "",
      QWEN_API_KEY: "",
      DASHSCOPE_API_KEY: "",
      CRON_SECRET: "",
      // Payments stay off in tests, whatever .env.local says.
      BILLING_ENABLED: "false",
      STRIPE_SECRET_KEY: "",
      STRIPE_WEBHOOK_SECRET: "",
      EBAY_CLIENT_ID: "",
      EBAY_CLIENT_SECRET: "",
      SEARCH_PROVIDER: "",
      GOOGLE_CLIENT_ID: "e2e-client-id",
      GOOGLE_CLIENT_SECRET: "e2e-client-value",
      GOOGLE_OIDC_ISSUER: `http://localhost:${FAKE_GOOGLE_PORT}`,
    },
    },
  ],
});
