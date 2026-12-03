import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "../_generated/api";
import { env, internalAction, internalMutation, internalQuery } from "../_generated/server";
import { literals } from "convex-helpers/validators";
import { LOAN_EVENT_TEMPLATES, STUCK_QUEUED_AFTER_MS } from "../../shared/notifications";
import {
  sign,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  usableSecret,
  webhookSigningString,
} from "../lib/signature";
import { isRedirect, webhookUrlProblem } from "../lib/webhookUrl";
import { isDemoNeighbor } from "../model/demoNeighbors";

/**
 * Delivery of loan events from Convex to n8n: the outbox worker.
 *
 * A mutation writes a `queued` notification and schedules `deliver`. The
 * action sends one signed webhook. Convex does not retry an action, so every
 * failure is recorded by a mutation that schedules the next attempt itself.
 * After the last attempt the notification is `undeliverable` and an admin
 * sees it in the app. No failure is silent.
 */

export const MAX_DISPATCH_ATTEMPTS = 5;
const BACKOFF_BASE_MS = 30_000;
const BACKOFF_FACTOR = 4;
const REQUEST_TIMEOUT_MS = 10_000;
const ERROR_MAX_LENGTH = 300;

/**
 * With these answers n8n says that the request itself is wrong. The same
 * bytes cannot succeed later, so Convex does not retry. Every other failure
 * can pass: n8n restarts, a workflow that is not published yet, a busy host.
 */
const PERMANENT_FAILURE_STATUSES: readonly number[] = [400, 413, 422];

/** Wait before the next attempt: 30 s, 2 min, 8 min, 32 min. */
export const backoffMs = (failedAttempts: number): number =>
  BACKOFF_BASE_MS * BACKOFF_FACTOR ** (failedAttempts - 1);

/**
 * The webhook body. It carries only what the message needs: no user IDs, no
 * loan ID, no family names, no contact details of the other party.
 */
const payloadValidator = v.object({
  key: v.string(),
  type: literals(...LOAN_EVENT_TEMPLATES),
  occurredAt: v.string(),
  recipient: v.object({ email: v.string(), firstName: v.string() }),
  loan: v.object({
    toolName: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    counterpartFirstName: v.string(),
  }),
});

export type LoanEventPayload = Infer<typeof payloadValidator>;

const jobValidator = v.union(
  v.object({ kind: v.literal("skip") }),
  v.object({ kind: v.literal("invalid"), reason: v.string() }),
  v.object({ kind: v.literal("send"), payload: payloadValidator }),
);

type DispatchJob = Infer<typeof jobValidator>;

/**
 * Builds the webhook body at send time from current data. The ledger row
 * stores references only, so no copy of an email address waits in a queue.
 */
export const getJob = internalQuery({
  args: { notificationId: v.id("notifications") },
  returns: jobValidator,
  handler: async (ctx, { notificationId }) => {
    const notification = await ctx.db.get("notifications", notificationId);
    if (notification === null || notification.status !== "queued") return { kind: "skip" as const };
    if (notification.template === "loan.overdue") return { kind: "skip" as const };

    const [loan, recipient] = await Promise.all([
      ctx.db.get("loans", notification.loanId),
      ctx.db.get("users", notification.recipientId),
    ]);
    if (loan === null || recipient === null) {
      return { kind: "invalid" as const, reason: "The loan or the recipient no longer exists." };
    }
    // New events never get this far: see `enqueueLoanEvent`. This stops a row
    // that an older version recorded, when an admin or the sweep sends it again.
    if (isDemoNeighbor(recipient)) {
      return { kind: "invalid" as const, reason: "The recipient is a demo neighbor, who gets no email." };
    }

    const counterpartId = recipient._id === loan.lenderId ? loan.borrowerId : loan.lenderId;
    const counterpart = await ctx.db.get("users", counterpartId);

    return {
      kind: "send" as const,
      payload: {
        key: notification.key,
        type: notification.template,
        occurredAt: new Date(notification._creationTime).toISOString(),
        recipient: { email: recipient.email, firstName: recipient.firstName },
        loan: {
          toolName: loan.toolName,
          startDate: loan.startDate,
          endDate: loan.endDate,
          counterpartFirstName: counterpart?.firstName ?? "A neighbor",
        },
      },
    };
  },
});

/** n8n accepted the webhook. */
export const markDispatched = internalMutation({
  args: { notificationId: v.id("notifications") },
  returns: v.null(),
  handler: async (ctx, { notificationId }) => {
    const notification = await ctx.db.get("notifications", notificationId);
    // n8n can report `claimed` before this mutation runs. Never move a state backward.
    if (notification === null || notification.status !== "queued") return null;
    await ctx.db.patch("notifications", notificationId, {
      status: "dispatched",
      dispatchAttempts: notification.dispatchAttempts + 1,
      lastError: undefined,
      updatedAt: Date.now(),
    });
    return null;
  },
});

