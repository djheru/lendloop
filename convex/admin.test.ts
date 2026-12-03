import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { STALLED_AFTER_MS } from "../shared/notifications";
import { MAX_PAGE_ROWS, MAX_PAGE_SIZE } from "./model/pagination";
import {
  expectAppError,
  JUNE_12_TO_14,
  JUNE_20_TO_22,
  listTool,
  setup,
  TODAY,
  signIn,
  signInAdmin,
} from "./test.setup";
import type { TestConvex } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

const firstPage = { paginationOpts: { numItems: 10, cursor: null } };

/** Ada lends a drill to Sam. Bo has an open request for later dates. Root is the admin. */
const neighborhood = async (t: TestConvex) => {
  const ada = await signIn(t, "ada");
  const sam = await signIn(t, "sam");
  const bo = await signIn(t, "bo");
  const root = await signInAdmin(t);
  const toolId = await listTool(ada);
  const activeLoanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
  const openLoanId = await bo.as.mutation(api.loans.request, { toolId, ...JUNE_20_TO_22 });
  await ada.as.mutation(api.loans.approve, { loanId: activeLoanId });
  return { ada, sam, bo, root, toolId, activeLoanId, openLoanId };
};

describe("admin.listLoans", () => {
  it("refuses a result that holds more rows than any page of the app", async () => {
    const t = setup();
    const root = await signInAdmin(t);
    const ada = await signIn(t, "ada");
    const toolId = await listTool(ada);
    await t.run(async (ctx) => {
      for (let index = 0; index <= MAX_PAGE_ROWS; index += 1) {
        await ctx.db.insert("loans", {
          toolId,
          toolName: "Filler",
          lenderId: ada.userId,
          borrowerId: root.userId,
          ...JUNE_20_TO_22,
          status: "cancelled",
        });
      }
    });
    // In the test backend, this value means "to the end of the table".
    const toTheEnd = { numItems: 1, cursor: null, endCursor: "_end_cursor" };
    await expectAppError(root.as.query(api.admin.listLoans, { paginationOpts: toTheEnd }), "LIMIT_REACHED");
  });

  it("refuses a page that is larger than the limit", async () => {
    const t = setup();
    const root = await signInAdmin(t);
    await expectAppError(
      root.as.query(api.admin.listLoans, { paginationOpts: { numItems: MAX_PAGE_SIZE + 1, cursor: null } }),
      "INVALID_ARGUMENT",
      "paginationOpts.numItems",
    );
  });

  it("shows every loan with both names, newest first", async () => {
    const t = setup();
    const { root, activeLoanId, openLoanId } = await neighborhood(t);

    const result = await root.as.query(api.admin.listLoans, firstPage);

    expect(result.page).toEqual([
      expect.objectContaining({
        _id: openLoanId,
        status: "requested",
        lenderName: "Ada Lovelace",
        borrowerName: "Bo Jensen",
      }),
      expect.objectContaining({
        _id: activeLoanId,
        status: "approved",
        lenderName: "Ada Lovelace",
        borrowerName: "Sam Carter",
      }),
    ]);
  });

  it("shows no email address", async () => {
    const t = setup();
    const { root } = await neighborhood(t);
    expect(JSON.stringify(await root.as.query(api.admin.listLoans, firstPage))).not.toContain("example.com");
  });

  it("keeps a loan readable after a member's row is gone", async () => {
    const t = setup();
    const { root, sam } = await neighborhood(t);
    await t.run((ctx) => ctx.db.delete("users", sam.userId));

    const result = await root.as.query(api.admin.listLoans, firstPage);
    expect(result.page[1].borrowerName).toBe("A former member");
  });

  it("is closed to a member", async () => {
    const t = setup();
    const { ada } = await neighborhood(t);
    await expectAppError(ada.as.query(api.admin.listLoans, firstPage), "FORBIDDEN");
  });
});

