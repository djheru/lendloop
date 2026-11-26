import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { assertSafeTarget, targetFromEnv } from "./e2e/support/target";

/**
 * End-to-end tests run against the real stack: Next.js, Clerk, and Convex.
 * `.env.local` supplies the same settings that `npm run dev` uses.
 */
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// `@clerk/testing` reads the publishable key under this name.
process.env.CLERK_PUBLISHABLE_KEY ??= process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

// The tests make a test account an admin. This check stops everything for a
// target that is not a developer's machine: no server starts, and the setup
// and the teardown do not run. See e2e/support/target.ts.
const target = targetFromEnv(process.env);
assertSafeTarget(target);

const APP_URL = target.appUrl;
const CONVEX_URL = target.convexUrl;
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
    // The teardown runs after every project that depends on the setup, also when a test failed.
    { name: "setup", testMatch: /global\.setup\.ts/, teardown: "teardown" },
    { name: "teardown", testMatch: /global\.teardown\.ts/ },
    {
      name: "chromium",
      // Only the specs. Vitest runs the `*.test.ts` files in `e2e/support`.
      testMatch: /.*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },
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
