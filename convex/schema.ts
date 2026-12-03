import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  loanStatusValidator,
  notificationKindValidator,
  notificationStatusValidator,
  notificationTemplateValidator,
  toolAvailabilityValidator,
  toolCategoryValidator,
  toolConditionValidator,
  userRoleValidator,
} from "./validators";

export default defineSchema({
  /**
   * One row for each person who has signed in. Clerk owns the credentials.
   * This table owns the role, because Convex functions check it on every call
   * inside the same transaction as the data they guard.
   */
  users: defineTable({
    /** The canonical identity key from the Clerk token. */
    tokenIdentifier: v.string(),
    /**
     * The recipient of this person's own notifications. An operator command
     * also names a member by it. No query returns it to a browser.
     */
    email: v.string(),
    name: v.string(),
    /** The only part of the name that other members see. */
    firstName: v.string(),
    role: userRoleValidator,
    trustedLender: v.boolean(),
    /** Kept in step by the tool mutations, so no query has to count rows. */
    listingCount: v.number(),
  })
    .index("by_tokenIdentifier", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
    /**
     * `on_loan` from the moment the owner approves a request until the owner
     * marks the loan as returned. A tool has one approved loan at most.
     */
    availability: toolAvailabilityValidator,
    /** A copy of the approved loan, so list queries need no second read. */
    activeLoan: v.optional(
      v.object({
        loanId: v.id("loans"),
        borrowerId: v.id("users"),
        startDate: v.string(),
        endDate: v.string(),
      }),
    ),
  })
    .index("by_ownerId", ["ownerId"])
    .index("by_category", ["category"])
    .index("by_availability", ["availability"]),

  /** A borrow request and the loan it becomes. `status` is the life cycle. */
  loans: defineTable({
    toolId: v.id("tools"),
    /** A copy of the name, so history stays readable after a listing is deleted. */
    toolName: v.string(),
    lenderId: v.id("users"),
    borrowerId: v.id("users"),
    /** Calendar dates, `YYYY-MM-DD`, both included. */
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatusValidator,
    /** Set when the listing was deleted while this request or loan was open. */
    closedReason: v.optional(v.literal("listing_removed")),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_borrowerId_and_status", ["borrowerId", "status"])
    .index("by_lenderId_and_status", ["lenderId", "status"])
    .index("by_toolId_and_status", ["toolId", "status"])
    .index("by_status_and_endDate", ["status", "endDate"]),

  /**
   * The ledger of every message that n8n sends for LendLoop. It is the outbox
   * for loan events, the idempotency record for n8n, and the source of the
   * automation activity that the app shows on each loan.
   */
  notifications: defineTable({
    /** The idempotency key that Convex and n8n share. Random, so it says nothing to n8n. */
    key: v.string(),
    kind: notificationKindValidator,
    template: notificationTemplateValidator,
    loanId: v.id("loans"),
    recipientId: v.id("users"),
    status: notificationStatusValidator,
    /** For a reminder: the calendar day it belongs to. One reminder for each loan and day. */
    reminderDate: v.optional(v.string()),
    /** How many times Convex tried to deliver the webhook to n8n. */
    dispatchAttempts: v.number(),
    lastError: v.optional(v.string()),
    /** The signed timestamp of the last report from n8n that changed this row. */
    lastReportAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    // Both indexes on `loanId` are needed, because they sort differently. `by_loanId` gives the
    // activity of a loan in the order it happened. The second one finds the reminder of one day.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_loanId", ["loanId"])
    .index("by_loanId_and_reminderDate", ["loanId", "reminderDate"])
    .index("by_status", ["status"])
    .index("by_kind_and_status", ["kind", "status"]),

  /** Failed n8n executions, reported by the n8n error workflow. */
  automationErrors: defineTable({
    executionId: v.string(),
    workflowName: v.string(),
    nodeName: v.optional(v.string()),
    message: v.string(),
  }).index("by_executionId", ["executionId"]),
});
