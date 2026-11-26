import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { MAX_OPEN_REQUESTS_PER_BORROWER } from "./model/loans";
import { RATE_LIMITS } from "./model/rateLimits";
import { MAX_PENDING_REQUESTS_PER_TOOL } from "./model/tools";
import {
  DRILL,
  expectAppError,
  JUNE_12_TO_14,
  JUNE_20_TO_22,
  listTool,
  setup,
  signIn,
  signInAdmin,
} from "./test.setup";
import type { Member, TestConvex } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

/** Ada lists a drill. Sam asks to borrow it from 12 to 14 June. */
const openRequest = async (t: TestConvex) => {
  const ada = await signIn(t, "ada");
  const sam = await signIn(t, "sam");
  const toolId = await listTool(ada);
  const loanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
  return { ada, sam, toolId, loanId };
};

const getLoan = (t: TestConvex, loanId: Id<"loans">) => t.run((ctx) => ctx.db.get("loans", loanId));
const getTool = (t: TestConvex, toolId: Id<"tools">) => t.run((ctx) => ctx.db.get("tools", toolId));

/** The events queued for a loan, as `[template, recipient]` pairs in creation order. */
const queuedEvents = (t: TestConvex, loanId: Id<"loans">) =>
  t.run(async (ctx) => {
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_loanId", (q) => q.eq("loanId", loanId))
      .take(20);
    return rows.map((row) => [row.template, row.recipientId, row.status]);
  });

const insertRequests = (
  t: TestConvex,
  count: number,
  make: (index: number) => { toolId: Id<"tools">; borrowerId: Id<"users">; lenderId: Id<"users"> },
) =>
  t.run(async (ctx) => {
    for (let index = 0; index < count; index += 1) {
      await ctx.db.insert("loans", {
        ...make(index),
        toolName: "Filler",
        ...JUNE_20_TO_22,
        status: "requested",
      });
    }
  });

describe("loans.request", () => {
  it("creates an open request with a copy of the tool name and tells the lender", async () => {
    const t = setup();
    const { ada, sam, toolId, loanId } = await openRequest(t);

    expect(await getLoan(t, loanId)).toMatchObject({
      toolId,
      toolName: "Cordless drill",
      lenderId: ada.userId,
      borrowerId: sam.userId,
      ...JUNE_12_TO_14,
      status: "requested",
    });
    expect(await queuedEvents(t, loanId)).toEqual([["loan.requested", ada.userId, "queued"]]);
  });

  it("rejects a request for the caller's own tool", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const toolId = await listTool(ada);
    await expectAppError(ada.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 }), "FORBIDDEN");
  });

  it("rejects a listing that no longer exists", async () => {
    const t = setup();
    const { ada, sam, toolId } = await openRequest(t);
    await ada.as.mutation(api.tools.remove, { toolId });
    await expectAppError(sam.as.mutation(api.loans.request, { toolId, ...JUNE_20_TO_22 }), "NOT_FOUND");
  });

  it("rejects dates that break the rules and names the field", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const toolId = await listTool(ada);

    await expectAppError(
      sam.as.mutation(api.loans.request, { toolId, startDate: "2026-06-14", endDate: "2026-06-12" }),
      "INVALID_ARGUMENT",
      "endDate",
    );
    await expectAppError(
      sam.as.mutation(api.loans.request, { toolId, startDate: "2026-06-01", endDate: "2026-06-12" }),
      "INVALID_ARGUMENT",
      "startDate",
    );
  });

  it("rejects a second open request for the same tool", async () => {
    const t = setup();
    const { sam, toolId } = await openRequest(t);
    await expectAppError(sam.as.mutation(api.loans.request, { toolId, ...JUNE_20_TO_22 }), "CONFLICT");
  });

  it("rejects dates that overlap the current loan and accepts dates after it", async () => {
    const t = setup();
    const { ada, toolId, loanId } = await openRequest(t);
    const bo = await signIn(t, "bo");
    await ada.as.mutation(api.loans.approve, { loanId });

    await expectAppError(
      bo.as.mutation(api.loans.request, { toolId, startDate: "2026-06-14", endDate: "2026-06-16" }),
      "CONFLICT",
      "startDate",
    );
    const later = await bo.as.mutation(api.loans.request, { toolId, ...JUNE_20_TO_22 });
    expect((await getLoan(t, later))?.status).toBe("requested");
  });

  it("stops a borrower at the open request limit", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const toolId = await listTool(ada);
    const otherToolId = await listTool(ada, { name: "Step ladder" });
    await insertRequests(t, MAX_OPEN_REQUESTS_PER_BORROWER, () => ({
      toolId: otherToolId,
      borrowerId: sam.userId,
      lenderId: ada.userId,
    }));

    await expectAppError(sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 }), "LIMIT_REACHED");
  });

  it("stops new requests for a tool at the open request limit", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const bo = await signIn(t, "bo");
    const toolId = await listTool(ada);
    await insertRequests(t, MAX_PENDING_REQUESTS_PER_TOOL, () => ({
      toolId,
      borrowerId: bo.userId,
      lenderId: ada.userId,
    }));

    await expectAppError(sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 }), "LIMIT_REACHED");
  });
});

