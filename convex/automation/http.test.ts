import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
  apiSigningString,
  MIN_SECRET_LENGTH,
  sign,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
} from "../lib/signature";
import { DRILL, JUNE_12_TO_14, listTool, setup, signIn } from "../test.setup";
import type { TestConvex } from "../test.setup";
import { MAX_BODY_BYTES } from "./http";
import { MAX_OVERDUE_BATCH, MAX_OVERDUE_SCAN } from "./inbound";

const API_SECRET = "a".repeat(MIN_SECRET_LENGTH);
const OVERDUE = "/automation/v1/overdue-loans";
const NOTIFICATIONS = "/automation/v1/notifications";
const ERRORS = "/automation/v1/errors";

/** Three days after the drill was due back on 14 June. */
const JUNE_17 = new Date("2026-06-17T09:00:00.000Z");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const configure = (): void => {
  vi.stubEnv("LENDLOOP_API_SECRET", API_SECRET);
};

interface SignOptions {
  secret?: string;
  timestamp?: number;
  /** Sign something else than what is sent, to forge a request. */
  signedMethod?: string;
  signedPath?: string;
  signedBody?: string;
}

const signedFetch = async (
  t: TestConvex,
  method: "GET" | "POST",
  path: string,
  rawBody = "",
  options: SignOptions = {},
): Promise<Response> => {
  const timestamp = String(options.timestamp ?? Date.now());
  const signature = await sign(
    options.secret ?? API_SECRET,
    apiSigningString({
      timestamp,
      method: options.signedMethod ?? method,
      path: options.signedPath ?? path,
      rawBody: options.signedBody ?? rawBody,
    }),
  );
  return await t.fetch(path, {
    method,
    headers: {
      "content-type": "application/json",
      [TIMESTAMP_HEADER]: timestamp,
      [SIGNATURE_HEADER]: signature,
    },
    ...(method === "POST" ? { body: rawBody } : {}),
  });
};

const post = async (t: TestConvex, path: string, body: unknown) => {
  const response = await signedFetch(t, "POST", path, JSON.stringify(body));
  return { status: response.status, body: await response.json() };
};

const getOverdue = async (t: TestConvex) => {
  const response = await signedFetch(t, "GET", OVERDUE);
  return { status: response.status, body: await response.json() };
};

/** Ada lent her drill to Sam until 14 June. It is now 17 June. */
const overdueLoan = async (t: TestConvex) => {
  const ada = await signIn(t, "ada");
  const sam = await signIn(t, "sam");
  const toolId = await listTool(ada);
  const loanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
  await ada.as.mutation(api.loans.approve, { loanId });
  vi.setSystemTime(JUNE_17);
  return { ada, sam, toolId, loanId, key: `${loanId}:2026-06-17` };
};

const notificationByKey = (t: TestConvex, key: string) =>
  t.run((ctx) =>
    ctx.db
      .query("notifications")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique(),
  );

