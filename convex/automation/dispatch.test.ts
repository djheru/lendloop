import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
  MIN_SECRET_LENGTH,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verify,
  webhookSigningString,
} from "../lib/signature";
import { JUNE_12_TO_14, listTool, NOW, runScheduled, setup, signIn } from "../test.setup";
import type { TestConvex } from "../test.setup";
import { STUCK_QUEUED_AFTER_MS } from "../../shared/notifications";
import { backoffMs, MAX_DISPATCH_ATTEMPTS, SWEEP_BATCH_SIZE } from "./dispatch";

const WEBHOOK_URL = "https://n8n.lendloop.test/webhook/lendloop/loan-events";
const SECRET = "w".repeat(MIN_SECRET_LENGTH);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const configure = (): void => {
  vi.stubEnv("N8N_WEBHOOK_URL", WEBHOOK_URL);
  vi.stubEnv("LENDLOOP_WEBHOOK_SECRET", SECRET);
};

/** n8n answers with these statuses in order, then repeats the last one. */
const n8nAnswers = (...statuses: number[]) => {
  let call = 0;
  const mock = vi.fn<typeof fetch>(async () => {
    const status = statuses[Math.min(call, statuses.length - 1)];
    call += 1;
    return new Response(null, { status });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
};

/** Ada lists a drill and Sam asks to borrow it. That queues one event for Ada. */
const openRequest = async (t: TestConvex) => {
  const ada = await signIn(t, "ada");
  const sam = await signIn(t, "sam");
  const toolId = await listTool(ada);
  const loanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
  const notificationId = await t.run(async (ctx) => {
    const row = await ctx.db
      .query("notifications")
      .withIndex("by_loanId", (q) => q.eq("loanId", loanId))
      .unique();
    return row!._id;
  });
  return { ada, sam, toolId, loanId, notificationId };
};

const getNotification = (t: TestConvex, notificationId: Id<"notifications">) =>
  t.run((ctx) => ctx.db.get("notifications", notificationId));

/** Runs the scheduled functions that are due now, and no retry after that. */
const runDue = async (t: TestConvex): Promise<void> => {
  vi.runAllTimers();
  await t.finishInProgressScheduledFunctions();
};

describe("delivery of a loan event to n8n", () => {
  it("sends one signed webhook and marks the notification as dispatched", async () => {
    const t = setup();
    configure();
    const fetchMock = n8nAnswers(202);
    const { notificationId } = await openRequest(t);

    await runScheduled(t);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    const rawBody = init?.body as string;
    expect(url).toBe(WEBHOOK_URL);
    expect(init?.method).toBe("POST");
    expect(
      await verify({
        secret: SECRET,
        timestampHeader: headers[TIMESTAMP_HEADER],
        signatureHeader: headers[SIGNATURE_HEADER],
        signingString: (timestamp) => webhookSigningString(timestamp, rawBody),
        now: Date.now(),
      }),
    ).toEqual({ ok: true });
    expect(await getNotification(t, notificationId)).toMatchObject({
      status: "dispatched",
      dispatchAttempts: 1,
    });
  });

  it("sends only the fields that the message needs", async () => {
    const t = setup();
    configure();
    const fetchMock = n8nAnswers(202);
    const { ada, sam, loanId, toolId } = await openRequest(t);

    await runScheduled(t);

    const rawBody = fetchMock.mock.calls[0][1]?.body as string;
    // toStrictEqual fails on any extra key.
    expect(JSON.parse(rawBody)).toStrictEqual({
      key: expect.stringMatching(UUID),
      type: "loan.requested",
      occurredAt: expect.stringMatching(/^2026-06-10T12:00:00\.\d{3}Z$/),
      recipient: { email: "ada@example.com", firstName: "Ada" },
      loan: { toolName: "Cordless drill", ...JUNE_12_TO_14, counterpartFirstName: "Sam" },
    });
    for (const secretOrIdentifier of [
      "Lovelace",
      "Carter",
      "sam@example.com",
      ada.userId,
      sam.userId,
      loanId,
      toolId,
      "18 V",
    ]) {
      expect(rawBody).not.toContain(secretOrIdentifier);
    }
  });

  it("addresses each event to the right person and names the other one", async () => {
    const t = setup();
    configure();
    const fetchMock = n8nAnswers(202);
    const { ada, sam, loanId } = await openRequest(t);
    await ada.as.mutation(api.loans.approve, { loanId });
    await ada.as.mutation(api.loans.markReturned, { loanId });
    void sam;

    await runScheduled(t);

    const sent = fetchMock.mock.calls.map(([, init]) => JSON.parse(init?.body as string));
    const addressed = sent.map((body) => [
      body.type,
      body.recipient.firstName,
      body.loan.counterpartFirstName,
    ]);
    // The three deliveries run at the same time, and each one signs its body
    // first. The order in which they reach n8n is not fixed, so it is not checked.
    expect(addressed).toHaveLength(3);
    expect(addressed).toEqual(
      expect.arrayContaining([
        ["loan.requested", "Ada", "Sam"],
        ["loan.approved", "Sam", "Ada"],
        ["loan.returned", "Sam", "Ada"],
      ]),
    );
  });

  it("does not send again once n8n accepted the event", async () => {
    const t = setup();
    configure();
    const fetchMock = n8nAnswers(202);
    const { notificationId } = await openRequest(t);
    await runScheduled(t);

    await t.action(internal.automation.dispatch.deliver, { notificationId });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("a failed delivery", () => {
  it("is recorded and scheduled again after the backoff", async () => {
    const t = setup();
    configure();
    n8nAnswers(500);
    const { notificationId } = await openRequest(t);

    await runDue(t);

    expect(await getNotification(t, notificationId)).toMatchObject({
      status: "queued",
      dispatchAttempts: 1,
      lastError: "n8n answered with HTTP 500.",
    });
    const pending = await t.run(async (ctx) => {
      const jobs = await ctx.db.system.query("_scheduled_functions").collect();
      return jobs.filter((job) => job.state.kind === "pending");
    });
    expect(pending).toHaveLength(1);
    expect(pending[0].scheduledTime - Date.now()).toBeGreaterThan(backoffMs(1) - 1000);
    expect(pending[0].scheduledTime - Date.now()).toBeLessThanOrEqual(backoffMs(1));
  });

  it("succeeds when n8n comes back, and the old error is cleared", async () => {
    const t = setup();
    configure();
    const fetchMock = n8nAnswers(503, 502, 202);
    const { notificationId } = await openRequest(t);

    await runScheduled(t);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const notification = await getNotification(t, notificationId);
    expect(notification).toMatchObject({ status: "dispatched", dispatchAttempts: 3 });
    expect(notification?.lastError).toBeUndefined();
  });

  it("stops after the last attempt and stays visible as undeliverable", async () => {
    const t = setup();
    configure();
    const fetchMock = n8nAnswers(500);
    const { notificationId } = await openRequest(t);

    await runScheduled(t);

    expect(fetchMock).toHaveBeenCalledTimes(MAX_DISPATCH_ATTEMPTS);
    expect(await getNotification(t, notificationId)).toMatchObject({
      status: "undeliverable",
      dispatchAttempts: MAX_DISPATCH_ATTEMPTS,
      lastError: "n8n answered with HTTP 500.",
    });
  });

  it.each([400, 413, 422])(
    "does not retry when n8n says the request itself is wrong (HTTP %d)",
    async (status) => {
      const t = setup();
      configure();
      const fetchMock = n8nAnswers(status);
      const { notificationId } = await openRequest(t);

      await runScheduled(t);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(await getNotification(t, notificationId)).toMatchObject({
        status: "undeliverable",
        dispatchAttempts: 1,
        lastError: `n8n answered with HTTP ${status}.`,
      });
    },
  );

  it.each([401, 404, 429, 503])("retries when n8n can recover (HTTP %d)", async (status) => {
    const t = setup();
    configure();
    n8nAnswers(status);
    const { notificationId } = await openRequest(t);

    await runDue(t);

    expect((await getNotification(t, notificationId))?.status).toBe("queued");
  });

  it("waits longer before each new attempt", () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([30_000, 120_000, 480_000, 1_920_000]);
  });

  it("treats a network error like any other failure", async () => {
    const t = setup();
    configure();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new Error("connect ECONNREFUSED")));
    const { notificationId } = await openRequest(t);

    await runDue(t);

    expect(await getNotification(t, notificationId)).toMatchObject({
      status: "queued",
      lastError: "n8n is not reachable: connect ECONNREFUSED",
    });
  });

  it("describes a failure that is not an Error object", async () => {
    const t = setup();
    configure();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue("socket hang up"));
    const { notificationId } = await openRequest(t);

    await runDue(t);

    expect((await getNotification(t, notificationId))?.lastError).toBe(
      "n8n is not reachable: socket hang up",
    );
  });

  it("gives up on a request that n8n does not answer in time", async () => {
    const t = setup();
    configure();
    const hang: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("The request timed out")));
      });
    vi.stubGlobal("fetch", vi.fn(hang));
    const { notificationId } = await openRequest(t);

    await runScheduled(t);

    expect(await getNotification(t, notificationId)).toMatchObject({
      status: "undeliverable",
      lastError: "n8n is not reachable: The request timed out",
    });
  });

  it("keeps a long error message short", async () => {
    const t = setup();
    configure();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new Error("x".repeat(1000))));
    const { notificationId } = await openRequest(t);

    await runDue(t);

    expect((await getNotification(t, notificationId))?.lastError).toHaveLength(300);
  });
});

