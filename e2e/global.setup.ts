import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createClerkClient } from "@clerk/backend";
import { clerk, clerkSetup } from "@clerk/testing/playwright";
import { expect, test as setup } from "@playwright/test";
import { runInternal } from "./support/operator";
import { ADMIN, PERSONAS } from "./support/personas";
import type { Persona } from "./support/personas";

/**
 * Runs one time before the tests. `playwright.config.ts` has already refused
 * a target that is not a developer's machine. See support/target.ts.
 *
 * 1. Gets a Clerk testing token, so Clerk's bot protection lets the tests in.
 * 2. Creates the three test accounts in Clerk if they do not exist.
 * 3. Signs each account in and saves its browser state.
 * 4. Gives each account a full rate limit allowance, and gives the admin
 *    account the admin role in Convex. global.teardown.ts takes the role away.
 */
setup.describe.configure({ mode: "serial" });

const requireEnv = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. The end-to-end tests read it from .env.local.`);
  return value;
};

const ensureAccount = async (persona: Persona): Promise<void> => {
  const clerkClient = createClerkClient({ secretKey: requireEnv("CLERK_SECRET_KEY") });
  const existing = await clerkClient.users.getUserList({ emailAddress: [persona.email] });
  if (existing.totalCount > 0) return;

  await clerkClient.users.createUser({
    emailAddress: [persona.email],
    firstName: persona.firstName,
    lastName: persona.lastName,
    // The tests sign in with a one-time token, so nobody ever needs this password.
    password: `${randomUUID()}-Aa1!`,
  });
};

setup("connect to Clerk and create the test accounts", async () => {
  await clerkSetup();
  await Promise.all(PERSONAS.map(ensureAccount));
});

for (const persona of PERSONAS) {
  setup(`sign in as the ${persona.key}`, async ({ page }) => {
    mkdirSync(path.dirname(persona.storageState), { recursive: true });

    // The sign-in helper needs a page that has loaded Clerk.
    await page.goto("/");
    await clerk.signIn({ page, emailAddress: persona.email });

    // The board appears only after Convex accepted the session and created the member.
    await page.goto("/browse");
    await expect(page.getByRole("heading", { name: "The board", level: 1 })).toBeVisible();

    await page.context().storageState({ path: persona.storageState });
  });
}

setup("prepare the accounts in Convex", () => {
  // `runInternal` first checks which deployment the Convex CLI would change.
  // The three accounts are the same in every run. Without this, a few runs
  // in one day use up the allowance of requests and listings.
  for (const persona of PERSONAS) runInternal("users:resetRateLimits", { email: persona.email });
  runInternal("users:setRole", { email: ADMIN.email, role: "admin" });
});
