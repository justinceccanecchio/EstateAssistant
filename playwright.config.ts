import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

/**
 * E2E tests run against a production build with the deterministic mock AI
 * provider and an isolated local data directory — no paid APIs are called.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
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
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    // Wipe e2e data before the server starts (the demo sale is re-seeded on first request).
    command: `node -e "require('fs').rmSync('.data-e2e',{recursive:true,force:true})" && npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/dashboard`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: {
      AI_PROVIDER: "mock",
      DATA_DIR: ".data-e2e",
      DEMO_SEED: "true",
      APP_URL: `http://localhost:${PORT}`,
      NEXT_PUBLIC_SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      EBAY_CLIENT_ID: "",
      EBAY_CLIENT_SECRET: "",
      SEARCH_PROVIDER: "",
    },
  },
});
