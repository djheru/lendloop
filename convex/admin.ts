import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { toIsoDate } from "../shared/dates";
import { STALLED_AFTER_MS } from "../shared/notifications";
import { adminMutation, adminQuery } from "./functions";
import { appError } from "./model/errors";
import { requireBoundedPage, requireBoundedResult } from "./model/pagination";
import { deleteToolAndCloseLoans } from "./model/tools";
import {
  loanStatusValidator,
  notificationKindValidator,
  notificationStatusValidator,
  notificationTemplateValidator,
  userRoleValidator,
} from "./validators";

/**
 * Functions for the `admin` role. Every function here is built with
 * `adminQuery` or `adminMutation`, which reject any caller who is not an
 * admin before the handler runs.
 */

const MEMBER_LIMIT = 200;
const HEALTH_LIMIT = 20;
const UNKNOWN_MEMBER = "A former member";

const adminLoanValidator = v.object({
  _id: v.id("loans"),
  toolName: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  status: loanStatusValidator,
  closedReason: v.union(v.null(), v.literal("listing_removed")),
  requestedAt: v.number(),
  lenderName: v.string(),
  borrowerName: v.string(),
});

/** Reads each member one time and returns a lookup of their full names. */
const loadNames = async (ctx: QueryCtx, userIds: Id<"users">[]): Promise<(userId: Id<"users">) => string> => {
  const uniqueIds = [...new Set(userIds)];
  const users = await Promise.all(uniqueIds.map((userId) => ctx.db.get("users", userId)));
  const names = new Map(uniqueIds.map((userId, index) => [userId, users[index]?.name]));
  return (userId) => names.get(userId) ?? UNKNOWN_MEMBER;
};

/** Every loan, newest first. Names only, no contact details. */
export const listLoans = adminQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(adminLoanValidator),
  handler: async (ctx, { paginationOpts }) => {
    requireBoundedPage(paginationOpts);
    const result = requireBoundedResult(await ctx.db.query("loans").order("desc").paginate(paginationOpts));
    const nameOf = await loadNames(
      ctx,
      result.page.flatMap((loan) => [loan.lenderId, loan.borrowerId]),
    );
    return {
      ...result,
      page: result.page.map((loan) => ({
        _id: loan._id,
        toolName: loan.toolName,
        startDate: loan.startDate,
        endDate: loan.endDate,
        status: loan.status,
        closedReason: loan.closedReason ?? null,
        requestedAt: loan._creationTime,
        lenderName: nameOf(loan.lenderId),
        borrowerName: nameOf(loan.borrowerId),
      })),
    };
  },
});

/** The members, newest first, for the Trusted Lender control. */
export const listMembers = adminQuery({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("users"),
      name: v.string(),
      role: userRoleValidator,
      trustedLender: v.boolean(),
      listingCount: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const members = await ctx.db.query("users").order("desc").take(MEMBER_LIMIT);
    return members.map((member) => ({
      _id: member._id,
      name: member.name,
      role: member.role,
      trustedLender: member.trustedLender,
      listingCount: member.listingCount,
    }));
  },
});

/** Give or take away the Trusted Lender mark. */
export const setTrustedLender = adminMutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { userId, trusted }) => {
    const member = await ctx.db.get("users", userId);
    if (member === null) throw appError("NOT_FOUND", "This member no longer exists.");
    if (member.trustedLender !== trusted) {
      await ctx.db.patch("users", member._id, { trustedLender: trusted });
      console.info("Trusted Lender changed", { adminId: ctx.user._id, userId, trusted });
    }
    return null;
  },
});

/** Remove any listing, in any state. An active loan on it is closed. */
export const removeTool = adminMutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    const tool = await ctx.db.get("tools", toolId);
    if (tool === null) throw appError("NOT_FOUND", "This listing no longer exists.");
    await deleteToolAndCloseLoans(ctx, tool, { closeActiveLoan: true });
    console.info("Listing removed by an admin", { adminId: ctx.user._id, toolId, ownerId: tool.ownerId });
    return null;
  },
});

const healthNotificationValidator = v.object({
  _id: v.id("notifications"),
  kind: notificationKindValidator,
  /** For a reminder: the day it belongs to. The admin page drops reminders of earlier days. */
  reminderDate: v.union(v.null(), v.string()),
  template: notificationTemplateValidator,
  status: notificationStatusValidator,
  toolName: v.string(),
  lastError: v.union(v.null(), v.string()),
  updatedAt: v.number(),
});

const toHealthNotifications = async (ctx: QueryCtx, rows: Doc<"notifications">[]) => {
  const loans = await Promise.all(rows.map((row) => ctx.db.get("loans", row.loanId)));
  return rows.map((row, index) => ({
    _id: row._id,
    kind: row.kind,
    reminderDate: row.reminderDate ?? null,
    template: row.template,
    status: row.status,
    toolName: loans[index]?.toolName ?? "A deleted loan",
    lastError: row.lastError ?? null,
    updatedAt: row.updatedAt,
  }));
};

