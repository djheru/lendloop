import { expect, test } from "@playwright/test";
import {
  askToBorrow,
  dateFromToday,
  deleteListing,
  listTool,
  loanRow,
  openAs,
  tagOf,
  toolNameFor,
} from "./support/app";
import type { Session } from "./support/app";
import { BORROWER, LENDER } from "./support/personas";

const TOOL = toolNameFor("Belt sander");

/**
 * One tool goes through its whole life with two members in two browsers.
 * The steps depend on each other, so they run in order.
 */
test.describe.serial("lending a tool", () => {
  let lender: Session;
  let borrower: Session;

  test.beforeAll(async ({ browser }) => {
    lender = await openAs(browser, LENDER);
    borrower = await openAs(browser, BORROWER);
  });

  test.afterAll(async () => {
    await lender.context.close();
    await borrower.context.close();
  });

  test("the lender cannot list a tool without a name", async () => {
    const { page } = lender;
    await page.goto("/listings");
    await page.getByRole("button", { name: "List a tool" }).first().click();
    const dialog = page.getByRole("dialog", { name: "List a tool" });
    await dialog.getByRole("button", { name: "Hang it on the board" }).click();

    await expect(dialog.getByText("Give the tool a name.")).toBeVisible();
    await expect(dialog.getByLabel("Name")).toHaveAttribute("aria-invalid", "true");
    await dialog.getByRole("button", { name: "Cancel" }).click();
  });

  test("the lender lists a tool and it appears on their listings and on the public page", async ({
    browser,
  }) => {
    await listTool(lender.page, {
      name: TOOL,
      category: "Power tools",
      condition: "Like new",
      description: "With three belts.",
    });

    const row = lender.page.getByRole("listitem").filter({ hasText: TOOL });
    await expect(row).toContainText("Power tools, like new condition");
    await expect(row).toContainText("Free to borrow");

    const visitor = await browser.newPage();
    await visitor.goto("/");
    await expect(visitor.getByRole("listitem").filter({ hasText: TOOL })).toBeVisible();
    await visitor.close();
  });

  test("the lender changes the listing", async () => {
    const { page } = lender;
    await page.getByRole("button", { name: `Edit ${TOOL}` }).click();
    const dialog = page.getByRole("dialog", { name: "Change listing" });
    await expect(dialog.getByLabel("Name")).toHaveValue(TOOL);
    await dialog.getByText("Well used", { exact: true }).click();
    await dialog.getByRole("button", { name: "Save changes" }).click();

    await expect(page.getByText("Changes saved.")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: TOOL })).toContainText(
      "Power tools, well used condition",
    );
  });

  test("the borrower sees the tool on the board and gets a clear error for bad dates", async () => {
    const { page } = borrower;
    await page.goto("/browse");
    await expect(tagOf(page, TOOL)).toContainText(`From ${LENDER.firstName}`);

    await tagOf(page, TOOL).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("With three belts.");
    await dialog.getByLabel("From").fill(dateFromToday(4));
    await dialog.getByLabel("Back by").fill(dateFromToday(2));
    await dialog.getByRole("button", { name: "Ask to borrow" }).click();

    await expect(dialog.getByText("The return date must be on or after the start date.")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
  });

  test("the borrower asks to borrow the tool", async () => {
    await askToBorrow(borrower.page, TOOL, 0, 2);

    await borrower.page.goto("/requests");
    const row = loanRow(borrower.page, TOOL);
    await expect(row).toContainText("Waiting for an answer");
    await expect(row).toContainText(`Lender: ${LENDER.firstName}`);
    await expect(row).toContainText("3 days");
  });

  test("the borrower cannot ask twice for the same tool", async () => {
    const { page } = borrower;
    await page.goto("/browse");
    await tagOf(page, TOOL).click();
    await page.getByRole("dialog").getByRole("button", { name: "Ask to borrow" }).click();

    await expect(page.getByRole("dialog").getByRole("alert")).toHaveText(
      "You already have an open request for this tool.",
    );
  });

  test("the lender sees the request and approves it", async () => {
    const { page } = lender;
    await page.goto("/incoming");
    await expect(page.getByRole("link", { name: /Incoming requests/ })).toContainText("waiting");

    const row = loanRow(page, TOOL);
    await expect(row).toContainText(`Borrower: ${BORROWER.firstName}`);
    await row.getByRole("button", { name: /^Approve/ }).click();

    await expect(page.getByText(`Approved. ${BORROWER.firstName} is told.`)).toBeVisible();
    await expect(loanRow(page, TOOL)).toContainText("On loan");
    await expect(loanRow(page, TOOL).getByRole("button", { name: /Mark .* as returned/ })).toBeVisible();
  });

  test("the tool is an outline on the board and is gone from the public page", async ({ browser }) => {
    const { page } = borrower;
    await page.goto("/browse");
    await expect(tagOf(page, TOOL)).toContainText("With you until");
    await expect(page.getByRole("listitem").filter({ hasText: TOOL })).toHaveAttribute("data-state", "away");

    await page.goto("/requests");
    await expect(loanRow(page, TOOL)).toContainText("On loan");
    await expect(loanRow(page, TOOL)).toContainText("Due in 2 days");
    // The borrower has no button to end the loan. Only the lender knows the tool is back.
    await expect(loanRow(page, TOOL).getByRole("button")).toHaveCount(0);

    const visitor = await browser.newPage();
    await visitor.goto("/");
    await expect(visitor.getByRole("heading", { name: "On the board today" })).toBeVisible();
    await expect(visitor.getByRole("listitem").filter({ hasText: TOOL })).toHaveCount(0);
    await visitor.close();
  });

  test("the lender cannot delete the listing while the tool is out", async () => {
    const { page } = lender;
    await page.goto("/listings");
    await page.getByRole("button", { name: `Delete ${TOOL}` }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete listing" }).click();

    await expect(
      page.getByText("This tool is on loan. Mark the loan as returned before you delete the listing."),
    ).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: TOOL })).toBeVisible();
  });

  test("the lender marks the tool as returned and it is free again", async () => {
    const { page } = lender;
    await page.goto("/incoming");
    await loanRow(page, TOOL)
      .getByRole("button", { name: `Mark ${TOOL} as returned` })
      .click();

    await expect(page.getByText(`${TOOL} is back on the board.`)).toBeVisible();
    await expect(loanRow(page, TOOL)).toContainText("Returned");

    await borrower.page.goto("/browse");
    await expect(borrower.page.getByRole("listitem").filter({ hasText: TOOL })).toHaveAttribute(
      "data-state",
      "hanging",
    );
  });

  test("the lender declines a second request and the borrower sees it", async () => {
    await askToBorrow(borrower.page, TOOL, 5, 6);

    await lender.page.goto("/incoming");
    const open = loanRow(lender.page, TOOL).filter({ hasText: "Waiting for an answer" });
    await open.getByRole("button", { name: /^Decline/ }).click();
    await expect(lender.page.getByText(`Declined. ${BORROWER.firstName} is told.`)).toBeVisible();

    await borrower.page.goto("/requests");
    await expect(loanRow(borrower.page, TOOL).filter({ hasText: "Declined" })).toBeVisible();
  });

  test("the borrower cancels a third request", async () => {
    await askToBorrow(borrower.page, TOOL, 8, 9);

    const { page } = borrower;
    await page.goto("/requests");
    await loanRow(page, TOOL)
      .filter({ hasText: "Waiting for an answer" })
      .getByRole("button", { name: `Cancel request for ${TOOL}` })
      .click();
    await expect(page.getByText("Request cancelled.")).toBeVisible();
    await expect(loanRow(page, TOOL).filter({ hasText: "Cancelled" })).toBeVisible();

    await lender.page.goto("/incoming");
    await expect(loanRow(lender.page, TOOL).filter({ hasText: "Cancelled" })).toBeVisible();
  });

  test("the lender deletes the listing and the history keeps the tool name", async () => {
    await deleteListing(lender.page, TOOL);
    await expect(lender.page.getByRole("listitem").filter({ hasText: TOOL })).toHaveCount(0);

    await borrower.page.goto("/requests");
    await expect(loanRow(borrower.page, TOOL).first()).toBeVisible();
  });
});
