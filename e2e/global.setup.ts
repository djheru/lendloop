import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createClerkClient } from "@clerk/backend";
import { clerk, clerkSetup } from "@clerk/testing/playwright";
import { expect, test as setup } from "@playwright/test";
import { ADMIN, PERSONAS } from "./support/personas";
import type { Persona } from "./support/personas";

/**
 * Runs one time before the tests:
 *
 * 1. Gets a Clerk testing token, so Clerk's bot protection lets the tests in.
 * 2. Creates the three test accounts in Clerk if they do not exist.
 * 3. Signs each account in and saves its browser state.
 * 4. Gives the admin account the admin role in Convex.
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

/**
 * The setup creates accounts with `+clerk_test` addresses and makes one of
 * them an admin. A Clerk development instance lets anyone sign in to such an
 * address with a fixed code. That is fine on a developer's machine and a
 * backdoor on a deployment that the internet can reach.
 */
const assertLocalTarget = (baseURL: string | undefined): void => {
  const hostname = new URL(baseURL ?? "http://localhost").hostname;
  const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  if (!isLocal && process.env.E2E_ALLOW_REMOTE !== "true") {
    throw new Error(
      `The end-to-end tests create an admin test account. Refusing to run against ${hostname}. ` +
        "Set E2E_ALLOW_REMOTE=true only for a deployment that the internet cannot reach.",
    );
  }
};

setup("connect to Clerk and create the test accounts", async ({ baseURL }) => {
  assertLocalTarget(baseURL);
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

setup("give the admin account the admin role", () => {
  // Roles change only through this internal function. See convex/users.ts.
  execFileSync(
    "npx",
    ["convex", "run", "users:setRole", JSON.stringify({ email: ADMIN.email, role: "admin" })],
    {
      stdio: "pipe",
    },
  );
});