describe("the signature check on every route", () => {
  const routes = [
    ["GET", OVERDUE, ""],
    ["POST", NOTIFICATIONS, '{"key":"k","status":"claimed"}'],
    ["POST", ERRORS, '{"executionId":"1","workflowName":"w","message":"m"}'],
  ] as const;

  it.each(routes)("closes %s %s while the secret is not configured", async (method, path, rawBody) => {
    const t = setup();
    const response = await signedFetch(t, method, path, rawBody);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "automation_not_configured" });
  });

  it("stays closed when the secret is too short to be safe", async () => {
    const t = setup();
    vi.stubEnv("LENDLOOP_API_SECRET", "short");
    expect((await signedFetch(t, "GET", OVERDUE, "", { secret: "short" })).status).toBe(503);
  });

  it.each(routes)("rejects %s %s without the signature headers", async (method, path, rawBody) => {
    const t = setup();
    configure();
    const response = await t.fetch(path, { method, ...(method === "POST" ? { body: rawBody } : {}) });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "invalid_signature" });
  });

  it.each(routes)("rejects %s %s signed with another secret", async (method, path, rawBody) => {
    const t = setup();
    configure();
    const response = await signedFetch(t, method, path, rawBody, { secret: "b".repeat(MIN_SECRET_LENGTH) });
    expect(response.status).toBe(401);
  });

  it("rejects a request that is older than the tolerance, which limits replay", async () => {
    const t = setup();
    configure();
    const sixMinutesAgo = Date.now() - 6 * 60_000;
    expect((await signedFetch(t, "GET", OVERDUE, "", { timestamp: sixMinutesAgo })).status).toBe(401);
  });

  it("rejects a body that changed after it was signed", async () => {
    const t = setup();
    configure();
    const response = await signedFetch(t, "POST", NOTIFICATIONS, '{"key":"k","status":"sent"}', {
      signedBody: '{"key":"k","status":"claimed"}',
    });
    expect(response.status).toBe(401);
  });

  it("rejects a signature that was made for another route or method", async () => {
    const t = setup();
    configure();
    const body = '{"executionId":"1","workflowName":"w","message":"m"}';

    const otherPath = await signedFetch(t, "POST", ERRORS, body, { signedPath: NOTIFICATIONS });
    const otherMethod = await signedFetch(t, "POST", ERRORS, body, { signedMethod: "GET" });

    expect([otherPath.status, otherMethod.status]).toEqual([401, 401]);
  });

  it("writes nothing when the signature is wrong", async () => {
    const t = setup();
    configure();
    await signedFetch(t, "POST", ERRORS, '{"executionId":"1","workflowName":"w","message":"m"}', {
      secret: "b".repeat(MIN_SECRET_LENGTH),
    });
    expect(await t.run((ctx) => ctx.db.query("automationErrors").take(1))).toEqual([]);
  });

  it("refuses a body that is too large", async () => {
    const t = setup();
    configure();
    const response = await signedFetch(t, "POST", ERRORS, "x".repeat(MAX_BODY_BYTES + 1));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "payload_too_large" });
  });

  it("answers with no-store, so no proxy keeps a response", async () => {
    const t = setup();
    configure();
    expect((await signedFetch(t, "GET", OVERDUE)).headers.get("cache-control")).toBe("no-store");
  });
});