describe("a delivery that cannot work", () => {
  it.each([
    ["the URL is not set", { LENDLOOP_WEBHOOK_SECRET: SECRET }],
    ["the secret is not set", { N8N_WEBHOOK_URL: WEBHOOK_URL }],
    ["the secret is too short", { N8N_WEBHOOK_URL: WEBHOOK_URL, LENDLOOP_WEBHOOK_SECRET: "short" }],
  ])("is undeliverable at once when %s, and calls nothing", async (_label, env) => {
    const t = setup();
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const fetchMock = n8nAnswers(202);
    const { notificationId } = await openRequest(t);

    await runScheduled(t);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await getNotification(t, notificationId)).toMatchObject({
      status: "undeliverable",
      dispatchAttempts: 1,
      lastError: expect.stringContaining("is not set"),
    });
  });

  it("is undeliverable at once for a plain HTTP address of a host that is not local, and calls nothing", async () => {
    const t = setup();
    vi.stubEnv("N8N_WEBHOOK_URL", "http://n8n.example.com/webhook/lendloop/loan-events");
    vi.stubEnv("LENDLOOP_WEBHOOK_SECRET", SECRET);
    const fetchMock = n8nAnswers(202);
    const { notificationId } = await openRequest(t);

    await runScheduled(t);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await getNotification(t, notificationId)).toMatchObject({
      status: "undeliverable",
      dispatchAttempts: 1,
      lastError: "N8N_WEBHOOK_URL must use https:// for a host that is not local.",
    });
  });

  it("does not follow a redirect: the signed event goes to one address only", async () => {
    const t = setup();
    configure();
    const fetchMock = n8nAnswers(302);
    const { notificationId } = await openRequest(t);

    await runScheduled(t);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.redirect).toBe("manual");
    expect(await getNotification(t, notificationId)).toMatchObject({
      status: "undeliverable",
      dispatchAttempts: 1,
      lastError: expect.stringContaining("Convex does not follow one"),
    });
  });

  it("is undeliverable when the recipient no longer exists", async () => {
    const t = setup();
    configure();
    const fetchMock = n8nAnswers(202);
    const { ada, notificationId } = await openRequest(t);
    await t.run((ctx) => ctx.db.delete("users", ada.userId));

    await runScheduled(t);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await getNotification(t, notificationId)).toMatchObject({
      status: "undeliverable",
      lastError: "The loan or the recipient no longer exists.",
    });
  });

  it("still sends when only the other party is gone, without a name", async () => {
    const t = setup();
    configure();
    const fetchMock = n8nAnswers(202);
    const { sam } = await openRequest(t);
    await t.run((ctx) => ctx.db.delete("users", sam.userId));

    await runScheduled(t);

    const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(body.loan.counterpartFirstName).toBe("A neighbor");
  });
});