describe("the rate limit on loans.request", () => {
  const MINUTE_MS = 60_000;
  const BURST = RATE_LIMITS.requestLoan.capacity;

  /** Ada lists a drill. Sam and Bo can ask for it. */
  const drillAndTwoBorrowers = async (t: TestConvex) => {
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const bo = await signIn(t, "bo");
    const toolId = await listTool(ada);
    return { ada, sam, bo, toolId };
  };

  const ask = (member: Member, toolId: Id<"tools">) =>
    member.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });

  /** Each round leaves no open request, so the caps on open requests never apply. */
  const askAndCancel = async (member: Member, toolId: Id<"tools">, rounds: number) => {
    for (let round = 0; round < rounds; round += 1) {
      const loanId = await ask(member, toolId);
      await member.as.mutation(api.loans.cancel, { loanId });
    }
  };

  const emailsQueuedFor = (t: TestConvex, lenderId: Id<"users">) =>
    t.run(async (ctx) => {
      const rows = await ctx.db.query("notifications").take(200);
      return rows.filter((row) => row.recipientId === lenderId).length;
    });

  it("stops a member who asks and cancels in a loop, so the lender gets no more email", async () => {
    const t = setup();
    const { ada, sam, toolId } = await drillAndTwoBorrowers(t);
    await askAndCancel(sam, toolId, BURST);
    const queuedBefore = await emailsQueuedFor(t, ada.userId);

    await expectAppError(ask(sam, toolId), "RATE_LIMITED");

    // One request and one cancellation for each round, and nothing for the refused request.
    expect(queuedBefore).toBe(BURST * 2);
    expect(await emailsQueuedFor(t, ada.userId)).toBe(queuedBefore);
  });

  it("tells the member how long to wait and accepts a request after that time", async () => {
    const t = setup();
    const { sam, toolId } = await drillAndTwoBorrowers(t);
    await askAndCancel(sam, toolId, BURST);

    // 20 requests come back over a day: one each 72 minutes.
    await expect(ask(sam, toolId)).rejects.toMatchObject({
      data: { code: "RATE_LIMITED", message: expect.stringContaining("Try again in 72 minutes.") },
    });

    vi.setSystemTime(Date.now() + 71.5 * MINUTE_MS);
    await expect(ask(sam, toolId)).rejects.toMatchObject({
      data: { code: "RATE_LIMITED", message: expect.stringContaining("Try again in 1 minute.") },
    });

    vi.setSystemTime(Date.now() + MINUTE_MS);
    const loanId = await ask(sam, toolId);
    expect((await getLoan(t, loanId))?.status).toBe("requested");
  });

  it("does not count a request that the server refused for another reason", async () => {
    const t = setup();
    const { sam, toolId } = await drillAndTwoBorrowers(t);
    const pastDates = { toolId, startDate: "2026-06-01", endDate: "2026-06-02" };
    for (let attempt = 0; attempt <= BURST; attempt += 1) {
      await expectAppError(sam.as.mutation(api.loans.request, pastDates), "INVALID_ARGUMENT");
    }

    // The whole allowance is still there.
    await askAndCancel(sam, toolId, BURST);
    await expectAppError(ask(sam, toolId), "RATE_LIMITED");
  });

  it("counts each member alone", async () => {
    const t = setup();
    const { sam, bo, toolId } = await drillAndTwoBorrowers(t);
    await askAndCancel(sam, toolId, BURST);
    await expectAppError(ask(sam, toolId), "RATE_LIMITED");

    const loanId = await ask(bo, toolId);
    expect((await getLoan(t, loanId))?.borrowerId).toBe(bo.userId);
  });
});

