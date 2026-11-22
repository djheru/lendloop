import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { IDENTITIES, listTool, setup, signIn, TODAY } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

describe("seed.demo", () => {
  it("adds the demo neighbors and their tools", async () => {
    const t = setup();

    expect(await t.mutation(internal.seed.demo, {})).toEqual({ neighbors: 3, tools: 13 });

    const board = await t.query(api.tools.listAvailable, {});
    expect(board).toHaveLength(13);
    expect(board).toContainEqual({ name: "Cordless drill", category: "power-tools" });
  });

  it("adds nothing the second time", async () => {
    const t = setup();
    await t.mutation(internal.seed.demo, {});

    expect(await t.mutation(internal.seed.demo, {})).toEqual({ neighbors: 0, tools: 0 });
    expect(await t.query(api.tools.listAvailable, {})).toHaveLength(13);
  });

  it("gives a member something to borrow, with a first name and the trusted mark", async () => {
    const t = setup();
    await t.mutation(internal.seed.demo, {});
    const sam = await signIn(t, "sam");

    const { page } = await sam.as.query(api.tools.browse, { paginationOpts: { numItems: 20, cursor: null } });
    const drill = page.find((tool) => tool.name === "Cordless drill");

    expect(drill?.owner).toEqual({ firstName: "Mara", trustedLender: true });
  });

  it("is not part of the public API", () => {
    expect(Object.keys(api)).not.toContain("seed");
  });
});

describe("seed.overdueLoan", () => {
  const sam = { borrowerEmail: IDENTITIES.sam.email };

  it("lends a demo tool to the member with an end date in the past", async () => {
    const t = setup();
    const { as, userId } = await signIn(t, "sam");

    const loanId = await t.mutation(internal.seed.overdueLoan, sam);

    const loan = await t.run((ctx) => ctx.db.get("loans", loanId));
    expect(loan).toMatchObject({
      borrowerId: userId,
      status: "approved",
      startDate: "2026-06-06",
      endDate: "2026-06-08",
    });
    expect(loan!.endDate < TODAY).toBe(true);
    const [mine] = await as.query(api.loans.listMine, {});
    expect(mine).toMatchObject({ status: "approved", toolName: loan!.toolName });
    const tool = await t.run((ctx) => ctx.db.get("tools", loan!.toolId));
    expect(tool).toMatchObject({ availability: "on_loan", activeLoan: { loanId, borrowerId: userId } });
  });

  it("uses the number of days that the caller gives", async () => {
    const t = setup();
    await signIn(t, "sam");
    const loanId = await t.mutation(internal.seed.overdueLoan, { ...sam, daysOverdue: 5 });
    expect((await t.run((ctx) => ctx.db.get("loans", loanId)))?.endDate).toBe("2026-06-05");
  });

  it("never lends a member their own tool", async () => {
    const t = setup();
    const member = await signIn(t, "sam");
    const ownToolId = await listTool(member);

    const loanId = await t.mutation(internal.seed.overdueLoan, sam);

    expect((await t.run((ctx) => ctx.db.get("loans", loanId)))?.toolId).not.toBe(ownToolId);
  });

  it("lends a demo tool only, and never the listing of a real member", async () => {
    const t = setup();
    await signIn(t, "sam");
    // Ada's listing is older than every demo tool, so a search by age alone would pick it.
    const ada = await signIn(t, "ada");
    const adasToolId = await listTool(ada);

    const loanId = await t.mutation(internal.seed.overdueLoan, sam);

    const { loan, adasTool } = await t.run(async (ctx) => ({
      loan: await ctx.db.get("loans", loanId),
      adasTool: await ctx.db.get("tools", adasToolId),
    }));
    expect(loan?.lenderId).not.toBe(ada.userId);
    expect(adasTool?.availability).toBe("available");
  });

  it("moves on to the next demo neighbor when the first one has no free tool", async () => {
    const t = setup();
    await signIn(t, "sam");
    await t.mutation(internal.seed.demo, {});
    const mara = await t.run(async (ctx) => {
      const owner = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", "mara@example.com"))
        .unique();
      const tools = await ctx.db
        .query("tools")
        .withIndex("by_ownerId", (q) => q.eq("ownerId", owner!._id))
        .take(20);
      for (const tool of tools) await ctx.db.patch("tools", tool._id, { availability: "on_loan" });
      return owner!;
    });

    const loanId = await t.mutation(internal.seed.overdueLoan, sam);

    expect((await t.run((ctx) => ctx.db.get("loans", loanId)))?.lenderId).not.toBe(mara._id);
  });

  it.each([0, -1, 1.5, 61])("rejects %d days", async (daysOverdue) => {
    const t = setup();
    await signIn(t, "sam");
    await expect(t.mutation(internal.seed.overdueLoan, { ...sam, daysOverdue })).rejects.toThrow(
      /whole number/,
    );
  });

  it("fails for an email address that never signed in", async () => {
    const t = setup();
    await expect(t.mutation(internal.seed.overdueLoan, sam)).rejects.toThrow(/found 0/);
  });

  it("fails when every tool is out", async () => {
    const t = setup();
    await signIn(t, "sam");
    await t.mutation(internal.seed.demo, {});
    await t.run(async (ctx) => {
      const tools = await ctx.db.query("tools").take(50);
      for (const tool of tools) await ctx.db.patch("tools", tool._id, { availability: "on_loan" });
    });

    await expect(t.mutation(internal.seed.overdueLoan, sam)).rejects.toThrow(/No demo tool is free/);
  });
});