describe("admin.listMembers", () => {
  it("lists the members with their listing count and no email address", async () => {
    const t = setup();
    const { root, ada } = await neighborhood(t);

    const members = await root.as.query(api.admin.listMembers, {});

    expect(members.map((member) => member.name)).toEqual([
      "Root Admin",
      "Bo Jensen",
      "Sam Carter",
      "Ada Lovelace",
    ]);
    expect(members.find((member) => member._id === ada.userId)).toEqual({
      _id: ada.userId,
      name: "Ada Lovelace",
      role: "user",
      trustedLender: false,
      listingCount: 1,
    });
    expect(JSON.stringify(members)).not.toContain("example.com");
  });
});

describe("admin.setTrustedLender", () => {
  it("gives and takes away the mark, and members see it on the lender's tools", async () => {
    const t = setup();
    const { root, ada, sam } = await neighborhood(t);

    await root.as.mutation(api.admin.setTrustedLender, { userId: ada.userId, trusted: true });
    const marked = await sam.as.query(api.tools.browse, firstPage);
    expect(marked.page[0].owner).toEqual({ firstName: "Ada", trustedLender: true, demo: false });

    await root.as.mutation(api.admin.setTrustedLender, { userId: ada.userId, trusted: false });
    const unmarked = await sam.as.query(api.tools.browse, firstPage);
    expect(unmarked.page[0].owner.trustedLender).toBe(false);
  });

  it("does nothing when the mark is already as asked", async () => {
    const t = setup();
    const { root, ada } = await neighborhood(t);
    await root.as.mutation(api.admin.setTrustedLender, { userId: ada.userId, trusted: false });
    expect((await t.run((ctx) => ctx.db.get("users", ada.userId)))?.trustedLender).toBe(false);
  });

  it("reports a member who no longer exists", async () => {
    const t = setup();
    const { root, bo } = await neighborhood(t);
    await t.run((ctx) => ctx.db.delete("users", bo.userId));
    await expectAppError(
      root.as.mutation(api.admin.setTrustedLender, { userId: bo.userId, trusted: true }),
      "NOT_FOUND",
    );
  });

  it("is closed to a member, who cannot mark themself", async () => {
    const t = setup();
    const { ada } = await neighborhood(t);
    await expectAppError(
      ada.as.mutation(api.admin.setTrustedLender, { userId: ada.userId, trusted: true }),
      "FORBIDDEN",
    );
    expect((await t.run((ctx) => ctx.db.get("users", ada.userId)))?.trustedLender).toBe(false);
  });
});

describe("admin.removeTool", () => {
  it("removes a listing that is on loan and closes everything open on it", async () => {
    const t = setup();
    const { root, ada, toolId, activeLoanId, openLoanId } = await neighborhood(t);

    await root.as.mutation(api.admin.removeTool, { toolId });

    const state = await t.run(async (ctx) => ({
      tool: await ctx.db.get("tools", toolId),
      active: await ctx.db.get("loans", activeLoanId),
      open: await ctx.db.get("loans", openLoanId),
      owner: await ctx.db.get("users", ada.userId),
    }));
    expect(state.tool).toBeNull();
    expect(state.active).toMatchObject({ status: "cancelled", closedReason: "listing_removed" });
    expect(state.open).toMatchObject({ status: "declined", closedReason: "listing_removed" });
    expect(state.owner?.listingCount).toBe(0);
  });

  it("reports a listing that no longer exists", async () => {
    const t = setup();
    const { root, toolId } = await neighborhood(t);
    await root.as.mutation(api.admin.removeTool, { toolId });
    await expectAppError(root.as.mutation(api.admin.removeTool, { toolId }), "NOT_FOUND");
  });

  it("is closed to a member", async () => {
    const t = setup();
    const { sam, toolId } = await neighborhood(t);
    await expectAppError(sam.as.mutation(api.admin.removeTool, { toolId }), "FORBIDDEN");
    expect(await t.run((ctx) => ctx.db.get("tools", toolId))).not.toBeNull();
  });
});