describe("loans.approve", () => {
  it("puts the tool on loan and tells the borrower", async () => {
    const t = setup();
    const { ada, sam, toolId, loanId } = await openRequest(t);

    await ada.as.mutation(api.loans.approve, { loanId });

    expect(await getLoan(t, loanId)).toMatchObject({ status: "approved", decidedAt: expect.any(Number) });
    expect(await getTool(t, toolId)).toMatchObject({
      availability: "on_loan",
      activeLoan: { loanId, borrowerId: sam.userId, ...JUNE_12_TO_14 },
    });
    expect(await queuedEvents(t, loanId)).toContainEqual(["loan.approved", sam.userId, "queued"]);
  });

  it("declines the other open requests for overlapping dates and keeps the rest", async () => {
    const t = setup();
    const { ada, toolId, loanId } = await openRequest(t);
    const bo = await signIn(t, "bo");
    const eve = await signIn(t, "eve");
    const overlapping = await bo.as.mutation(api.loans.request, {
      toolId,
      startDate: "2026-06-14",
      endDate: "2026-06-15",
    });
    const later = await eve.as.mutation(api.loans.request, { toolId, ...JUNE_20_TO_22 });

    await ada.as.mutation(api.loans.approve, { loanId });

    expect((await getLoan(t, overlapping))?.status).toBe("declined");
    expect(await queuedEvents(t, overlapping)).toContainEqual(["loan.declined", bo.userId, "queued"]);
    expect((await getLoan(t, later))?.status).toBe("requested");
  });

  it("is for the lender only", async () => {
    const t = setup();
    const { sam, loanId } = await openRequest(t);
    const eve = await signIn(t, "eve");
    const root = await signInAdmin(t);

    await expectAppError(sam.as.mutation(api.loans.approve, { loanId }), "FORBIDDEN");
    await expectAppError(root.as.mutation(api.loans.approve, { loanId }), "FORBIDDEN");
    // A stranger gets the same answer as for a loan that does not exist.
    await expectAppError(eve.as.mutation(api.loans.approve, { loanId }), "NOT_FOUND");
    expect((await getLoan(t, loanId))?.status).toBe("requested");
  });

  it("refuses a request that already has an answer", async () => {
    const t = setup();
    const { ada, loanId } = await openRequest(t);
    await ada.as.mutation(api.loans.approve, { loanId });
    await expectAppError(ada.as.mutation(api.loans.approve, { loanId }), "CONFLICT");
  });

  it("reports a request that no longer exists", async () => {
    const t = setup();
    const { ada, loanId } = await openRequest(t);
    await t.run((ctx) => ctx.db.delete("loans", loanId));
    await expectAppError(ada.as.mutation(api.loans.approve, { loanId }), "NOT_FOUND");
  });

  it("refuses a second loan while the tool is out", async () => {
    const t = setup();
    const { ada, toolId, loanId } = await openRequest(t);
    const bo = await signIn(t, "bo");
    const later = await bo.as.mutation(api.loans.request, { toolId, ...JUNE_20_TO_22 });
    await ada.as.mutation(api.loans.approve, { loanId });

    await expectAppError(ada.as.mutation(api.loans.approve, { loanId: later }), "CONFLICT");
  });

  it("refuses dates that have passed", async () => {
    const t = setup();
    const { ada, loanId } = await openRequest(t);
    vi.setSystemTime(new Date("2026-06-16T12:00:00.000Z"));
    await expectAppError(ada.as.mutation(api.loans.approve, { loanId }), "CONFLICT");
  });

  it("reports a listing that no longer exists", async () => {
    const t = setup();
    const { ada, toolId, loanId } = await openRequest(t);
    await t.run((ctx) => ctx.db.delete("tools", toolId));
    await expectAppError(ada.as.mutation(api.loans.approve, { loanId }), "NOT_FOUND");
  });
});

describe("loans.decline", () => {
  it("declines the request and tells the borrower", async () => {
    const t = setup();
    const { ada, sam, toolId, loanId } = await openRequest(t);

    await ada.as.mutation(api.loans.decline, { loanId });

    expect(await getLoan(t, loanId)).toMatchObject({ status: "declined", decidedAt: expect.any(Number) });
    expect((await getTool(t, toolId))?.availability).toBe("available");
    expect(await queuedEvents(t, loanId)).toContainEqual(["loan.declined", sam.userId, "queued"]);
  });

  it("is for the lender only", async () => {
    const t = setup();
    const { sam, loanId } = await openRequest(t);
    await expectAppError(sam.as.mutation(api.loans.decline, { loanId }), "FORBIDDEN");
  });

  it("refuses a request that already has an answer", async () => {
    const t = setup();
    const { ada, loanId } = await openRequest(t);
    await ada.as.mutation(api.loans.decline, { loanId });
    await expectAppError(ada.as.mutation(api.loans.decline, { loanId }), "CONFLICT");
  });
});

