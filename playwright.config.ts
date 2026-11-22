import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the real stack: Next.js, Clerk, and Convex.
 * `.env.local` supplies the same settings that `npm run dev` uses.
 */
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// `@clerk/testing` reads the publishable key under this name.
process.env.CLERK_PUBLISHABLE_KEY ??= process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

const APP_URL = process.env.E2E_APP_URL ?? "http://localhost:3000";
const CONVEX_URL = process.env.NEXT_PUBLIC_CONVEX_URL ?? "http://127.0.0.1:3210";
const SERVER_START_TIMEOUT_MS = 180_000;

export default defineConfig({
  testDir: "./e2e",
  // The tests share one backend and three accounts, so they run one at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: APP_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /global\.setup\.ts/ },
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, dependencies: ["setup"] },
  ],
  // Both servers are reused if they already run, which is the normal case in development.
  webServer: [
    {
      command: "npx convex dev",
      url: `${CONVEX_URL}/version`,
      reuseExistingServer: true,
      timeout: SERVER_START_TIMEOUT_MS,
    },
    {
      command: "npm run dev",
      url: APP_URL,
      reuseExistingServer: true,
      timeout: SERVER_START_TIMEOUT_MS,
    },
  ],
});
