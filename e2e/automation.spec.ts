import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { askToBorrow, convexAs, deleteListing, listTool, loanRow, openAs, toolNameFor } from "./support/app";
import type { Session } from "./support/app";
import {
  convexRun,
  expectOneEmail,
  findEmails,
  isAutomationRunning,
  postLoanEvent,
  runOverdueReminders,
} from "./support/automation";
import { ADMIN, BORROWER, LENDER } from "./support/personas";

const TOOL = toolNameFor("Wet vacuum");
const DAYS_OVERDUE = 4;
const MS_PER_DAY = 86_400_000;

/**
 * The whole automation, with nothing mocked: Convex signs a webhook, n8n
 * verifies it and sends an email, Mailpit receives the email, n8n reports
 * back, and the app shows the result on the loan.
 */
test.describe.serial("automation with n8n", () => {
  let lender: Session;
  let borrower: Session;
  let admin: Session;

  test.beforeAll(async ({ browser }) => {
    test.skip(
      !(await isAutomationRunning()),
      "n8n and Mailpit are not running. Start them with: npm run setup:automation && docker compose up -d",
    );
    [lender, borrower, admin] = await Promise.all([
      openAs(browser, LENDER),
      openAs(browser, BORROWER),
      openAs(browser, ADMIN),
    ]);
    await listTool(lender.page, {
      name: TOOL,
      category: "Cleaning",
      condition: "Good",
      description: "Private note.",
    });
  });

  test.afterAll(async () => {
    if (!lender) return;
    await deleteListing(lender.page, TOOL);
    await Promise.all([lender.context.close(), borrower.context.close(), admin.context.close()]);
  });

  test("a request sends the lender one email with only the fields it needs", async () => {
    await askToBorrow(borrower.page, TOOL, 2, 3);

    const email = await expectOneEmail(LENDER.email, `asked to borrow your ${TOOL}`);

    expect(email.subject).toBe(`${BORROWER.firstName} asked to borrow your ${TOOL}`);
    expect(email.text).toContain(`Hi ${LENDER.firstName},`);
    // Data minimization: no family name, no address of the borrower, no description.
    expect(email.text).not.toContain(BORROWER.lastName);
    expect(email.text).not.toContain(BORROWER.email);
    expect(email.text).not.toContain("Private note");
  });

  test("both parties see on the loan that the notice went out", async () => {
    await borrower.page.goto("/requests");
    await expect(loanRow(borrower.page, TOOL)).toContainText(`Request notice sent to ${LENDER.firstName}`);

    await lender.page.goto("/incoming");
    await expect(loanRow(lender.page, TOOL)).toContainText("Request notice sent to you");
  });

  test("an approval sends the borrower one email", async () => {
    await lender.page.goto("/incoming");
    await loanRow(lender.page, TOOL)
      .getByRole("button", { name: /^Approve/ })
      .click();

    const email = await expectOneEmail(BORROWER.email, `Your request for the ${TOOL} is approved`);
    expect(email.text).toContain(`${LENDER.firstName} approved your request`);

    await borrower.page.goto("/requests");
    await expect(loanRow(borrower.page, TOOL)).toContainText("Approval notice sent to you");

    await lender.page.goto("/incoming");
    await loanRow(lender.page, TOOL)
      .getByRole("button", { name: `Mark ${TOOL} as returned` })
      .click();
    await expectOneEmail(BORROWER.email, `Your loan of the ${TOOL} is complete`);
  });

  test("n8n refuses a webhook that is not signed with the shared secret", async () => {
    const forgedTool = toolNameFor("Forged");
    const response = await postLoanEvent(
      {
        key: randomUUID(),
        type: "loan.approved",
        occurredAt: new Date().toISOString(),
        recipient: { email: BORROWER.email, firstName: BORROWER.firstName },
        loan: {
          toolName: forgedTool,
          startDate: "2026-12-01",
          endDate: "2026-12-02",
          counterpartFirstName: "Mallory",
        },
      },
      { validSignature: false },
    );

    expect(response.status).toBe(401);
    expect(await findEmails(BORROWER.email, forgedTool)).toEqual([]);
  });

  test("a validly signed event that Convex never issued sends nothing and reaches the admin as a failed run", async () => {
    const ghostTool = toolNameFor("Ghost");
    const adminConvex = await convexAs(admin.page);
    const startedAt = Date.now();
    const response = await postLoanEvent(
      {
        key: randomUUID(),
        type: "loan.approved",
        occurredAt: new Date().toISOString(),
        recipient: { email: BORROWER.email, firstName: BORROWER.firstName },
        loan: {
          toolName: ghostTool,
          startDate: "2026-12-01",
          endDate: "2026-12-02",
          counterpartFirstName: "Nobody",
        },
      },
      { validSignature: true },
    );
    // The signature is right, so n8n accepts the event. Convex owns the keys and refuses the claim.
    expect(response.status).toBe(202);

    // Wait for a failed run that n8n reported after this test started. An
    // older one from an earlier test must not satisfy the check.
    await expect
      .poll(
        async () => {
          const { errors } = await adminConvex.query(api.admin.automationHealth, {});
          return errors.some(
            (error) =>
              error.reportedAt >= startedAt &&
              error.workflowName === "LendLoop: loan notifications" &&
              error.nodeName === "Report claimed to Convex",
          );
        },
        { message: "the n8n error workflow reports the failed run to Convex", timeout: 45_000 },
      )
      .toBe(true);

    await admin.page.goto("/admin");
    const newestRun = admin.page
      .getByRole("listitem")
      .filter({ hasText: "LendLoop: loan notifications" })
      .first();
    await expect(newestRun).toContainText("Report claimed to Convex");
    expect(await findEmails(BORROWER.email, ghostTool)).toEqual([]);
  });

  test("an overdue loan gets one reminder, and a second run on the same day sends no second one", async () => {
    const loanId = JSON.parse(
      convexRun("seed:overdueLoan", { borrowerEmail: BORROWER.email, daysOverdue: DAYS_OVERDUE }),
    ) as Id<"loans">;
    try {
      const borrowerConvex = await convexAs(borrower.page);
      const loan = (await borrowerConvex.query(api.loans.listMine, {})).find(
        (candidate) => candidate._id === loanId,
      )!;
      const subject = `Reminder: the ${loan.toolName} was due back`;
      const before = (await findEmails(BORROWER.email, subject)).length;

      runOverdueReminders();
      await expect.poll(async () => (await findEmails(BORROWER.email, subject)).length).toBe(before + 1);
      const [reminder] = await findEmails(BORROWER.email, subject);
      expect(reminder.text).toContain(`Hi ${BORROWER.firstName},`);
      // The server counts from its own date, which is the UTC date.
      expect(reminder.text).toContain(`It is now ${DAYS_OVERDUE} days overdue.`);

      // An older, returned loan of the same tool can mention "Overdue" in its
      // activity, so the row is found by its status.
      await borrower.page.goto("/requests");
      const row = borrower.page.locator('li[data-status="approved"]').filter({ hasText: loan.toolName });
      // The page counts from the reader's own date. For some hours of each day
      // that date is not the UTC date, and the page then shows one day more or
      // one day less than the email. So the test counts the way the page does.
      const now = new Date();
      const localToday = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
      const daysOnThePage = Math.round((localToday - Date.parse(loan.endDate)) / MS_PER_DAY);
      await expect(row).toContainText(`${daysOnThePage} days overdue`);
      await expect(row).toContainText("Overdue reminder sent to you");

      runOverdueReminders();
      // Give a wrong second email time to arrive before the count is checked.
      await borrower.page.waitForTimeout(5000);
      expect((await findEmails(BORROWER.email, subject)).length).toBe(before + 1);
    } finally {
      // An admin closes the demo loan, also after a failure, so the tool is free for the next run.
      const adminConvex = await convexAs(admin.page);
      await adminConvex.mutation(api.loans.markReturned, { loanId });
    }
  });
});