/** One attempt failed. Schedules the next attempt, or gives up visibly. */
export const recordFailure = internalMutation({
  args: { notificationId: v.id("notifications"), error: v.string(), canRetry: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { notificationId, error, canRetry }) => {
    const notification = await ctx.db.get("notifications", notificationId);
    if (notification === null || notification.status !== "queued") return null;

    const attempts = notification.dispatchAttempts + 1;
    const willRetry = canRetry && attempts < MAX_DISPATCH_ATTEMPTS;
    const lastError = error.slice(0, ERROR_MAX_LENGTH);

    await ctx.db.patch("notifications", notificationId, {
      status: willRetry ? "queued" : "undeliverable",
      dispatchAttempts: attempts,
      lastError,
      updatedAt: Date.now(),
    });

    if (willRetry) {
      await ctx.scheduler.runAfter(backoffMs(attempts), internal.automation.dispatch.deliver, {
        notificationId,
      });
      console.warn("Webhook delivery failed and will be retried", {
        notificationId,
        attempts,
        error: lastError,
      });
    } else {
      console.error("Webhook delivery failed for the last time", {
        notificationId,
        attempts,
        error: lastError,
      });
    }
    return null;
  },
});

const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const postWebhook = async (url: string, secret: string, payload: LoanEventPayload): Promise<Response> => {
  const rawBody = JSON.stringify(payload);
  const timestamp = String(Date.now());
  const signature = await sign(secret, webhookSigningString(timestamp, rawBody));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [TIMESTAMP_HEADER]: timestamp,
        [SIGNATURE_HEADER]: signature,
      },
      // The signature covers these exact bytes.
      body: rawBody,
      // The signed body goes to the address in N8N_WEBHOOK_URL and to no other.
      redirect: "manual",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
};

/** Sends one signed webhook to n8n and records the outcome. */
export const deliver = internalAction({
  args: { notificationId: v.id("notifications") },
  returns: v.null(),
  handler: async (ctx, { notificationId }): Promise<null> => {
    // The annotation breaks the type cycle of a function that calls its own module.
    const job: DispatchJob = await ctx.runQuery(internal.automation.dispatch.getJob, { notificationId });
    if (job.kind === "skip") return null;

    const fail = async (error: string, canRetry: boolean): Promise<null> => {
      await ctx.runMutation(internal.automation.dispatch.recordFailure, { notificationId, error, canRetry });
      return null;
    };

    if (job.kind === "invalid") return await fail(job.reason, false);

    const url = env.N8N_WEBHOOK_URL;
    const secret = usableSecret(env.LENDLOOP_WEBHOOK_SECRET);
    if (!url || secret === null) {
      return await fail(
        "N8N_WEBHOOK_URL or LENDLOOP_WEBHOOK_SECRET is not set on the Convex deployment.",
        false,
      );
    }

    // A wrong address is a setting to correct. A new attempt cannot help.
    const urlProblem = webhookUrlProblem(url);
    if (urlProblem !== null) return await fail(urlProblem, false);

    try {
      const response = await postWebhook(url, secret, job.payload);
      if (isRedirect(response)) {
        return await fail(
          "n8n answered with a redirect, and Convex does not follow one. Set N8N_WEBHOOK_URL to the final address.",
          false,
        );
      }
      if (!response.ok) {
        const canRetry = !PERMANENT_FAILURE_STATUSES.includes(response.status);
        return await fail(`n8n answered with HTTP ${response.status}.`, canRetry);
      }
    } catch (error) {
      return await fail(`n8n is not reachable: ${describeError(error)}`, true);
    }

    await ctx.runMutation(internal.automation.dispatch.markDispatched, { notificationId });
    return null;
  },
});

/** How many stuck loan events one sweep starts again. */
export const SWEEP_BATCH_SIZE = 50;

/**
 * Starts a new delivery for loan events that are stuck in `queued`.
 *
 * Convex runs a scheduled action at most one time. If the platform stops
 * `deliver` before it records a result, the event stays `queued` with no run
 * that will ever pick it up. A cron job calls this sweep. An event that has
 * waited longer than the longest backoff has lost its run, so it gets a new
 * one. A second delivery of the same event is safe: n8n must claim the key
 * before it sends.
 */
export const sweep = internalMutation({
  args: {},
  returns: v.object({ restarted: v.number() }),
  handler: async (ctx) => {
    const cutoff = Date.now() - STUCK_QUEUED_AFTER_MS;
    // Oldest first, so the stuck events come before the ones that just arrived.
    const queued = await ctx.db
      .query("notifications")
      .withIndex("by_kind_and_status", (q) => q.eq("kind", "loan_event").eq("status", "queued"))
      .take(SWEEP_BATCH_SIZE);
    const stuck = queued.filter((notification) => notification.updatedAt < cutoff);

    for (const notification of stuck) {
      await ctx.db.patch("notifications", notification._id, { updatedAt: Date.now() });
      await ctx.scheduler.runAfter(0, internal.automation.dispatch.deliver, {
        notificationId: notification._id,
      });
    }
    if (stuck.length > 0)
      console.warn("Restarted the delivery of stuck loan events", { count: stuck.length });
    return { restarted: stuck.length };
  },
});
