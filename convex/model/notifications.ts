import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { LoanEventTemplate } from "../../shared/notifications";
import { notificationStatusValidator, notificationTemplateValidator } from "../validators";
import { isDemoNeighbor, reactToLoanEvent } from "./demoNeighbors";

/** How many ledger entries one loan query reads. */
export const ACTIVITY_LIMIT = 6;

export interface LoanEventInput {
  loanId: Id<"loans">;
  recipientId: Id<"users">;
  template: LoanEventTemplate;
}

/**
 * Records that a person must hear about a loan event and schedules the
 * delivery to n8n.
 *
 * The row and the schedule commit with the calling mutation. If the mutation
 * fails, neither exists. If it commits, the delivery is durable. The mutation
 * never calls n8n itself, so a slow or broken n8n cannot fail a user action.
 *
 * The key is random. It names the notification to n8n and says nothing about
 * the loan or the people.
 *
 * A demo neighbor is the one recipient that gets no message. It has no
 * mailbox, so nothing is recorded and nothing goes to n8n. It reacts to the
 * event by itself. See `./demoNeighbors.ts`.
 */
export const enqueueLoanEvent = async (
  ctx: MutationCtx,
  input: LoanEventInput,
): Promise<Id<"notifications"> | null> => {
  const recipient = await ctx.db.get("users", input.recipientId);
  if (recipient !== null && isDemoNeighbor(recipient)) {
    await reactToLoanEvent(ctx, input);
    return null;
  }

  const notificationId = await ctx.db.insert("notifications", {
    key: crypto.randomUUID(),
    kind: "loan_event",
    ...input,
    status: "queued",
    dispatchAttempts: 0,
    updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.automation.dispatch.deliver, { notificationId });
  return notificationId;
};

export const loanActivityValidator = v.object({
  template: notificationTemplateValidator,
  status: notificationStatusValidator,
  /** True if the person who reads this is the recipient of the message. */
  toViewer: v.boolean(),
  at: v.number(),
});

export type LoanActivity = Infer<typeof loanActivityValidator>;

/**
 * The recent automation activity of one loan, newest first. No contact data.
 * A reminder that Convex offered to n8n and that n8n never picked up is not
 * activity, so it is left out.
 */
export const loadLoanActivity = async (
  ctx: QueryCtx,
  loanId: Id<"loans">,
  viewer: Doc<"users">,
): Promise<LoanActivity[]> => {
  const rows = await ctx.db
    .query("notifications")
    .withIndex("by_loanId", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(ACTIVITY_LIMIT);
  return rows
    .filter((row) => !(row.kind === "overdue_reminder" && row.status === "queued"))
    .map((row) => ({
      template: row.template,
      status: row.status,
      toViewer: row.recipientId === viewer._id,
      at: row.updatedAt,
    }));
};
