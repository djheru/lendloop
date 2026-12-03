import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internalMutation } from "../_generated/server";
import { daysBetween, parseIsoDate, toIsoDate } from "../../shared/dates";
import { applyReport, REMINDER_TEMPLATE } from "../../shared/notifications";
import { isDemoNeighbor } from "../model/demoNeighbors";
import { notificationStatusValidator, reportableStatusValidator } from "../validators";

/**
 * The database side of the HTTP API that n8n calls. The HTTP actions in
 * `./http.ts` verify the signature and validate the body, then call these
 * internal functions. Nothing here is reachable from the internet directly.
 *
 * One rule holds everywhere in this file: n8n never creates a notification.
 * Convex creates every row, with a random key. n8n can only move a row that
 * Convex gave it through `claimed` to `sent` or `failed`.
 */

/** The most loans in one answer of the overdue endpoint. */
export const MAX_OVERDUE_BATCH = 100;

/** The most loans one call reads to fill an answer. */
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
 * today, most overdue first.
 *
 * For each loan in the answer, a reminder row exists with a random key. A
 * first call today creates the row as `queued`. A later call reuses it. A
 * loan whose reminder for today is `claimed` or `sent` is left out, so a
 * second run on the same day returns only what the first run did not finish.
 * This is a mutation because it writes those rows. It is safe to call again.
 */
export const prepareReminders = internalMutation({
  args: {},
  returns: v.object({ asOf: v.string(), loans: v.array(overdueLoanValidator) }),
  handler: async (ctx) => {
    const now = Date.now();
    const today = toIsoDate(now);
    const loans: OverdueLoan[] = [];
    let scanned = 0;

    const candidates = ctx.db
      .query("loans")
      .withIndex("by_status_and_endDate", (q) => q.eq("status", "approved").lt("endDate", today));

    for await (const loan of candidates) {
      if (loans.length >= MAX_OVERDUE_BATCH || scanned >= MAX_OVERDUE_SCAN) break;
      scanned += 1;

      const reminder = await ctx.db
        .query("notifications")
        .withIndex("by_loanId_and_reminderDate", (q) => q.eq("loanId", loan._id).eq("reminderDate", today))
        .unique();
      if (reminder !== null && (reminder.status === "claimed" || reminder.status === "sent")) continue;

      const [borrower, lender] = await Promise.all([
        ctx.db.get("users", loan.borrowerId),
        ctx.db.get("users", loan.lenderId),
      ]);
      const endDate = parseIsoDate(loan.endDate);
      // A demo neighbor has no mailbox. The app never makes one a borrower, and this holds if a person does.
      if (borrower === null || endDate === null || isDemoNeighbor(borrower)) continue;

      const key = reminder?.key ?? crypto.randomUUID();
      if (reminder === null) {
        await ctx.db.insert("notifications", {
          key,
          kind: "overdue_reminder",
          template: REMINDER_TEMPLATE,
          loanId: loan._id,
          recipientId: loan.borrowerId,
          reminderDate: today,
          status: "queued",
          dispatchAttempts: 0,
          updatedAt: now,
        });
      }

      loans.push({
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
    return { asOf: today, loans };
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
 * `reportedAt` is the timestamp that n8n signed. It orders the reports:
 *
 * - The same report again (n8n retries a call whose answer was lost) gets the
 *   same answer again. A retry never turns an accepted claim into a refusal.
 * - An older report is refused. That stops a captured request that someone
 *   sends again later, and a late retry from a run that a newer run replaced.
 */
export const report = internalMutation({
  args: {
    key: v.string(),
    status: reportableStatusValidator,
    error: v.optional(v.string()),
    reportedAt: v.number(),
  },
  returns: reportResultValidator,
  handler: async (ctx, { key, status, error, reportedAt }) => {
    const notification = await ctx.db
      .query("notifications")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (notification === null) return { found: false as const };

    const lastReportAt = notification.lastReportAt ?? 0;
    if (reportedAt === lastReportAt && status === notification.status) {
      return { found: true as const, accepted: true, status: notification.status };
    }
    if (reportedAt <= lastReportAt) {
      return { found: true as const, accepted: false, status: notification.status };
    }

    // A reminder is for a tool that is still out. If the lender marked the
    // loan as returned after the list was made, n8n must not send it.
    if (notification.kind === "overdue_reminder" && status === "claimed") {
      const loan = await ctx.db.get("loans", notification.loanId);
      if (loan === null || loan.status !== "approved") {
        return { found: true as const, accepted: false, status: notification.status };
      }
    }

    const outcome = applyReport(notification.status, status);
    if (outcome.accepted) {
      await ctx.db.patch("notifications", notification._id, {
        status: outcome.status,
        lastError:
          outcome.status === "failed" ? (error ?? "No detail given.").slice(0, ERROR_MAX_LENGTH) : undefined,
        lastReportAt: reportedAt,
        updatedAt: Date.now(),
      });
    }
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
