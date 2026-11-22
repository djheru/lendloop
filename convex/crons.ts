import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

/** Every day at 03:17 UTC, delete automation records that are past retention. */
crons.cron("prune automation records", "17 3 * * *", internal.automation.maintenance.prune, {});

/** Every 15 minutes, restart loan events whose delivery run was lost. */
crons.interval("restart stuck loan events", { minutes: 15 }, internal.automation.dispatch.sweep, {});

export default crons;
