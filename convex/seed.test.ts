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

    expect(drill?.owner).toEqual({ firstName: "Mara", trustedLender: true, demo: true });
  });

  it("has no function that a browser can call, and neither has the module of the demo neighbors", async () => {
    const exported: unknown[] = [
      ...Object.values(await import("./seed")),
      ...Object.values(await import("./demoNeighbors")),
    ];
    const isInternal = (value: unknown): boolean =>
      typeof value === "function" &&
      "isInternal" in value &&
      value.isInternal === true &&
      !("isPublic" in value);

    // `demo`, `clear`, and `overdueLoan`, then `answerRequest` and `takeBack`.
    expect(exported).toHaveLength(5);
    expect(exported.map(isInternal)).toEqual([true, true, true, true, true]);
  });
});

describe("seed.clear", () => {
  const firstPage = { paginationOpts: { numItems: 20, cursor: null } };

  const userNames = (t: ReturnType<typeof setup>) =>
    t.run(async (ctx) => (await ctx.db.query("users").take(50)).map((user) => user.name));

  it("removes the demo neighbors and their tools", async () => {
    const t = setup();
    await t.mutation(internal.seed.demo, {});

    expect(await t.mutation(internal.seed.clear, {})).toEqual({ neighbors: 3, tools: 13 });

    expect(await t.query(api.tools.listAvailable, {})).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("users").take(50))).toEqual([]);
  });

  it("removes nothing when there is no demo data, and nothing the second time", async () => {
    const t = setup();
    expect(await t.mutation(internal.seed.clear, {})).toEqual({ neighbors: 0, tools: 0 });

    await t.mutation(internal.seed.demo, {});
    await t.mutation(internal.seed.clear, {});
    expect(await t.mutation(internal.seed.clear, {})).toEqual({ neighbors: 0, tools: 0 });
  });

  it("leaves the members and their listings alone", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const adasToolId = await listTool(ada);
    await t.mutation(internal.seed.demo, {});

    await t.mutation(internal.seed.clear, {});

    const { page } = await ada.as.query(api.tools.browse, firstPage);
    expect(page.map((tool) => tool._id)).toEqual([adasToolId]);
    expect(await t.run((ctx) => ctx.db.get("users", ada.userId))).toMatchObject({ listingCount: 1 });
  });

  it("declines an open request for a demo tool, and the member hears about it", async () => {
    const t = setup();
    await t.mutation(internal.seed.demo, {});
    const sam = await signIn(t, "sam");
    const { page } = await sam.as.query(api.tools.browse, firstPage);
    const loanId = await sam.as.mutation(api.loans.request, {
      toolId: page[0]._id,
      startDate: "2026-06-12",
      endDate: "2026-06-14",
    });

    await t.mutation(internal.seed.clear, {});

    const { loan, messages } = await t.run(async (ctx) => ({
      loan: await ctx.db.get("loans", loanId),
      messages: await ctx.db
        .query("notifications")
        .withIndex("by_loanId", (q) => q.eq("loanId", loanId))
        .take(5),
    }));
    expect(loan).toMatchObject({ status: "declined", closedReason: "listing_removed" });
    expect(messages.map((row) => [row.template, row.recipientId])).toEqual([["loan.declined", sam.userId]]);
  });

  it("ends a loan of a demo tool, and the member keeps it in the history", async () => {
    const t = setup();
    const sam = await signIn(t, "sam");
    const loanId = await t.mutation(internal.seed.overdueLoan, { borrowerEmail: IDENTITIES.sam.email });

    await t.mutation(internal.seed.clear, {});

    expect(await t.run((ctx) => ctx.db.get("loans", loanId))).toMatchObject({
      status: "cancelled",
      closedReason: "listing_removed",
    });
    const [mine] = await sam.as.query(api.loans.listMine, {});
    expect(mine).toMatchObject({ _id: loanId, counterpart: { firstName: "A former member" } });
    expect(await userNames(t)).toEqual(["Sam Carter"]);
  });

  it("removes every tool of a demo neighbor, also more tools than one query returns", async () => {
    const t = setup();
    await t.mutation(internal.seed.demo, {});
    const spareTools = 20;
    await t.run(async (ctx) => {
      const mara = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", "mara@example.com"))
        .unique();
      for (let index = 0; index < spareTools; index += 1) {
        await ctx.db.insert("tools", {
          ownerId: mara!._id,
          name: `Spare part ${index}`,
          category: "other",
          condition: "good",
          description: "",
          availability: "available",
        });
      }
    });

    expect(await t.mutation(internal.seed.clear, {})).toEqual({ neighbors: 3, tools: 13 + spareTools });
    expect(await t.run((ctx) => ctx.db.query("tools").take(5))).toEqual([]);
  });

  it("leaves a member alone whose sign-in address only starts like the one of the seed", async () => {
    const t = setup();
    await t.mutation(internal.seed.demo, {});
    const memberId = await t.run((ctx) =>
      ctx.db.insert("users", {
        tokenIdentifier: "https://seed.lendloop.invalid.example|mara",
        email: "eve@example.com",
        name: "Eve Stranger",
        firstName: "Eve",
        role: "user",
        trustedLender: false,
        listingCount: 0,
      }),
    );

    await t.mutation(internal.seed.clear, {});

    expect(await userNames(t)).toEqual(["Eve Stranger"]);
    expect(await t.run((ctx) => ctx.db.get("users", memberId))).not.toBeNull();
  });

  it("lets the demo data come back", async () => {
    const t = setup();
    await t.mutation(internal.seed.demo, {});
    await t.mutation(internal.seed.clear, {});

    expect(await t.mutation(internal.seed.demo, {})).toEqual({ neighbors: 3, tools: 13 });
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

  it("refuses a demo neighbor as the borrower, who would then get the reminder", async () => {
    const t = setup();
    await t.mutation(internal.seed.demo, {});

    await expect(
      t.mutation(internal.seed.overdueLoan, { borrowerEmail: "mara@example.com" }),
    ).rejects.toThrow(/demo neighbor/);
    expect(await t.run((ctx) => ctx.db.query("loans").take(5))).toEqual([]);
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
