import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";

/**
 * Retention. The notification ledger and the error log exist to make
 * automation visible and idempotent. Neither purpose needs old rows, so a
 * daily job deletes them.
 */

const MS_PER_DAY = 86_400_000;
export const NOTIFICATION_RETENTION_DAYS = 90;
export const ERROR_RETENTION_DAYS = 30;
export const PRUNE_BATCH_SIZE = 100;

export const prune = internalMutation({
  args: {},
  returns: v.object({ notifications: v.number(), errors: v.number() }),
  handler: async (ctx) => {
    const now = Date.now();
    const notificationCutoff = now - NOTIFICATION_RETENTION_DAYS * MS_PER_DAY;
    const errorCutoff = now - ERROR_RETENTION_DAYS * MS_PER_DAY;

    const [notifications, errors] = await Promise.all([
      ctx.db
        .query("notifications")
        .withIndex("by_creation_time", (q) => q.lt("_creationTime", notificationCutoff))
        .take(PRUNE_BATCH_SIZE),
      ctx.db
        .query("automationErrors")
        .withIndex("by_creation_time", (q) => q.lt("_creationTime", errorCutoff))
        .take(PRUNE_BATCH_SIZE),
    ]);

    for (const notification of notifications) await ctx.db.delete("notifications", notification._id);
    for (const error of errors) await ctx.db.delete("automationErrors", error._id);

    // A full batch means more rows can be waiting. Continue in a new transaction.
    if (notifications.length === PRUNE_BATCH_SIZE || errors.length === PRUNE_BATCH_SIZE) {
      await ctx.scheduler.runAfter(0, internal.automation.maintenance.prune, {});
    }
    return { notifications: notifications.length, errors: errors.length };
  },
});