describe("the state of a notification", () => {
  it("is not sent if it is no longer queued", async () => {
    const t = setup();
    configure();
    const fetchMock = n8nAnswers(202);
    const { notificationId } = await openRequest(t);
    await t.run((ctx) => ctx.db.patch("notifications", notificationId, { status: "claimed" }));

    await runScheduled(t);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is not sent through the webhook if it is a reminder", async () => {
    const t = setup();
    const { notificationId } = await openRequest(t);
    await t.run((ctx) => ctx.db.patch("notifications", notificationId, { template: "loan.overdue" }));

    expect(await t.query(internal.automation.dispatch.getJob, { notificationId })).toEqual({ kind: "skip" });
  });

  it("never moves backward when n8n claimed it before the webhook call returned", async () => {
    const t = setup();
    const { notificationId } = await openRequest(t);
    await t.run((ctx) => ctx.db.patch("notifications", notificationId, { status: "claimed" }));

    await t.mutation(internal.automation.dispatch.markDispatched, { notificationId });
    await t.mutation(internal.automation.dispatch.recordFailure, {
      notificationId,
      error: "late",
      canRetry: true,
    });

    const notification = await getNotification(t, notificationId);
    expect(notification).toMatchObject({ status: "claimed", dispatchAttempts: 0 });
    expect(notification?.lastError).toBeUndefined();
  });

  it("ignores a notification that was deleted", async () => {
    const t = setup();
    const { notificationId } = await openRequest(t);
    await t.run((ctx) => ctx.db.delete("notifications", notificationId));

    await expect(
      t.mutation(internal.automation.dispatch.markDispatched, { notificationId }),
    ).resolves.toBeNull();
    await expect(
      t.mutation(internal.automation.dispatch.recordFailure, { notificationId, error: "x", canRetry: true }),
    ).resolves.toBeNull();
    expect(await t.query(internal.automation.dispatch.getJob, { notificationId })).toEqual({ kind: "skip" });
  });
});

