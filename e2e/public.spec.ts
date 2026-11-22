import { expect, test } from "@playwright/test";
import { api } from "../convex/_generated/api";
import { anonymousConvex, deleteListing, errorCodeOf, listTool, openAs, toolNameFor } from "./support/app";
import type { Session } from "./support/app";
import { LENDER } from "./support/personas";

const TOOL = toolNameFor("Tile cutter");

test.describe("the public page", () => {
  let lender: Session;

  test.beforeAll(async ({ browser }) => {
    lender = await openAs(browser, LENDER);
    await listTool(lender.page, {
      name: TOOL,
      category: "Hand tools",
      condition: "Good",
      description: "Private note that visitors must not see.",
    });
  });

  test.afterAll(async () => {
    await deleteListing(lender.page, TOOL);
    await lender.context.close();
  });

  test("shows the name, the tagline, and a sign-in button that leads to Clerk", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveTitle(/LendLoop/);
    const tagline = page.getByRole("heading", { level: 1 });
    await expect(tagline).toContainText("Borrow what you need.");
    await expect(tagline).toContainText("Lend what you don’t.");

    await page.getByRole("button", { name: "Sign in to lend or borrow" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();
  });

  test("lists each available tool by name and category, with no owner details", async ({ page }) => {
    await page.goto("/");

    const board = page.getByRole("list", { name: "Tools that are free to borrow" });
    const tag = board.getByRole("listitem").filter({ hasText: TOOL });
    await expect(tag).toHaveText(`${TOOL}Hand tools`);

    // Nothing about the lender or the description reaches the page, visible or not.
    const html = await page.content();
    expect(html).not.toContain(LENDER.firstName);
    expect(html).not.toContain(LENDER.email);
    expect(html).not.toContain("Private note");
  });

  test("is read-only: a tag is not a control", async ({ page }) => {
    await page.goto("/");
    const board = page.getByRole("list", { name: "Tools that are free to borrow" });
    await expect(board.getByRole("listitem").first()).toBeVisible();
    await expect(board.getByRole("button")).toHaveCount(0);
    await expect(board.getByRole("link")).toHaveCount(0);
  });

  test("sends a signed-out visitor from a member page to the sign-in page", async ({ page }) => {
    for (const path of ["/browse", "/listings", "/requests", "/incoming", "/admin"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/sign-in/);
    }
  });
});

test.describe("the backend, called with no session", () => {
  test("returns the name and the category of available tools and nothing else", async () => {
    const tools = await anonymousConvex().query(api.tools.listAvailable, {});

    expect(tools.length).toBeGreaterThan(0);
    for (const tool of tools) {
      expect(Object.keys(tool).sort()).toEqual(["category", "name"]);
    }
  });

  test("refuses every member and admin function", async () => {
    const convex = anonymousConvex();
    const firstPage = { paginationOpts: { numItems: 5, cursor: null } };

    expect(await errorCodeOf(convex.query(api.tools.browse, firstPage))).toBe("UNAUTHENTICATED");
    expect(await errorCodeOf(convex.query(api.loans.listMine, {}))).toBe("UNAUTHENTICATED");
    expect(await errorCodeOf(convex.query(api.admin.listMembers, {}))).toBe("UNAUTHENTICATED");
    expect(await errorCodeOf(convex.query(api.admin.listLoans, firstPage))).toBe("UNAUTHENTICATED");
    expect(
      await errorCodeOf(
        convex.mutation(api.tools.create, {
          name: "Planted",
          category: "other",
          condition: "good",
          description: "",
        }),
      ),
    ).toBe("UNAUTHENTICATED");
  });
});