const loadByStatus = (ctx: QueryCtx, status: Doc<"notifications">["status"]) =>
  ctx.db
    .query("notifications")
    .withIndex("by_status", (q) => q.eq("status", status))
    .order("desc")
    .take(HEALTH_LIMIT);

/**
 * What needs an admin's attention in the automation: messages that n8n could
 * not send, events that never reached n8n, and failed n8n executions. No
 * recipient data.
 *
 * `dispatched` and `claimed` are normal for a few seconds while a message is
 * on its way. A row that stays there means n8n stopped halfway. A query
 * cannot read the clock, so the admin page decides what is old.
 */
export const automationHealth = adminQuery({
  args: {},
  returns: v.object({
    failed: v.array(healthNotificationValidator),
    undeliverable: v.array(healthNotificationValidator),
    dispatched: v.array(healthNotificationValidator),
    claimed: v.array(healthNotificationValidator),
    errors: v.array(
      v.object({
        _id: v.id("automationErrors"),
        workflowName: v.string(),
        nodeName: v.union(v.null(), v.string()),
        message: v.string(),
        reportedAt: v.number(),
      }),
    ),
  }),
  handler: async (ctx) => {
    const [failed, undeliverable, dispatched, claimed, errors] = await Promise.all([
      loadByStatus(ctx, "failed"),
      loadByStatus(ctx, "undeliverable"),
      loadByStatus(ctx, "dispatched"),
      loadByStatus(ctx, "claimed"),
      ctx.db.query("automationErrors").order("desc").take(HEALTH_LIMIT),
    ]);
    const [failedViews, undeliverableViews, dispatchedViews, claimedViews] = await Promise.all([
      toHealthNotifications(ctx, failed),
      toHealthNotifications(ctx, undeliverable),
      toHealthNotifications(ctx, dispatched),
      toHealthNotifications(ctx, claimed),
    ]);
    return {
      failed: failedViews,
      undeliverable: undeliverableViews,
      dispatched: dispatchedViews,
      claimed: claimedViews,
      errors: errors.map((error) => ({
        _id: error._id,
        workflowName: error.workflowName,
        nodeName: error.nodeName ?? null,
        message: error.message,
        reportedAt: error._creationTime,
      })),
    };
  },
});

/** These states end by themselves in seconds. An admin can step in only after they stall. */
const IN_FLIGHT_STATUSES: ReadonlyArray<Doc<"notifications">["status"]> = ["dispatched", "claimed"];
const RETRYABLE_STATUSES: ReadonlyArray<Doc<"notifications">["status"]> = [
  "failed",
  "undeliverable",
  ...IN_FLIGHT_STATUSES,
];

/**
 * Lets a message that did not go out try again. An admin decides this,
 * because for a message that n8n started and never confirmed, a second try
 * can reach the person twice.
 *
 * - A loan event goes back to `queued` and Convex sends the webhook again
 *   with the same key.
 * - A reminder of today becomes `failed`, which lets the next reminder run
 *   claim it. A reminder of an earlier day is over: today has its own.
 *
 * The rules are checked here, on the server. The admin page hides the button
 * for the same cases, and that is for clarity only.
 */
export const retryNotification = adminMutation({
  args: { notificationId: v.id("notifications") },
  returns: v.null(),
  handler: async (ctx, { notificationId }) => {
    const now = Date.now();
    const notification = await ctx.db.get("notifications", notificationId);
    if (notification === null) throw appError("NOT_FOUND", "This message no longer exists.");
    if (!RETRYABLE_STATUSES.includes(notification.status)) {
      throw appError("CONFLICT", "This message was sent or is already waiting to go out.");
    }
    if (
      IN_FLIGHT_STATUSES.includes(notification.status) &&
      now - notification.updatedAt <= STALLED_AFTER_MS
    ) {
      throw appError(
        "CONFLICT",
        "This message is on its way. Try again in 10 minutes if it does not arrive.",
      );
    }

    if (notification.kind === "overdue_reminder") {
      if (notification.reminderDate !== toIsoDate(now)) {
        throw appError(
          "CONFLICT",
          "This reminder is from an earlier day. The next reminder run sends a new one.",
        );
      }
      await ctx.db.patch("notifications", notificationId, {
        status: "failed",
        lastError: "Released by an admin for another try.",
        updatedAt: now,
      });
    } else {
      await ctx.db.patch("notifications", notificationId, {
        status: "queued",
        dispatchAttempts: 0,
        lastError: undefined,
        updatedAt: now,
      });
      await ctx.scheduler.runAfter(0, internal.automation.dispatch.deliver, { notificationId });
    }
    console.info("Notification released for another try", { adminId: ctx.user._id, notificationId });
    return null;
  },
});