describe("admin.automationHealth", () => {
  it("is empty when the automation is healthy", async () => {
    const t = setup();
    const root = await signInAdmin(t);
    expect(await root.as.query(api.admin.automationHealth, {})).toEqual({
      failed: [],
      undeliverable: [],
      dispatched: [],
      claimed: [],
      errors: [],
    });
  });

  it("groups what needs attention and shows no recipient", async () => {
    const t = setup();
    const { root, sam, activeLoanId } = await neighborhood(t);
    await t.run(async (ctx) => {
      const base = {
        kind: "loan_event" as const,
        template: "loan.approved" as const,
        loanId: activeLoanId,
        recipientId: sam.userId,
        dispatchAttempts: 1,
        updatedAt: Date.now(),
      };
      await ctx.db.insert("notifications", {
        ...base,
        key: "k-failed",
        status: "failed",
        lastError: "SMTP timeout",
      });
      await ctx.db.insert("notifications", {
        ...base,
        key: "k-undeliverable",
        status: "undeliverable",
        lastError: "HTTP 500",
      });
      await ctx.db.insert("notifications", { ...base, key: "k-claimed", status: "claimed" });
      await ctx.db.insert("notifications", { ...base, key: "k-dispatched", status: "dispatched" });
      await ctx.db.insert("automationErrors", {
        executionId: "41",
        workflowName: "LendLoop: overdue reminders",
        message: "boom",
      });
      await ctx.db.insert("automationErrors", {
        executionId: "42",
        workflowName: "LendLoop: loan notifications",
        nodeName: "Send email",
        message: "bang",
      });
    });

    const health = await root.as.query(api.admin.automationHealth, {});

    expect(health.failed).toEqual([
      expect.objectContaining({
        template: "loan.approved",
        status: "failed",
        toolName: "Cordless drill",
        lastError: "SMTP timeout",
      }),
    ]);
    expect(health.undeliverable[0]).toMatchObject({ status: "undeliverable", lastError: "HTTP 500" });
    expect(health.claimed[0]).toMatchObject({ status: "claimed", lastError: null, kind: "loan_event" });
    expect(health.dispatched[0]).toMatchObject({ status: "dispatched" });
    expect(health.errors.map((error) => [error.workflowName, error.nodeName, error.message])).toEqual([
      ["LendLoop: loan notifications", "Send email", "bang"],
      ["LendLoop: overdue reminders", null, "boom"],
    ]);
    expect(JSON.stringify(health)).not.toMatch(/example\.com|Carter/);
  });

  it("names a loan that was deleted", async () => {
    const t = setup();
    const { root, sam, activeLoanId } = await neighborhood(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("notifications", {
        key: "k-orphan",
        kind: "loan_event",
        template: "loan.approved",
        loanId: activeLoanId,
        recipientId: sam.userId,
        status: "failed",
        dispatchAttempts: 1,
        updatedAt: Date.now(),
      });
      await ctx.db.delete("loans", activeLoanId);
    });

    const health = await root.as.query(api.admin.automationHealth, {});
    expect(health.failed[0].toolName).toBe("A deleted loan");
  });

  it("is closed to a member", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    await expectAppError(ada.as.query(api.admin.automationHealth, {}), "FORBIDDEN");
  });
});