describe("the sweep for loan events that lost their delivery run", () => {
  /**
   * What a platform failure leaves behind: the event is still `queued`, the
   * run that should deliver it is gone, and time has passed.
   */
  const loseTheRunFor = async (t: TestConvex, ms: number): Promise<void> => {
    await t.run(async (ctx) => {
      const jobs = await ctx.db.system.query("_scheduled_functions").collect();
      for (const job of jobs) await ctx.scheduler.cancel(job._id);
    });
    vi.setSystemTime(Date.now() + ms);
  };

  it("starts a new delivery for an event that waited longer than any backoff", async () => {
    const t = setup();
    configure();
    const fetchMock = n8nAnswers(202);
    const { notificationId } = await openRequest(t);
    await loseTheRunFor(t, STUCK_QUEUED_AFTER_MS + 1000);
    await runScheduled(t);
    expect(fetchMock).not.toHaveBeenCalled();

    expect(await t.mutation(internal.automation.dispatch.sweep, {})).toEqual({ restarted: 1 });
    await runScheduled(t);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await getNotification(t, notificationId))?.status).toBe("dispatched");
  });

  it("does not start the same event again on the next sweep", async () => {
    const t = setup();
    await openRequest(t);
    await loseTheRunFor(t, STUCK_QUEUED_AFTER_MS + 1000);
    await t.mutation(internal.automation.dispatch.sweep, {});

    expect(await t.mutation(internal.automation.dispatch.sweep, {})).toEqual({ restarted: 0 });
  });

  it("leaves an event alone that still waits for its next attempt", async () => {
    const t = setup();
    await openRequest(t);
    await loseTheRunFor(t, STUCK_QUEUED_AFTER_MS - 60_000);

    expect(await t.mutation(internal.automation.dispatch.sweep, {})).toEqual({ restarted: 0 });
  });

  it("ignores a reminder that waits for n8n to pick it up", async () => {
    const t = setup();
    const { notificationId } = await openRequest(t);
    await t.run((ctx) =>
      ctx.db.patch("notifications", notificationId, { kind: "overdue_reminder", template: "loan.overdue" }),
    );
    await loseTheRunFor(t, STUCK_QUEUED_AFTER_MS + 1000);

    expect(await t.mutation(internal.automation.dispatch.sweep, {})).toEqual({ restarted: 0 });
  });

  it("restarts a bounded number of events in one sweep, the oldest first", async () => {
    const t = setup();
    const { notificationId, loanId, ada } = await openRequest(t);
    await t.run(async (ctx) => {
      for (let index = 0; index < SWEEP_BATCH_SIZE + 5; index += 1) {
        await ctx.db.insert("notifications", {
          key: `stuck-${index}`,
          kind: "loan_event",
          template: "loan.requested",
          loanId,
          recipientId: ada.userId,
          status: "queued",
          dispatchAttempts: 0,
          updatedAt: Date.now(),
        });
      }
    });
    await loseTheRunFor(t, STUCK_QUEUED_AFTER_MS + 1000);

    expect(await t.mutation(internal.automation.dispatch.sweep, {})).toEqual({ restarted: SWEEP_BATCH_SIZE });
    // The oldest event was in the first batch: its clock was reset.
    expect((await getNotification(t, notificationId))?.updatedAt).toBeGreaterThan(
      NOW.getTime() + STUCK_QUEUED_AFTER_MS,
    );
  });
});