describe("loans.cancel", () => {
  it("lets the borrower withdraw an open request and tells the lender", async () => {
    const t = setup();
    const { ada, sam, loanId } = await openRequest(t);

    await sam.as.mutation(api.loans.cancel, { loanId });

    expect((await getLoan(t, loanId))?.status).toBe("cancelled");
    expect(await queuedEvents(t, loanId)).toContainEqual(["loan.cancelled", ada.userId, "queued"]);
  });

  it("is for the borrower only", async () => {
    const t = setup();
    const { ada, loanId } = await openRequest(t);
    await expectAppError(ada.as.mutation(api.loans.cancel, { loanId }), "FORBIDDEN");
  });

  it("refuses once the lender approved", async () => {
    const t = setup();
    const { ada, sam, loanId } = await openRequest(t);
    await ada.as.mutation(api.loans.approve, { loanId });
    await expectAppError(sam.as.mutation(api.loans.cancel, { loanId }), "CONFLICT");
  });
});

describe("loans.markReturned", () => {
  const approvedLoan = async (t: TestConvex) => {
    const fixture = await openRequest(t);
    await fixture.ada.as.mutation(api.loans.approve, { loanId: fixture.loanId });
    return fixture;
  };

  it("closes the loan, frees the tool, and tells the borrower", async () => {
    const t = setup();
    const { ada, sam, toolId, loanId } = await approvedLoan(t);

    await ada.as.mutation(api.loans.markReturned, { loanId });

    expect(await getLoan(t, loanId)).toMatchObject({ status: "returned", returnedAt: expect.any(Number) });
    const tool = await getTool(t, toolId);
    expect(tool?.availability).toBe("available");
    expect(tool?.activeLoan).toBeUndefined();
    expect(await queuedEvents(t, loanId)).toContainEqual(["loan.returned", sam.userId, "queued"]);
  });

  it("lets an admin close a loan between two other members", async () => {
    const t = setup();
    const { loanId } = await approvedLoan(t);
    const root = await signInAdmin(t);

    await root.as.mutation(api.loans.markReturned, { loanId });

    expect((await getLoan(t, loanId))?.status).toBe("returned");
  });

  it("does not let the borrower or a stranger close the loan", async () => {
    const t = setup();
    const { sam, loanId } = await approvedLoan(t);
    const eve = await signIn(t, "eve");

    await expectAppError(sam.as.mutation(api.loans.markReturned, { loanId }), "FORBIDDEN");
    await expectAppError(eve.as.mutation(api.loans.markReturned, { loanId }), "NOT_FOUND");
    expect((await getLoan(t, loanId))?.status).toBe("approved");
  });

  it("refuses a loan that is not approved, with a message for each case", async () => {
    const t = setup();
    const { ada, loanId } = await openRequest(t);
    await expectAppError(ada.as.mutation(api.loans.markReturned, { loanId }), "CONFLICT");

    await ada.as.mutation(api.loans.approve, { loanId });
    await ada.as.mutation(api.loans.markReturned, { loanId });
    await expect(ada.as.mutation(api.loans.markReturned, { loanId })).rejects.toThrow(
      /already marked as returned/,
    );
  });

  it("closes the loan even if the listing is gone", async () => {
    const t = setup();
    const { ada, toolId, loanId } = await approvedLoan(t);
    await t.run((ctx) => ctx.db.delete("tools", toolId));

    await ada.as.mutation(api.loans.markReturned, { loanId });

    expect((await getLoan(t, loanId))?.status).toBe("returned");
  });

  it("leaves the tool alone if it is out on a different loan", async () => {
    const t = setup();
    const { ada, toolId, loanId } = await approvedLoan(t);
    const otherLoanId = await t.run((ctx) =>
      ctx.db.insert("loans", {
        toolId,
        toolName: DRILL.name,
        lenderId: ada.userId,
        borrowerId: ada.userId,
        ...JUNE_20_TO_22,
        status: "approved",
      }),
    );
    await t.run((ctx) =>
      ctx.db.patch("tools", toolId, {
        activeLoan: { loanId: otherLoanId, borrowerId: ada.userId, ...JUNE_20_TO_22 },
      }),
    );

    await ada.as.mutation(api.loans.markReturned, { loanId });

    expect((await getTool(t, toolId))?.availability).toBe("on_loan");
  });
});