describe("admin.retryNotification", () => {
  const STALE_MS = STALLED_AFTER_MS + 1;

  interface NoticeFields {
    kind: "loan_event" | "overdue_reminder";
    status: "failed" | "undeliverable" | "dispatched" | "claimed" | "sent" | "queued";
    /** How long ago the row last changed. */
    ageMs?: number;
    reminderDate?: string;
  }

  const insertNotification = (
    t: TestConvex,
    ids: { loanId: Id<"loans">; recipientId: Id<"users"> },
    { kind, status, ageMs = 0, reminderDate }: NoticeFields,
  ) =>
    t.run((ctx) =>
      ctx.db.insert("notifications", {
        ...ids,
        kind,
        status,
        key: `k-${kind}-${status}`,
        template: kind === "loan_event" ? "loan.approved" : "loan.overdue",
        ...(reminderDate === undefined ? {} : { reminderDate }),
        dispatchAttempts: 5,
        lastError: "HTTP 500",
        updatedAt: Date.now() - ageMs,
      }),
    );

  it.each([
    ["failed", 0],
    ["undeliverable", 0],
    ["dispatched", STALE_MS],
    ["claimed", STALE_MS],
  ] as const)("queues a loan event that is %s and schedules the webhook again", async (status, ageMs) => {
    const t = setup();
    const { root, sam, activeLoanId } = await neighborhood(t);
    const ids = { loanId: activeLoanId, recipientId: sam.userId };
    const notificationId = await insertNotification(t, ids, { kind: "loan_event", status, ageMs });

    await root.as.mutation(api.admin.retryNotification, { notificationId });

    const { notification, scheduled } = await t.run(async (ctx) => ({
      notification: await ctx.db.get("notifications", notificationId),
      scheduled: await ctx.db.system.query("_scheduled_functions").collect(),
    }));
    expect(notification).toMatchObject({ status: "queued", dispatchAttempts: 0 });
    expect(notification?.lastError).toBeUndefined();
    expect(
      scheduled.some((job) => job.args[0]?.notificationId === notificationId && job.state.kind === "pending"),
    ).toBe(true);
  });

  it.each(["dispatched", "claimed"] as const)(
    "refuses a message that is %s and still on its way, whatever the admin's own clock says",
    async (status) => {
      const t = setup();
      const { root, sam, activeLoanId } = await neighborhood(t);
      const ids = { loanId: activeLoanId, recipientId: sam.userId };
      const notificationId = await insertNotification(t, ids, { kind: "loan_event", status, ageMs: 2000 });

      await expectAppError(root.as.mutation(api.admin.retryNotification, { notificationId }), "CONFLICT");
      expect((await t.run((ctx) => ctx.db.get("notifications", notificationId)))?.status).toBe(status);
    },
  );

  it("releases a stalled reminder of today, so the next reminder run can claim it", async () => {
    const t = setup();
    const { root, sam, activeLoanId } = await neighborhood(t);
    const ids = { loanId: activeLoanId, recipientId: sam.userId };
    const notificationId = await insertNotification(t, ids, {
      kind: "overdue_reminder",
      status: "claimed",
      ageMs: STALE_MS,
      reminderDate: TODAY,
    });

    await root.as.mutation(api.admin.retryNotification, { notificationId });

    expect(await t.run((ctx) => ctx.db.get("notifications", notificationId))).toMatchObject({
      status: "failed",
      lastError: "Released by an admin for another try.",
    });
  });

  it("refuses a reminder of an earlier day, because today has its own", async () => {
    const t = setup();
    const { root, sam, activeLoanId } = await neighborhood(t);
    const ids = { loanId: activeLoanId, recipientId: sam.userId };
    const notificationId = await insertNotification(t, ids, {
      kind: "overdue_reminder",
      status: "failed",
      reminderDate: "2026-06-09",
    });

    await expectAppError(root.as.mutation(api.admin.retryNotification, { notificationId }), "CONFLICT");
  });

  it.each(["sent", "queued"] as const)("refuses a message that is %s", async (status) => {
    const t = setup();
    const { root, sam, activeLoanId } = await neighborhood(t);
    const ids = { loanId: activeLoanId, recipientId: sam.userId };
    const notificationId = await insertNotification(t, ids, { kind: "loan_event", status });

    await expectAppError(root.as.mutation(api.admin.retryNotification, { notificationId }), "CONFLICT");
  });

  it("reports a message that no longer exists", async () => {
    const t = setup();
    const { root, sam, activeLoanId } = await neighborhood(t);
    const ids = { loanId: activeLoanId, recipientId: sam.userId };
    const notificationId = await insertNotification(t, ids, { kind: "loan_event", status: "failed" });
    await t.run((ctx) => ctx.db.delete("notifications", notificationId));

    await expectAppError(root.as.mutation(api.admin.retryNotification, { notificationId }), "NOT_FOUND");
  });

  it("is closed to a member", async () => {
    const t = setup();
    const { ada, sam, activeLoanId } = await neighborhood(t);
    const ids = { loanId: activeLoanId, recipientId: sam.userId };
    const notificationId = await insertNotification(t, ids, { kind: "loan_event", status: "failed" });

    await expectAppError(ada.as.mutation(api.admin.retryNotification, { notificationId }), "FORBIDDEN");
    expect((await t.run((ctx) => ctx.db.get("notifications", notificationId)))?.status).toBe("failed");
  });
});