describe("GET /automation/v1/overdue-loans", () => {
  it("returns each overdue loan with the fields a reminder needs and nothing else", async () => {
    const t = setup();
    configure();
    const { ada, sam, loanId, toolId, key } = await overdueLoan(t);

    const { status, body } = await getOverdue(t);

    expect(status).toBe(200);
    // toStrictEqual fails on any extra key.
    expect(body).toStrictEqual({
      asOf: "2026-06-17",
      loans: [
        {
          key,
          recipient: { email: "sam@example.com", firstName: "Sam" },
          loan: {
            toolName: "Cordless drill",
            endDate: "2026-06-14",
            daysOverdue: 3,
            counterpartFirstName: "Ada",
          },
        },
      ],
    });
    const serialized = JSON.stringify(body).replace(key, "");
    for (const privateValue of [
      "Carter",
      "Lovelace",
      "ada@example.com",
      ada.userId,
      sam.userId,
      toolId,
      loanId,
    ]) {
      expect(serialized).not.toContain(privateValue);
    }
  });

  it("leaves out a loan that is not overdue, not approved, or already back", async () => {
    const t = setup();
    configure();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const dueToday = await listTool(ada, { name: "Due today" });
    const onlyRequested = await listTool(ada, { name: "Only requested" });
    const returned = await listTool(ada, { name: "Returned" });
    const dueTodayLoan = await sam.as.mutation(api.loans.request, {
      toolId: dueToday,
      startDate: "2026-06-12",
      endDate: "2026-06-17",
    });
    await sam.as.mutation(api.loans.request, { toolId: onlyRequested, ...JUNE_12_TO_14 });
    const returnedLoan = await sam.as.mutation(api.loans.request, { toolId: returned, ...JUNE_12_TO_14 });
    await ada.as.mutation(api.loans.approve, { loanId: dueTodayLoan });
    await ada.as.mutation(api.loans.approve, { loanId: returnedLoan });
    await ada.as.mutation(api.loans.markReturned, { loanId: returnedLoan });
    vi.setSystemTime(JUNE_17);

    expect((await getOverdue(t)).body.loans).toEqual([]);
  });

  it("leaves out a loan that was reminded today and offers it again tomorrow", async () => {
    const t = setup();
    configure();
    const { key, loanId } = await overdueLoan(t);
    await post(t, NOTIFICATIONS, { key, status: "claimed" });
    expect((await getOverdue(t)).body.loans).toEqual([]);

    await post(t, NOTIFICATIONS, { key, status: "sent" });
    expect((await getOverdue(t)).body.loans).toEqual([]);

    vi.setSystemTime(new Date("2026-06-18T09:00:00.000Z"));
    const tomorrow = (await getOverdue(t)).body.loans;
    expect(tomorrow).toHaveLength(1);
    expect(tomorrow[0]).toMatchObject({ key: `${loanId}:2026-06-18`, loan: { daysOverdue: 4 } });
  });

  it("offers a loan again on the same day if its reminder failed", async () => {
    const t = setup();
    configure();
    const { key } = await overdueLoan(t);
    await post(t, NOTIFICATIONS, { key, status: "claimed" });
    await post(t, NOTIFICATIONS, { key, status: "failed", error: "SMTP timeout" });

    expect((await getOverdue(t)).body.loans.map((loan: { key: string }) => loan.key)).toEqual([key]);
  });

  it("lists the most overdue loan first", async () => {
    const t = setup();
    configure();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    await t.run(async (ctx) => {
      const loan = {
        toolId: await ctx.db.insert("tools", { ...DRILL, ownerId: ada.userId, availability: "on_loan" }),
        lenderId: ada.userId,
        borrowerId: sam.userId,
        status: "approved" as const,
      };
      await ctx.db.insert("loans", {
        ...loan,
        toolName: "Two days late",
        startDate: "2026-06-10",
        endDate: "2026-06-15",
      });
      await ctx.db.insert("loans", {
        ...loan,
        toolName: "Ten days late",
        startDate: "2026-06-01",
        endDate: "2026-06-07",
      });
    });
    vi.setSystemTime(JUNE_17);

    const names = (await getOverdue(t)).body.loans.map(
      (item: { loan: { toolName: string } }) => item.loan.toolName,
    );
    expect(names).toEqual(["Ten days late", "Two days late"]);
  });

  it("skips a loan whose borrower is gone or whose end date is not a date", async () => {
    const t = setup();
    configure();
    const { sam, ada, toolId } = await overdueLoan(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("loans", {
        toolId,
        toolName: "Bad date",
        lenderId: ada.userId,
        borrowerId: ada.userId,
        startDate: "2026-06-01",
        endDate: "2026-06-0",
        status: "approved",
      });
      await ctx.db.delete("users", sam.userId);
    });

    expect((await getOverdue(t)).body.loans).toEqual([]);
  });

  it("names no lender when the lender's row is gone", async () => {
    const t = setup();
    configure();
    const { ada } = await overdueLoan(t);
    await t.run((ctx) => ctx.db.delete("users", ada.userId));

    expect((await getOverdue(t)).body.loans[0].loan.counterpartFirstName).toBe("A neighbor");
  });

  const insertOverdue = (
    t: TestConvex,
    count: number,
    ids: { lenderId: Id<"users">; borrowerId: Id<"users">; toolId: Id<"tools"> },
    reminded: boolean,
  ) =>
    t.run(async (ctx) => {
      for (let index = 0; index < count; index += 1) {
        const loanId = await ctx.db.insert("loans", {
          ...ids,
          toolName: `Tool ${index}`,
          startDate: "2026-06-01",
          endDate: "2026-06-05",
          status: "approved",
        });
        if (reminded) {
          await ctx.db.insert("notifications", {
            key: `${loanId}:2026-06-17`,
            kind: "overdue_reminder",
            template: "loan.overdue",
            loanId,
            recipientId: ids.borrowerId,
            status: "sent",
            dispatchAttempts: 0,
            updatedAt: Date.now(),
          });
        }
      }
    });

  it("returns a bounded batch", async () => {
    const t = setup();
    configure();
    const { ada, sam, toolId } = await overdueLoan(t);
    await insertOverdue(
      t,
      MAX_OVERDUE_BATCH + 5,
      { lenderId: ada.userId, borrowerId: sam.userId, toolId },
      false,
    );

    expect((await getOverdue(t)).body.loans).toHaveLength(MAX_OVERDUE_BATCH);
  });

  it("reads a bounded number of loans even if all of them were reminded", async () => {
    const t = setup();
    configure();
    const { ada, sam, toolId } = await overdueLoan(t);
    await insertOverdue(t, MAX_OVERDUE_SCAN, { lenderId: ada.userId, borrowerId: sam.userId, toolId }, true);

    // The one loan without a reminder sorts last by end date, past the scan limit.
    expect((await getOverdue(t)).body.loans).toEqual([]);
  });

  it("rejects a date argument that is not a date", async () => {
    const t = setup();
    await expect(t.query(internal.automation.inbound.listOverdue, { today: "today" })).rejects.toThrow(
      /not a calendar date/,
    );
  });
});

