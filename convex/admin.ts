import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { adminMutation, adminQuery } from "./functions";
import { appError } from "./model/errors";
import { deleteToolAndCloseLoans } from "./model/tools";
import {
  loanStatusValidator,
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
    const result = await ctx.db.query("loans").order("desc").paginate(paginationOpts);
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
      joinedAt: v.number(),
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
      joinedAt: member._creationTime,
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
 * not send, events that never reached n8n, messages that n8n claimed and did
 * not confirm, and failed n8n executions. No recipient data.
 */
export const automationHealth = adminQuery({
  args: {},
  returns: v.object({
    failed: v.array(healthNotificationValidator),
    undeliverable: v.array(healthNotificationValidator),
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
    const [failed, undeliverable, claimed, errors] = await Promise.all([
      loadByStatus(ctx, "failed"),
      loadByStatus(ctx, "undeliverable"),
      loadByStatus(ctx, "claimed"),
      ctx.db.query("automationErrors").order("desc").take(HEALTH_LIMIT),
    ]);
    const [failedViews, undeliverableViews, claimedViews] = await Promise.all([
      toHealthNotifications(ctx, failed),
      toHealthNotifications(ctx, undeliverable),
      toHealthNotifications(ctx, claimed),
    ]);
    return {
      failed: failedViews,
      undeliverable: undeliverableViews,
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
