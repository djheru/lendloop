import { defineConfig, devices } from "@playwright/test";

/**
 * The check of the production site: `npm run check:production`.
 *
 * It reads the public pages in a browser, as a visitor with no account does.
 * It signs in nowhere, it writes nothing, and it needs no secret. So it is
 * not the end-to-end suite of `playwright.config.ts`, which creates accounts
 * and refuses each target that is not a developer's machine.
 *
 * `.github/workflows/production-check.yml` runs it after each deployment.
 * No check of a pull request runs the app in a browser, and a pull request
 * from Dependabot can merge with no person. This check finds a broken public
 * page some minutes after the deployment, not before it.
 */

/** The address that visitors use. */
const PRODUCTION_URL = "https://www.lendloop.app";

/** A run can start while the new deployment takes over the address. */
const RETRIES = 2;
const TEST_TIMEOUT_MS = 60_000;
const EXPECT_TIMEOUT_MS = 20_000;

export default defineConfig({
  testDir: "./e2e/production",
  // Not `*.spec.ts`: the end-to-end suite must not find this file.
  testMatch: /.*\.check\.ts/,
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: RETRIES,
  timeout: TEST_TIMEOUT_MS,
  expect: { timeout: EXPECT_TIMEOUT_MS },
  reporter: [["list"]],
  use: { baseURL: PRODUCTION_URL },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
