import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { JUNE_12_TO_14, listTool, NOW, runScheduled, setup, signIn } from "../test.setup";
import type { TestConvex } from "../test.setup";
import { ERROR_RETENTION_DAYS, NOTIFICATION_RETENTION_DAYS, PRUNE_BATCH_SIZE } from "./maintenance";

const MS_PER_DAY = 86_400_000;

afterEach(() => {
  vi.useRealTimers();
});

const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * MS_PER_DAY);

const insertErrors = (t: TestConvex, count: number, label: string) =>
  t.run(async (ctx) => {
    for (let index = 0; index < count; index += 1) {
      await ctx.db.insert("automationErrors", {
        executionId: `${label}-${index}`,
        workflowName: "w",
        message: "m",
      });
    }
  });

const countRows = (t: TestConvex) =>
  t.run(async (ctx) => ({
    notifications: (await ctx.db.query("notifications").take(500)).length,
    errors: (await ctx.db.query("automationErrors").take(500)).length,
  }));

describe("automation.maintenance.prune", () => {
  it("deletes records that are past retention and keeps the rest", async () => {
    const t = setup(daysAgo(NOTIFICATION_RETENTION_DAYS + 1));
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const toolId = await listTool(ada);

    // The request and the cancellation each queue one notification on this old date.
    const oldLoan = await sam.as.mutation(api.loans.request, {
      toolId,
      startDate: "2026-03-12",
      endDate: "2026-03-14",
    });
    await sam.as.mutation(api.loans.cancel, { loanId: oldLoan });
    await insertErrors(t, 2, "old");

    vi.setSystemTime(daysAgo(ERROR_RETENTION_DAYS - 1));
    await insertErrors(t, 1, "recent");

    vi.setSystemTime(NOW);
    await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
    expect(await countRows(t)).toEqual({ notifications: 3, errors: 3 });

    const deleted = await t.mutation(internal.automation.maintenance.prune, {});

    expect(deleted).toEqual({ notifications: 2, errors: 2 });
    expect(await countRows(t)).toEqual({ notifications: 1, errors: 1 });
  });

  it("continues in a new transaction while a batch is full", async () => {
    const t = setup(daysAgo(ERROR_RETENTION_DAYS + 1));
    await insertErrors(t, PRUNE_BATCH_SIZE + 3, "old");
    vi.setSystemTime(NOW);

    const first = await t.mutation(internal.automation.maintenance.prune, {});
    expect(first.errors).toBe(PRUNE_BATCH_SIZE);
    expect((await countRows(t)).errors).toBe(3);

    await runScheduled(t);
    expect((await countRows(t)).errors).toBe(0);
  });

  it("does nothing when nothing is old", async () => {
    const t = setup();
    await insertErrors(t, 1, "recent");
    expect(await t.mutation(internal.automation.maintenance.prune, {})).toEqual({
      notifications: 0,
      errors: 0,
    });
  });
});