describe("loans.listMine and loans.listIncoming", () => {
  const summarize = (loans: Array<{ toolName: string; status: string }>) =>
    loans.map((loan) => [loan.toolName, loan.status]);

  it("show each side its own loans with the other party's first name", async () => {
    const t = setup();
    const { ada, sam, loanId } = await openRequest(t);

    const mine = await sam.as.query(api.loans.listMine, {});
    const incoming = await ada.as.query(api.loans.listIncoming, {});

    expect(mine).toEqual([
      {
        _id: loanId,
        toolName: "Cordless drill",
        ...JUNE_12_TO_14,
        status: "requested",
        closedReason: null,
        requestedAt: expect.any(Number),
        counterpart: { firstName: "Ada", trustedLender: false },
        activity: [{ template: "loan.requested", status: "queued", toViewer: false, at: expect.any(Number) }],
      },
    ]);
    expect(incoming[0].counterpart).toEqual({ firstName: "Sam", trustedLender: false });
    expect(incoming[0].activity[0].toViewer).toBe(true);
    // Each list is one side only.
    expect(await sam.as.query(api.loans.listIncoming, {})).toEqual([]);
    expect(await ada.as.query(api.loans.listMine, {})).toEqual([]);
  });

  it("show a third member nothing", async () => {
    const t = setup();
    await openRequest(t);
    const eve = await signIn(t, "eve");

    expect(await eve.as.query(api.loans.listMine, {})).toEqual([]);
    expect(await eve.as.query(api.loans.listIncoming, {})).toEqual([]);
  });

  it("never include a family name or an email address", async () => {
    const t = setup();
    const { ada, sam } = await openRequest(t);

    const serialized = JSON.stringify([
      await sam.as.query(api.loans.listMine, {}),
      await ada.as.query(api.loans.listIncoming, {}),
    ]);
    expect(serialized).not.toMatch(/Lovelace|Carter|example\.com/);
  });

  it("group by status in life-cycle order and list what the automation did, newest first", async () => {
    const t = setup();
    const { ada, sam, loanId } = await openRequest(t);
    const ladderId = await listTool(ada, { name: "Step ladder" });
    await sam.as.mutation(api.loans.request, { toolId: ladderId, ...JUNE_20_TO_22 });
    await ada.as.mutation(api.loans.approve, { loanId });
    await ada.as.mutation(api.loans.markReturned, { loanId });

    const mine = await sam.as.query(api.loans.listMine, {});

    expect(summarize(mine)).toEqual([
      ["Step ladder", "requested"],
      ["Cordless drill", "returned"],
    ]);
    expect(mine[1].activity.map((entry) => entry.template)).toEqual([
      "loan.returned",
      "loan.approved",
      "loan.requested",
    ]);
  });

  it("keep a loan readable after the other member's row is gone", async () => {
    const t = setup();
    const { ada, sam } = await openRequest(t);
    await t.run((ctx) => ctx.db.delete("users", ada.userId));

    const mine = await sam.as.query(api.loans.listMine, {});
    expect(mine[0].counterpart).toEqual({ firstName: "A former member", trustedLender: false });
  });

  it("show why a request closed when the listing was deleted", async () => {
    const t = setup();
    const { ada, sam, toolId } = await openRequest(t);
    await ada.as.mutation(api.tools.remove, { toolId });

    const mine = await sam.as.query(api.loans.listMine, {});
    expect(mine[0]).toMatchObject({
      status: "declined",
      closedReason: "listing_removed",
      toolName: "Cordless drill",
    });
  });
});

describe("the life of a loan", () => {
  const act = async (
    member: Member,
    name: "approve" | "decline" | "cancel" | "markReturned",
    loanId: Id<"loans">,
  ) => member.as.mutation(api.loans[name], { loanId });

  it("request, approve, return, and the tool can be lent again", async () => {
    const t = setup();
    const { ada, sam, toolId, loanId } = await openRequest(t);
    const bo = await signIn(t, "bo");

    await act(ada, "approve", loanId);
    await act(ada, "markReturned", loanId);
    const next = await bo.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
    await act(ada, "approve", next);

    expect((await getTool(t, toolId))?.activeLoan?.borrowerId).toBe(bo.userId);
    expect((await sam.as.query(api.loans.listMine, {}))[0].status).toBe("returned");
  });
});