describe("POST /automation/v1/notifications for a loan event", () => {
  /** Sam asked for Ada's drill, and the webhook reached n8n. */
  const dispatchedEvent = async (t: TestConvex) => {
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const toolId = await listTool(ada);
    const loanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
    const notification = await t.run((ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_loanId", (q) => q.eq("loanId", loanId))
        .unique(),
    );
    await t.mutation(internal.automation.dispatch.markDispatched, { notificationId: notification!._id });
    return { key: notification!.key, ada, sam, loanId };
  };

  it("accepts one claim, then one result", async () => {
    const t = setup();
    configure();
    const { key } = await dispatchedEvent(t);

    expect(await post(t, NOTIFICATIONS, { key, status: "claimed" })).toEqual({
      status: 200,
      body: { accepted: true, status: "claimed" },
    });
    expect(await post(t, NOTIFICATIONS, { key, status: "sent" })).toEqual({
      status: 200,
      body: { accepted: true, status: "sent" },
    });
    expect((await notificationByKey(t, key))?.status).toBe("sent");
  });

  it("refuses a second claim, so a replayed webhook sends no second message", async () => {
    const t = setup();
    configure();
    const { key } = await dispatchedEvent(t);
    await post(t, NOTIFICATIONS, { key, status: "claimed" });

    expect(await post(t, NOTIFICATIONS, { key, status: "claimed" })).toEqual({
      status: 200,
      body: { accepted: false, status: "claimed" },
    });
    await post(t, NOTIFICATIONS, { key, status: "sent" });
    expect(await post(t, NOTIFICATIONS, { key, status: "claimed" })).toEqual({
      status: 200,
      body: { accepted: false, status: "sent" },
    });
  });

  it("treats a repeated result as a no-op", async () => {
    const t = setup();
    configure();
    const { key } = await dispatchedEvent(t);
    await post(t, NOTIFICATIONS, { key, status: "claimed" });
    await post(t, NOTIFICATIONS, { key, status: "sent" });
    const before = await notificationByKey(t, key);

    expect(await post(t, NOTIFICATIONS, { key, status: "sent" })).toEqual({
      status: 200,
      body: { accepted: false, status: "sent" },
    });
    expect(await notificationByKey(t, key)).toEqual(before);
  });

  it("refuses a result without a claim", async () => {
    const t = setup();
    configure();
    const { key } = await dispatchedEvent(t);
    expect(await post(t, NOTIFICATIONS, { key, status: "sent" })).toEqual({
      status: 200,
      body: { accepted: false, status: "dispatched" },
    });
  });

  it("stores why a send failed and clears it when a later claim is accepted", async () => {
    const t = setup();
    configure();
    const { key } = await dispatchedEvent(t);
    await post(t, NOTIFICATIONS, { key, status: "claimed" });

    await post(t, NOTIFICATIONS, { key, status: "failed", error: "SMTP timeout" });
    expect(await notificationByKey(t, key)).toMatchObject({ status: "failed", lastError: "SMTP timeout" });

    await post(t, NOTIFICATIONS, { key, status: "claimed" });
    expect((await notificationByKey(t, key))?.lastError).toBeUndefined();
  });

  it("stores a default reason when n8n gives none", async () => {
    const t = setup();
    configure();
    const { key } = await dispatchedEvent(t);
    await post(t, NOTIFICATIONS, { key, status: "claimed" });
    await post(t, NOTIFICATIONS, { key, status: "failed" });
    expect((await notificationByKey(t, key))?.lastError).toBe("No detail given.");
  });

  it("shows the delivery on the loan for both parties", async () => {
    const t = setup();
    configure();
    const { key, ada, sam } = await dispatchedEvent(t);
    await post(t, NOTIFICATIONS, { key, status: "claimed" });
    await post(t, NOTIFICATIONS, { key, status: "sent" });

    const forLender = (await ada.as.query(api.loans.listIncoming, {}))[0].activity;
    const forBorrower = (await sam.as.query(api.loans.listMine, {}))[0].activity;

    expect(forLender).toEqual([
      { template: "loan.requested", status: "sent", toViewer: true, at: expect.any(Number) },
    ]);
    expect(forBorrower[0]).toMatchObject({ status: "sent", toViewer: false });
  });

  it("answers 404 for a key that Convex never issued", async () => {
    const t = setup();
    configure();
    expect(
      await post(t, NOTIFICATIONS, { key: "5c1f0a52-0000-4000-8000-000000000000", status: "claimed" }),
    ).toEqual({
      status: 404,
      body: { error: "unknown_key" },
    });
  });
});

describe("POST /automation/v1/notifications for an overdue reminder", () => {
  it("creates the reminder on the first claim and addresses it to the borrower", async () => {
    const t = setup();
    configure();
    const { key, loanId, sam } = await overdueLoan(t);

    expect(await post(t, NOTIFICATIONS, { key, status: "claimed" })).toEqual({
      status: 200,
      body: { accepted: true, status: "claimed" },
    });
    expect(await notificationByKey(t, key)).toMatchObject({
      kind: "overdue_reminder",
      template: "loan.overdue",
      loanId,
      recipientId: sam.userId,
      status: "claimed",
    });
  });

  it("sends one reminder a day for a loan, however often the workflow runs", async () => {
    const t = setup();
    configure();
    const { key } = await overdueLoan(t);

    const claims = [
      await post(t, NOTIFICATIONS, { key, status: "claimed" }),
      await post(t, NOTIFICATIONS, { key, status: "claimed" }),
    ];
    await post(t, NOTIFICATIONS, { key, status: "sent" });
    claims.push(await post(t, NOTIFICATIONS, { key, status: "claimed" }));

    expect(claims.map((claim) => claim.body.accepted)).toEqual([true, false, false]);
    expect(
      await t.run((ctx) =>
        ctx.db
          .query("notifications")
          .withIndex("by_key", (q) => q.eq("key", key))
          .take(5),
      ),
    ).toHaveLength(1);
  });

  it("shows the reminder on the loan, to the borrower as their own", async () => {
    const t = setup();
    configure();
    const { key, ada, sam } = await overdueLoan(t);
    await post(t, NOTIFICATIONS, { key, status: "claimed" });
    await post(t, NOTIFICATIONS, { key, status: "sent" });

    const forBorrower = (await sam.as.query(api.loans.listMine, {}))[0].activity[0];
    const forLender = (await ada.as.query(api.loans.listIncoming, {}))[0].activity[0];

    expect(forBorrower).toMatchObject({ template: "loan.overdue", status: "sent", toViewer: true });
    expect(forLender).toMatchObject({ template: "loan.overdue", status: "sent", toViewer: false });
  });

  it("accepts yesterday's key just after midnight UTC", async () => {
    const t = setup();
    configure();
    const { key } = await overdueLoan(t);
    vi.setSystemTime(new Date("2026-06-18T00:00:05.000Z"));

    expect((await post(t, NOTIFICATIONS, { key, status: "claimed" })).body).toEqual({
      accepted: true,
      status: "claimed",
    });
  });

  it("refuses a reminder that n8n has no reason to send", async () => {
    const t = setup();
    configure();
    const { ada, loanId, key } = await overdueLoan(t);
    const unknown = { status: 404, body: { error: "unknown_key" } };

    // A result with no claim before it.
    expect(await post(t, NOTIFICATIONS, { key, status: "sent" })).toEqual(unknown);
    // A date that is not today or yesterday.
    expect(await post(t, NOTIFICATIONS, { key: `${loanId}:2026-06-15`, status: "claimed" })).toEqual(unknown);
    expect(await post(t, NOTIFICATIONS, { key: `${loanId}:2026-06-19`, status: "claimed" })).toEqual(unknown);
    // Keys that do not name a loan.
    for (const badKey of [
      "not-a-loan:2026-06-17",
      `${loanId}:tomorrow`,
      `${loanId}:2026-06-17:extra`,
      ":2026-06-17",
      `${ada.userId}:2026-06-17`,
    ]) {
      expect(await post(t, NOTIFICATIONS, { key: badKey, status: "claimed" }), badKey).toEqual(unknown);
    }
    expect(
      await t.run((ctx) =>
        ctx.db
          .query("notifications")
          .withIndex("by_status", (q) => q.eq("status", "claimed"))
          .take(5),
      ),
    ).toEqual([]);
  });

  it("refuses a reminder for a loan that is back or not yet due", async () => {
    const t = setup();
    configure();
    const { ada, loanId, key } = await overdueLoan(t);
    const unknown = { status: 404, body: { error: "unknown_key" } };

    vi.setSystemTime(new Date("2026-06-14T09:00:00.000Z"));
    expect(await post(t, NOTIFICATIONS, { key: `${loanId}:2026-06-14`, status: "claimed" })).toEqual(unknown);

    vi.setSystemTime(JUNE_17);
    await ada.as.mutation(api.loans.markReturned, { loanId });
    expect(await post(t, NOTIFICATIONS, { key, status: "claimed" })).toEqual(unknown);
  });
});

describe("the request body of POST /automation/v1/notifications", () => {
  const issuesOf = async (t: TestConvex, rawBody: string) => {
    const response = await signedFetch(t, "POST", NOTIFICATIONS, rawBody);
    const body = await response.json();
    return {
      status: response.status,
      error: body.error,
      paths: body.issues.map((issue: { path: string }) => issue.path),
    };
  };

  it("must be JSON", async () => {
    const t = setup();
    configure();
    expect(await issuesOf(t, "key=1")).toEqual({ status: 400, error: "invalid_request", paths: [""] });
  });

  it.each([
    ["a missing key", '{"status":"claimed"}', ["key"]],
    ["an empty key", '{"key":"","status":"claimed"}', ["key"]],
    ["an unknown status", '{"key":"k","status":"delivered"}', ["status"]],
    [
      "an error text that is too long",
      `{"key":"k","status":"failed","error":"${"x".repeat(301)}"}`,
      ["error"],
    ],
    ["two bad fields", '{"key":7,"status":"nope"}', ["key", "status"]],
    [
      "a field that the contract does not have",
      '{"key":"k","status":"claimed","recipient":"sam@example.com"}',
      [""],
    ],
    ["an array", "[]", [""]],
  ])("names the field path for %s", async (_label, rawBody, paths) => {
    const t = setup();
    configure();
    expect(await issuesOf(t, rawBody)).toEqual({ status: 400, error: "invalid_request", paths });
  });
});

describe("POST /automation/v1/errors", () => {
  const failure = {
    executionId: "231",
    workflowName: "LendLoop: overdue reminders",
    nodeName: "Send reminder email",
    message: "connect ECONNREFUSED",
  };

  it("records a failed execution for the admins", async () => {
    const t = setup();
    configure();

    expect(await post(t, ERRORS, failure)).toEqual({ status: 200, body: { recorded: true } });
    expect(await t.run((ctx) => ctx.db.query("automationErrors").take(5))).toEqual([
      expect.objectContaining(failure),
    ]);
  });

  it("records the same execution one time only", async () => {
    const t = setup();
    configure();
    await post(t, ERRORS, failure);

    expect(await post(t, ERRORS, failure)).toEqual({ status: 200, body: { recorded: false } });
    expect(await t.run((ctx) => ctx.db.query("automationErrors").take(5))).toHaveLength(1);
  });

  it("accepts a report without a node name and keeps a long message short", async () => {
    const t = setup();
    configure();
    const { nodeName: _nodeName, ...withoutNode } = failure;

    await post(t, ERRORS, { ...withoutNode, message: "x".repeat(2000) });

    const [row] = await t.run((ctx) => ctx.db.query("automationErrors").take(5));
    expect(row.nodeName).toBeUndefined();
    expect(row.message).toHaveLength(500);
  });

  it("rejects a report with missing fields and names them", async () => {
    const t = setup();
    configure();
    const response = await post(t, ERRORS, { executionId: "231" });
    expect(response.status).toBe(400);
    expect(response.body.issues.map((issue: { path: string }) => issue.path)).toEqual([
      "workflowName",
      "message",
    ]);
  });
});
