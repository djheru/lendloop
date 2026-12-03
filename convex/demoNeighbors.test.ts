import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { MIN_SECRET_LENGTH } from "./lib/signature";
import { DEMO_ANSWER_DELAY_MS, DEMO_RETURN_DELAY_MS } from "./model/demoNeighbors";
import { IDENTITIES, JUNE_12_TO_14, JUNE_20_TO_22, listTool, setup, signIn, signInAdmin } from "./test.setup";
import type { Member, TestConvex } from "./test.setup";

const WEBHOOK_URL = "https://n8n.lendloop.test/webhook/lendloop/loan-events";
const A_MOMENT_MS = 1000;
const FIRST_PAGE = { paginationOpts: { numItems: 20, cursor: null } };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** n8n is there and accepts every webhook. The mock records what Convex sends. */
const n8nAccepts = () => {
  vi.stubEnv("N8N_WEBHOOK_URL", WEBHOOK_URL);
  vi.stubEnv("LENDLOOP_WEBHOOK_SECRET", "w".repeat(MIN_SECRET_LENGTH));
  const mock = vi.fn<typeof fetch>(async () => new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", mock);
  return mock;
};

/** Lets time pass, and runs the scheduled functions that came due in it. */
const wait = async (t: TestConvex, ms: number): Promise<void> => {
  vi.advanceTimersByTime(ms);
  await t.finishInProgressScheduledFunctions();
};

/**
 * The test backend takes the due time of a scheduled function from its own
 * clock, which is some milliseconds ahead of the fake clock. So a test looks
 * a moment before a delay ends and a moment after it.
 */
const untilTheAnswer = (t: TestConvex): Promise<void> => wait(t, DEMO_ANSWER_DELAY_MS + A_MOMENT_MS);
const untilTheReturn = (t: TestConvex): Promise<void> => wait(t, DEMO_RETURN_DELAY_MS + A_MOMENT_MS);

/** The ID of a demo tool, found the way a member finds it: on the board. */
const demoTool = async (member: Member, name: string): Promise<Id<"tools">> => {
  const { page } = await member.as.query(api.tools.browse, FIRST_PAGE);
  return page.find((tool) => tool.name === name)!._id;
};

/** The demo data is on the board, and Sam asks Mara, a demo neighbor, for her drill. */
const askMara = async (t: TestConvex) => {
  await t.mutation(internal.seed.demo, {});
  const sam = await signIn(t, "sam");
  const toolId = await demoTool(sam, "Cordless drill");
  const loanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
  return { sam, toolId, loanId };
};

/** Ada, a member, lists a drill, and Sam asks to borrow it. */
const askAda = async (t: TestConvex) => {
  const ada = await signIn(t, "ada");
  const sam = await signIn(t, "sam");
  const toolId = await listTool(ada);
  const loanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
  return { ada, sam, toolId, loanId };
};

const getLoan = (t: TestConvex, loanId: Id<"loans">) => t.run((ctx) => ctx.db.get("loans", loanId));
const getTool = (t: TestConvex, toolId: Id<"tools">) => t.run((ctx) => ctx.db.get("tools", toolId));

/** The messages recorded for a loan, as `[template, recipient]` pairs in creation order. */
const messagesFor = (t: TestConvex, loanId: Id<"loans">) =>
  t.run(async (ctx) => {
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_loanId", (q) => q.eq("loanId", loanId))
      .take(20);
    return rows.map((row) => [row.template, row.recipientId]);
  });

/**
 * How each function that Convex scheduled for a loan ended, in the order of
 * scheduling. A function that has not run is `pending`, and one that threw
 * is `failed`.
 */
const scheduledRunsFor = (t: TestConvex, loanId: Id<"loans">) =>
  t.run(async (ctx) => {
    const jobs = await ctx.db.system.query("_scheduled_functions").collect();
    return jobs.filter((job) => job.args[0]?.loanId === loanId).map((job) => job.state.kind);
  });

/** The user row of Mara, a demo neighbor. */
const mara = (t: TestConvex) =>
  t.run(async (ctx) => {
    const row = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", "mara@example.com"))
      .unique();
    return row!;
  });

const removeLender = (t: TestConvex, loanId: Id<"loans">) =>
  t.run(async (ctx) => {
    const loan = await ctx.db.get("loans", loanId);
    await ctx.db.delete("users", loan!.lenderId);
  });

describe("a message for a demo neighbor", () => {
  it("is not recorded when a member asks for a demo tool", async () => {
    const t = setup();
    const { loanId } = await askMara(t);

    expect(await messagesFor(t, loanId)).toEqual([]);
  });

  it("is not recorded when the member cancels the request", async () => {
    const t = setup();
    const { sam, loanId } = await askMara(t);

    await sam.as.mutation(api.loans.cancel, { loanId });

    expect(await messagesFor(t, loanId)).toEqual([]);
    // The request has its answer scheduled. The cancellation needs no action.
    expect(await scheduledRunsFor(t, loanId)).toEqual(["pending"]);
  });

  it("never reaches n8n, so no email goes to an address that nobody reads", async () => {
    const t = setup();
    const fetchMock = n8nAccepts();
    const { sam, loanId } = await askMara(t);
    await sam.as.mutation(api.loans.cancel, { loanId });

    await untilTheAnswer(t);
    await untilTheReturn(t);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is not sent when an older version of the app recorded it", async () => {
    const t = setup();
    const fetchMock = n8nAccepts();
    const { loanId } = await askMara(t);
    // What the app wrote before it had the rule: a notice for the demo neighbor that waits.
    const lender = await mara(t);
    const notificationId = await t.run((ctx) =>
      ctx.db.insert("notifications", {
        key: "a-key-from-an-older-version",
        kind: "loan_event",
        template: "loan.requested",
        loanId,
        recipientId: lender._id,
        status: "queued",
        dispatchAttempts: 0,
        updatedAt: Date.now(),
      }),
    );

    // An admin's "Try again" and the sweep for stuck events both end here.
    await t.action(internal.automation.dispatch.deliver, { notificationId });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await t.run((ctx) => ctx.db.get("notifications", notificationId))).toMatchObject({
      status: "undeliverable",
      lastError: "The recipient is a demo neighbor, who gets no email.",
    });
  });

  it("is not on the list of overdue reminders", async () => {
    const t = setup();
    await t.mutation(internal.seed.demo, {});
    const ada = await signIn(t, "ada");
    const toolId = await listTool(ada);
    // No path of the app makes a demo neighbor a borrower. A person with access to the data can.
    const borrower = await mara(t);
    const loanId = await t.run((ctx) =>
      ctx.db.insert("loans", {
        toolId,
        toolName: "Cordless drill",
        lenderId: ada.userId,
        borrowerId: borrower._id,
        startDate: "2026-06-01",
        endDate: "2026-06-05",
        status: "approved",
      }),
    );

    const { loans } = await t.mutation(internal.automation.inbound.prepareReminders, {});

    expect(loans).toEqual([]);
    expect(await messagesFor(t, loanId)).toEqual([]);
  });
});

