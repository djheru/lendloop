import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { parseIsoDate } from "../../shared/dates";
import type { IsoDate } from "../../shared/dates";
import type { LoanEventTemplate } from "../../shared/notifications";
import { notificationStatusValidator, notificationTemplateValidator } from "../validators";

/** How many ledger entries the app shows on one loan. */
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
 */
export const enqueueLoanEvent = async (
  ctx: MutationCtx,
  input: LoanEventInput,
): Promise<Id<"notifications">> => {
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

const REMINDER_KEY_SEPARATOR = ":";

/** One reminder for each loan on each day. The key makes a second one impossible. */
export const reminderKey = (loanId: Id<"loans">, date: IsoDate): string =>
  `${loanId}${REMINDER_KEY_SEPARATOR}${date}`;

export interface ParsedReminderKey {
  /** Not yet checked against the database. */
  loanId: string;
  date: IsoDate;
}

export const parseReminderKey = (key: string): ParsedReminderKey | null => {
  const parts = key.split(REMINDER_KEY_SEPARATOR);
  if (parts.length !== 2) return null;
  const [loanId, rawDate] = parts;
  const date = parseIsoDate(rawDate);
  if (loanId.length === 0 || date === null) return null;
  return { loanId, date };
};

export const loanActivityValidator = v.object({
  template: notificationTemplateValidator,
  status: notificationStatusValidator,
  /** True if the person who reads this is the recipient of the message. */
  toViewer: v.boolean(),
  at: v.number(),
});

export type LoanActivity = Infer<typeof loanActivityValidator>;

/** The recent automation activity of one loan, newest first. No contact data. */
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
  return rows.map((row) => ({
    template: row.template,
    status: row.status,
    toViewer: row.recipientId === viewer._id,
    at: row.updatedAt,
  }));
};
