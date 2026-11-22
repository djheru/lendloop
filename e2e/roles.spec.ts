import { expect, test } from "@playwright/test";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import {
  askToBorrow,
  convexAs,
  deleteListing,
  errorCodeOf,
  listTool,
  openAs,
  tagOf,
  toolNameFor,
} from "./support/app";
import type { Session } from "./support/app";
import { ADMIN, BORROWER, LENDER } from "./support/personas";

const TOOL = toolNameFor("Hedge shears");
const DOOMED_TOOL = toolNameFor("Rusty saw");

test.describe.serial("roles", () => {
  let lender: Session;
  let borrower: Session;
  let admin: Session;

  test.beforeAll(async ({ browser }) => {
    [lender, borrower, admin] = await Promise.all([
      openAs(browser, LENDER),
      openAs(browser, BORROWER),
      openAs(browser, ADMIN),
    ]);
    await listTool(lender.page, {
      name: TOOL,
      category: "Garden",
      condition: "Good",
      description: "Sharpened last spring.",
    });
    await listTool(lender.page, {
      name: DOOMED_TOOL,
      category: "Hand tools",
      condition: "Well used",
      description: "",
    });
    await askToBorrow(borrower.page, TOOL, 1, 2);
  });

  test.afterAll(async () => {
    await deleteListing(lender.page, TOOL);
    await Promise.all([lender.context.close(), borrower.context.close(), admin.context.close()]);
  });

  test("a member has no admin navigation and no admin page", async () => {
    const { page } = borrower;
    await page.goto("/browse");
    await expect(
      page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Admin" }),
    ).toHaveCount(0);

    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "This page is for admins" })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  });

  test("the backend refuses a member who calls admin functions directly", async () => {
    const convex = await convexAs(borrower.page);
    const firstPage = { paginationOpts: { numItems: 5, cursor: null } };
    const { page: tools } = await convex.query(api.tools.browse, firstPage);
    const own = await convex.query(api.users.current, {});

    expect(await errorCodeOf(convex.query(api.admin.listMembers, {}))).toBe("FORBIDDEN");
    expect(await errorCodeOf(convex.query(api.admin.listLoans, firstPage))).toBe("FORBIDDEN");
    expect(await errorCodeOf(convex.query(api.admin.automationHealth, {}))).toBe("FORBIDDEN");
    expect(await errorCodeOf(convex.mutation(api.admin.removeTool, { toolId: tools[0]._id }))).toBe(
      "FORBIDDEN",
    );
    // A member cannot give themself the trusted mark.
    expect(
      await errorCodeOf(
        convex.mutation(api.admin.setTrustedLender, { userId: own!._id as Id<"users">, trusted: true }),
      ),
    ).toBe("FORBIDDEN");
    expect((await convex.query(api.users.current, {}))?.trustedLender).toBe(false);
  });

  test("the backend refuses a member who acts on another member's listing or request", async () => {
    const convex = await convexAs(borrower.page);
    const { page: tools } = await convex.query(api.tools.browse, {
      paginationOpts: { numItems: 50, cursor: null },
    });
    const lenderTool = tools.find((tool) => tool.name === TOOL)!;
    const [ownRequest] = await convex.query(api.loans.listMine, {});

    expect(lenderTool.isMine).toBe(false);
    expect(await errorCodeOf(convex.mutation(api.tools.remove, { toolId: lenderTool._id }))).toBe(
      "FORBIDDEN",
    );
    expect(
      await errorCodeOf(
        convex.mutation(api.tools.update, {
          toolId: lenderTool._id,
          name: "Taken over",
          category: "other",
          condition: "good",
          description: "",
        }),
      ),
    ).toBe("FORBIDDEN");
    // The borrower cannot approve their own request or mark it returned.
    expect(await errorCodeOf(convex.mutation(api.loans.approve, { loanId: ownRequest._id }))).toBe(
      "FORBIDDEN",
    );
    expect(await errorCodeOf(convex.mutation(api.loans.markReturned, { loanId: ownRequest._id }))).toBe(
      "FORBIDDEN",
    );

    // Only the borrower can cancel. An admin and the lender cannot do it for them.
    const adminConvex = await convexAs(admin.page);
    expect(await errorCodeOf(adminConvex.mutation(api.loans.cancel, { loanId: ownRequest._id }))).toBe(
      "FORBIDDEN",
    );
    const lenderConvex = await convexAs(lender.page);
    expect(await errorCodeOf(lenderConvex.mutation(api.loans.cancel, { loanId: ownRequest._id }))).toBe(
      "FORBIDDEN",
    );
  });

  test("an admin sees every loan with both names", async () => {
    const { page } = admin;
    await page.goto("/admin");
    await expect(
      page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Admin" }),
    ).toBeVisible();

    const row = page.getByRole("table", { name: "All loans" }).getByRole("row").filter({ hasText: TOOL });
    await expect(row).toContainText(`${LENDER.firstName} ${LENDER.lastName}`);
    await expect(row).toContainText(`${BORROWER.firstName} ${BORROWER.lastName}`);
    await expect(row).toContainText("Waiting for an answer");
  });

  test("an admin marks a lender as trusted and members see the mark", async () => {
    const { page } = admin;
    await page.goto("/admin");
    const lenderName = `${LENDER.firstName} ${LENDER.lastName}`;
    const members = page.getByRole("table", { name: "All members" });

    await members.getByRole("button", { name: `Mark ${lenderName} as a trusted lender` }).click();
    await expect(page.getByText(`${lenderName} is a trusted lender.`)).toBeVisible();

    await borrower.page.goto("/browse");
    await expect(tagOf(borrower.page, TOOL)).toContainText("Trusted lender");

    await members.getByRole("button", { name: `Remove the trusted mark from ${lenderName}` }).click();
    await expect(page.getByText(`${lenderName} is no longer marked as trusted.`)).toBeVisible();
    await expect(tagOf(borrower.page, TOOL)).not.toContainText("Trusted lender");
  });

  test("an admin removes another member's listing", async () => {
    const { page } = admin;
    await page.goto("/admin");
    const listings = page.getByRole("table", { name: "All listings" });

    await listings.getByRole("button", { name: `Remove ${DOOMED_TOOL}` }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove listing" }).click();
    await expect(page.getByText(`${DOOMED_TOOL} is removed.`)).toBeVisible();
    await expect(listings.getByRole("row").filter({ hasText: DOOMED_TOOL })).toHaveCount(0);

    await lender.page.goto("/listings");
    await expect(lender.page.getByRole("listitem").filter({ hasText: TOOL })).toBeVisible();
    await expect(lender.page.getByRole("listitem").filter({ hasText: DOOMED_TOOL })).toHaveCount(0);
  });
});