describe("a demo neighbor answers a request", () => {
  it("approves it after the answer delay, and not before", async () => {
    const t = setup();
    const { sam, toolId, loanId } = await askMara(t);

    await wait(t, DEMO_ANSWER_DELAY_MS - A_MOMENT_MS);
    expect((await getLoan(t, loanId))?.status).toBe("requested");

    await wait(t, 2 * A_MOMENT_MS);
    expect((await getLoan(t, loanId))?.status).toBe("approved");
    expect(await getTool(t, toolId)).toMatchObject({
      availability: "on_loan",
      activeLoan: { loanId, borrowerId: sam.userId, endDate: JUNE_12_TO_14.endDate },
    });
  });

  it("tells the borrower through n8n, the same way a member's approval does", async () => {
    const t = setup();
    const fetchMock = n8nAccepts();
    const { sam, loanId } = await askMara(t);

    await untilTheAnswer(t);
    // The delivery to n8n is a scheduled function of its own.
    await wait(t, A_MOMENT_MS);

    expect(await messagesFor(t, loanId)).toEqual([["loan.approved", sam.userId]]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toMatchObject({
      type: "loan.approved",
      recipient: { email: IDENTITIES.sam.email, firstName: "Sam" },
      loan: { toolName: "Cordless drill", counterpartFirstName: "Mara" },
    });
  });

  it("declines it when the tool is out", async () => {
    const t = setup();
    const { toolId, loanId: samsLoanId } = await askMara(t);
    // Bo asks a moment later for other dates, while Sam's request is still open.
    await wait(t, A_MOMENT_MS);
    const bo = await signIn(t, "bo");
    const bosLoanId = await bo.as.mutation(api.loans.request, { toolId, ...JUNE_20_TO_22 });

    // Sam's answer comes first, and the drill goes to Sam. Bo's request is for
    // other dates, so it stays open until its own answer.
    await wait(t, DEMO_ANSWER_DELAY_MS - A_MOMENT_MS / 2);
    expect((await getLoan(t, samsLoanId))?.status).toBe("approved");
    expect((await getLoan(t, bosLoanId))?.status).toBe("requested");

    await wait(t, A_MOMENT_MS);
    expect((await getLoan(t, bosLoanId))?.status).toBe("declined");
    expect(await messagesFor(t, bosLoanId)).toEqual([["loan.declined", bo.userId]]);
  });

  it("declines it when its dates are over at the time of the answer", async () => {
    // 15 seconds before midnight (UTC). A request for yesterday is still valid at that time.
    const t = setup(new Date("2026-06-10T23:59:45.000Z"));
    await t.mutation(internal.seed.demo, {});
    const sam = await signIn(t, "sam");
    const toolId = await demoTool(sam, "Cordless drill");
    const loanId = await sam.as.mutation(api.loans.request, {
      toolId,
      startDate: "2026-06-09",
      endDate: "2026-06-09",
    });

    // The answer comes on 11 June. A loan that ended on 9 June cannot start then.
    await untilTheAnswer(t);

    expect((await getLoan(t, loanId))?.status).toBe("declined");
    expect((await getTool(t, toolId))?.availability).toBe("available");
    expect(await scheduledRunsFor(t, loanId)).toEqual(["success"]);
  });

  it("declines it when the listing is gone", async () => {
    const t = setup();
    const { toolId, loanId } = await askMara(t);
    // The app declines the requests of a listing that it deletes. This is a row that a person removed by hand.
    await t.run((ctx) => ctx.db.delete("tools", toolId));

    await untilTheAnswer(t);

    expect((await getLoan(t, loanId))?.status).toBe("declined");
    expect(await scheduledRunsFor(t, loanId)).toEqual(["success"]);
  });

  it("leaves a request alone that the member cancelled first", async () => {
    const t = setup();
    const { sam, toolId, loanId } = await askMara(t);
    await sam.as.mutation(api.loans.cancel, { loanId });

    await untilTheAnswer(t);

    expect((await getLoan(t, loanId))?.status).toBe("cancelled");
    expect((await getTool(t, toolId))?.availability).toBe("available");
    expect(await scheduledRunsFor(t, loanId)).toEqual(["success"]);
  });

  it("does not happen for the tool of a member", async () => {
    const t = setup();
    const { loanId } = await askAda(t);

    // Ada gets a message, and decides by herself.
    expect(await scheduledRunsFor(t, loanId)).toEqual([]);
    expect(await messagesFor(t, loanId)).toHaveLength(1);
  });

  it("refuses to answer for a member, also when an operator runs the function by hand", async () => {
    const t = setup();
    const { loanId } = await askAda(t);

    await t.mutation(internal.demoNeighbors.answerRequest, { loanId });

    expect((await getLoan(t, loanId))?.status).toBe("requested");
  });

  it("does nothing when the demo neighbor is gone", async () => {
    const t = setup();
    const { loanId } = await askMara(t);
    await removeLender(t, loanId);

    await untilTheAnswer(t);

    expect((await getLoan(t, loanId))?.status).toBe("requested");
    expect(await scheduledRunsFor(t, loanId)).toEqual(["success"]);
  });

  it("does nothing when the request is gone", async () => {
    const t = setup();
    const { loanId } = await askMara(t);
    await t.run((ctx) => ctx.db.delete("loans", loanId));

    await untilTheAnswer(t);

    expect(await getLoan(t, loanId)).toBeNull();
    expect(await scheduledRunsFor(t, loanId)).toEqual(["success"]);
  });
});

describe("a demo neighbor takes the tool back", () => {
  it("marks the loan as returned after the return delay, and not before", async () => {
    const t = setup();
    const { toolId, loanId } = await askMara(t);
    await untilTheAnswer(t);

    // The delay of the return starts when the answer runs, at the end of the wait above.
    await wait(t, DEMO_RETURN_DELAY_MS - A_MOMENT_MS);
    expect((await getLoan(t, loanId))?.status).toBe("approved");

    await wait(t, 2 * A_MOMENT_MS);
    expect((await getLoan(t, loanId))?.status).toBe("returned");
    const tool = await getTool(t, toolId);
    expect(tool?.availability).toBe("available");
    expect(tool?.activeLoan).toBeUndefined();
  });

  it("tells the borrower", async () => {
    const t = setup();
    n8nAccepts();
    const { sam, loanId } = await askMara(t);

    await untilTheAnswer(t);
    await untilTheReturn(t);

    expect(await messagesFor(t, loanId)).toEqual([
      ["loan.approved", sam.userId],
      ["loan.returned", sam.userId],
    ]);
  });

  it("leaves a loan alone that an admin marked as returned first", async () => {
    const t = setup();
    n8nAccepts();
    const { sam, loanId } = await askMara(t);
    await untilTheAnswer(t);
    const root = await signInAdmin(t);
    await root.as.mutation(api.loans.markReturned, { loanId });

    await untilTheReturn(t);

    expect(await messagesFor(t, loanId)).toEqual([
      ["loan.approved", sam.userId],
      ["loan.returned", sam.userId],
    ]);
    // The answer, and the return that found nothing to do.
    expect(await scheduledRunsFor(t, loanId)).toEqual(["success", "success"]);
  });

  it("leaves the loan of `seed:overdueLoan` out, so that the reminder workflow has something to do", async () => {
    const t = setup();
    await signIn(t, "sam");
    const overdueLoanId = await t.mutation(internal.seed.overdueLoan, {
      borrowerEmail: IDENTITIES.sam.email,
    });
    const overdueLoan = await getLoan(t, overdueLoanId);
    // Bo asks for the same tool, for later dates. The demo neighbor says no, because the tool is out.
    const bo = await signIn(t, "bo");
    const bosLoanId = await bo.as.mutation(api.loans.request, {
      toolId: overdueLoan!.toolId,
      ...JUNE_12_TO_14,
    });

    await untilTheAnswer(t);
    await untilTheReturn(t);

    expect((await getLoan(t, bosLoanId))?.status).toBe("declined");
    expect((await getLoan(t, overdueLoanId))?.status).toBe("approved");
  });

  it("refuses to take a tool back for a member, also when an operator runs the function by hand", async () => {
    const t = setup();
    const { ada, loanId } = await askAda(t);
    await ada.as.mutation(api.loans.approve, { loanId });

    await t.mutation(internal.demoNeighbors.takeBack, { loanId });

    expect((await getLoan(t, loanId))?.status).toBe("approved");
  });
});
