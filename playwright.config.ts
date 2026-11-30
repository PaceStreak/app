/**
 * End-to-end tests: a real browser against the real API, the Workers app
 * from PaceStreak/api under `wrangler dev` (local D1, Queues and R2).
 *
 * CI (.github/workflows/ci.yml) starts it with Cloudflare's always-pass
 * Turnstile test keys, console email and IP_LIMITS_OFF=1; locally, run
 * `pnpm dev` in api with the same settings (see e2e/README.md).
 * The production build is served here on :5173 (the one origin the API's
 * CORS allows), service worker included, so offline behaves as it does for
 * real users rather than as the dev server's one-module-per-request does.
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
    timezoneId: "UTC",
    locale: "en-GB",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "mobile", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: "npx vite build --mode e2e && npx vite preview --port 5173 --strictPort",
    url: "http://localhost:5173",
    reuseExistingServer: false,
    timeout: 180_000,
    env: { PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA", PUBLIC_API_BASE_URL: process.env.E2E_API_ORIGIN ?? "http://localhost:8787" },
  },
});
