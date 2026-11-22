import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import { addDays, daysBetween, parseIsoDate, toIsoDate } from "../../shared/dates";
import { applyReport, firstReport, REMINDER_TEMPLATE } from "../../shared/notifications";
import { parseReminderKey, reminderKey } from "../model/notifications";
import { notificationStatusValidator, reportableStatusValidator } from "../validators";

/**
 * The database side of the HTTP API that n8n calls. The HTTP actions in
 * `./http.ts` verify the signature and validate the body, then call these
 * internal functions. Nothing here is reachable from the internet directly.
 */

/** The most loans in one answer of the overdue endpoint. */
export const MAX_OVERDUE_BATCH = 100;

/** The most loans the overdue query reads to fill one answer. */
export const MAX_OVERDUE_SCAN = 500;

const ERROR_MAX_LENGTH = 300;
const MESSAGE_MAX_LENGTH = 500;

const overdueLoanValidator = v.object({
  key: v.string(),
  recipient: v.object({ email: v.string(), firstName: v.string() }),
  loan: v.object({
    toolName: v.string(),
    endDate: v.string(),
    daysOverdue: v.number(),
    counterpartFirstName: v.string(),
  }),
});

export type OverdueLoan = Infer<typeof overdueLoanValidator>;

/**
 * The approved loans that are past their end date and still need a reminder
 * on `today`, most overdue first.
 *
 * `today` is an argument because a query must not read the clock. A loan with
 * a reminder for `today` that is `claimed` or `sent` is left out, so a second
 * run on the same day returns only what the first run did not finish.
 */
export const listOverdue = internalQuery({
  args: { today: v.string() },
  returns: v.array(overdueLoanValidator),
  handler: async (ctx, args) => {
    const today = parseIsoDate(args.today);
    if (today === null) throw new Error(`"${args.today}" is not a calendar date.`);

    const overdue: OverdueLoan[] = [];
    let scanned = 0;

    const candidates = ctx.db
      .query("loans")
      .withIndex("by_status_and_endDate", (q) => q.eq("status", "approved").lt("endDate", today));

    for await (const loan of candidates) {
      if (overdue.length >= MAX_OVERDUE_BATCH || scanned >= MAX_OVERDUE_SCAN) break;
      scanned += 1;

      const key = reminderKey(loan._id, today);
      const reminder = await ctx.db
        .query("notifications")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique();
      if (reminder !== null && reminder.status !== "failed") continue;

      const [borrower, lender] = await Promise.all([
        ctx.db.get("users", loan.borrowerId),
        ctx.db.get("users", loan.lenderId),
      ]);
      const endDate = parseIsoDate(loan.endDate);
      if (borrower === null || endDate === null) continue;

      overdue.push({
        key,
        recipient: { email: borrower.email, firstName: borrower.firstName },
        loan: {
          toolName: loan.toolName,
          endDate,
          daysOverdue: daysBetween(endDate, today),
          counterpartFirstName: lender?.firstName ?? "A neighbor",
        },
      });
    }
    return overdue;
  },
});

const reportResultValidator = v.union(
  v.object({ found: v.literal(false) }),
  v.object({ found: v.literal(true), accepted: v.boolean(), status: notificationStatusValidator }),
);

/**
 * n8n reports the delivery state of one notification: `claimed` before it
 * sends, then `sent` or `failed`. `applyReport` is the state machine.
 *
 * The first `claimed` report for a reminder key creates the ledger row. The
 * key names a loan and a date, and both are checked here: n8n cannot create a
 * reminder for a loan that is not overdue.
 */
export const report = internalMutation({
  args: { key: v.string(), status: reportableStatusValidator, error: v.optional(v.string()) },
  returns: reportResultValidator,
  handler: async (ctx, { key, status, error }) => {
    const now = Date.now();
    const existing = await ctx.db
      .query("notifications")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();

    if (existing !== null) {
      const outcome = applyReport(existing.status, status);
      if (outcome.accepted) {
        await ctx.db.patch("notifications", existing._id, {
          status: outcome.status,
          lastError:
            outcome.status === "failed"
              ? (error ?? "No detail given.").slice(0, ERROR_MAX_LENGTH)
              : undefined,
          updatedAt: now,
        });
      }
      return { found: true as const, ...outcome };
    }

    const outcome = firstReport(status);
    const parsed = parseReminderKey(key);
    if (outcome === null || parsed === null) return { found: false as const };

    const today = toIsoDate(now);
    // A run that starts just before midnight UTC reports just after it.
    const isCurrentDate = parsed.date === today || parsed.date === addDays(today, -1);
    const loanId = ctx.db.normalizeId("loans", parsed.loanId);
    const loan = loanId === null ? null : await ctx.db.get("loans", loanId);
    if (!isCurrentDate || loan === null || loan.status !== "approved" || loan.endDate >= parsed.date) {
      return { found: false as const };
    }

    await ctx.db.insert("notifications", {
      key,
      kind: "overdue_reminder",
      template: REMINDER_TEMPLATE,
      loanId: loan._id,
      recipientId: loan.borrowerId,
      status: outcome.status,
      dispatchAttempts: 0,
      updatedAt: now,
    });
    return { found: true as const, ...outcome };
  },
});

/**
 * The n8n error workflow reports a failed execution. The execution ID is the
 * idempotency key: a retry of the report records nothing twice.
 */
export const recordError = internalMutation({
  args: {
    executionId: v.string(),
    workflowName: v.string(),
    nodeName: v.optional(v.string()),
    message: v.string(),
  },
  returns: v.object({ recorded: v.boolean() }),
  handler: async (ctx, { executionId, workflowName, nodeName, message }) => {
    const existing = await ctx.db
      .query("automationErrors")
      .withIndex("by_executionId", (q) => q.eq("executionId", executionId))
      .unique();
    if (existing !== null) return { recorded: false };

    await ctx.db.insert("automationErrors", {
      executionId,
      workflowName,
      ...(nodeName === undefined ? {} : { nodeName }),
      message: message.slice(0, MESSAGE_MAX_LENGTH),
    });
    console.error("n8n reported a failed execution", { executionId, workflowName, nodeName });
    return { recorded: true };
  },
});
