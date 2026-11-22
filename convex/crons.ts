import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

/** Every day at 03:17 UTC, delete automation records that are past retention. */
crons.cron("prune automation records", "17 3 * * *", internal.automation.maintenance.prune, {});

export default crons;
