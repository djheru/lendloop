import { ConvexHttpClient } from "convex/browser";
import { expect } from "@playwright/test";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import type { Persona } from "./personas";

/** A short code that makes the tool names of this run unique. */
export const RUN_ID = Date.now().toString(36).slice(-5).toUpperCase();

export const toolNameFor = (base: string): string => `${base} ${RUN_ID}`;

const two = (value: number): string => String(value).padStart(2, "0");

/** The local calendar date `offsetDays` from today, as `YYYY-MM-DD`. */
export const dateFromToday = (offsetDays: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
};

export interface Session {
  context: BrowserContext;
  page: Page;
}

/** Opens a browser window that is already signed in as one of the test accounts. */
export const openAs = async (browser: Browser, persona: Persona): Promise<Session> => {
  const context = await browser.newContext({ storageState: persona.storageState });
  const page = await context.newPage();
  return { context, page };
};

export interface ToolDetails {
  name: string;
  category: string;
  condition: string;
  description: string;
}

export const listTool = async (page: Page, tool: ToolDetails): Promise<void> => {
  await page.goto("/listings");
  await page.getByRole("button", { name: "List a tool" }).first().click();
  const dialog = page.getByRole("dialog", { name: "List a tool" });
  await dialog.getByLabel("Name").fill(tool.name);
  await dialog.getByLabel("Category").selectOption({ label: tool.category });
  await dialog.getByText(tool.condition, { exact: true }).click();
  await dialog.getByLabel("Description").fill(tool.description);
  await dialog.getByRole("button", { name: "Hang it on the board" }).click();
  await expect(page.getByText(`${tool.name} is on the board.`)).toBeVisible();
};

export const deleteListing = async (page: Page, name: string): Promise<void> => {
  await page.goto("/listings");
  await page.getByRole("button", { name: `Delete ${name}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete listing" }).click();
  await expect(page.getByText(`${name} is off the board.`)).toBeVisible();
};

/** The tag of a tool on the signed-in board. */
export const tagOf = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(name) });

export const askToBorrow = async (
  page: Page,
  name: string,
  fromDays: number,
  toDays: number,
): Promise<void> => {
  await page.goto("/browse");
  await tagOf(page, name).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("From").fill(dateFromToday(fromDays));
  await dialog.getByLabel("Back by").fill(dateFromToday(toDays));
  await dialog.getByRole("button", { name: "Ask to borrow" }).click();
  await expect(page.getByText(/^Your request is with /)).toBeVisible();
};

/** A loan row on "My requests" or "Incoming requests". */
export const loanRow = (page: Page, name: string) => page.getByRole("article").filter({ hasText: name });

const convexUrl = (): string => {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url)
    throw new Error("NEXT_PUBLIC_CONVEX_URL is not set. The end-to-end tests read it from .env.local.");
  return url;
};

/** A Convex client with no session: what any program on the internet can do. */
export const anonymousConvex = (): ConvexHttpClient => new ConvexHttpClient(convexUrl());

/**
 * A Convex client that carries the real session token of a signed-in page.
 * It calls the backend directly, the way an attacker with a valid account
 * would, so a test can prove that a rule is enforced on the server.
 */
export const convexAs = async (page: Page): Promise<ConvexHttpClient> => {
  await page.goto("/browse");
  await expect(page.getByRole("heading", { name: "The board", level: 1 })).toBeVisible();
  const token = await page.evaluate(async () => {
    const clerk = (
      window as unknown as {
        Clerk: { session: { getToken: (options: { template: string }) => Promise<string> } };
      }
    ).Clerk;
    return await clerk.session.getToken({ template: "convex" });
  });
  const client = new ConvexHttpClient(convexUrl());
  client.setAuth(token);
  return client;
};

/** The `code` of the app error inside a rejected Convex call. */
export const errorCodeOf = async (call: Promise<unknown>): Promise<string> => {
  try {
    await call;
    return "NO_ERROR";
  } catch (error) {
    const data = (error as { data?: { code?: string } }).data;
    return data?.code ?? `UNEXPECTED: ${String(error).slice(0, 200)}`;
  }
};
