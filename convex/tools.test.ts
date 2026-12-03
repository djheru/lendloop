import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { MAX_PAGE_ROWS, MAX_PAGE_SIZE } from "./model/pagination";
import { RATE_LIMITS } from "./model/rateLimits";
import { MAX_LISTINGS_PER_USER } from "./model/tools";
import { DRILL, expectAppError, JUNE_12_TO_14, listTool, setup, signIn, signInAdmin } from "./test.setup";
import { PUBLIC_TOOL_LIMIT } from "./tools";

afterEach(() => {
  vi.useRealTimers();
});

const firstPage = { paginationOpts: { numItems: 10, cursor: null } };

describe("tools.listAvailable", () => {
  it("needs no session and returns the name and the category only, newest first", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    await listTool(ada);
    await listTool(ada, { name: "Step ladder", category: "ladders" });

    const tools = await t.query(api.tools.listAvailable, {});

    // toStrictEqual fails on any extra key: no ID, no owner, no description.
    expect(tools).toStrictEqual([
      { name: "Step ladder", category: "ladders" },
      { name: "Cordless drill", category: "power-tools" },
    ]);
  });

  it("leaves out a tool that is on loan", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const toolId = await listTool(ada);
    const loanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
    await ada.as.mutation(api.loans.approve, { loanId });

    expect(await t.query(api.tools.listAvailable, {})).toEqual([]);
  });

  it("returns a bounded list", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    await t.run(async (ctx) => {
      for (let index = 0; index < PUBLIC_TOOL_LIMIT + 5; index += 1) {
        await ctx.db.insert("tools", {
          ...DRILL,
          name: `Tool ${index}`,
          ownerId: ada.userId,
          availability: "available",
        });
      }
    });

    expect(await t.query(api.tools.listAvailable, {})).toHaveLength(PUBLIC_TOOL_LIMIT);
  });
});

describe("tools.browse", () => {
  it("shows every listing with the owner's first name and whether it is the caller's", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const toolId = await listTool(ada);

    const result = await sam.as.query(api.tools.browse, firstPage);

    expect(result.page).toEqual([
      {
        _id: toolId,
        ...DRILL,
        availability: "available",
        onLoan: null,
        owner: { firstName: "Ada", trustedLender: false, demo: false },
        isMine: false,
      },
    ]);
    expect((await ada.as.query(api.tools.browse, firstPage)).page[0].isMine).toBe(true);
  });

  it("does not show the owner's family name or email address", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    await listTool(ada);

    const serialized = JSON.stringify(await sam.as.query(api.tools.browse, firstPage));
    expect(serialized).not.toContain("Lovelace");
    expect(serialized).not.toContain("example.com");
  });

  it("filters by category", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    await listTool(ada);
    await listTool(ada, { name: "Tent", category: "camping" });

    const result = await ada.as.query(api.tools.browse, { ...firstPage, category: "camping" });
    expect(result.page.map((tool) => tool.name)).toEqual(["Tent"]);
  });

  it("pages through the listings", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    await listTool(ada, { name: "First" });
    await listTool(ada, { name: "Second" });

    const one = await ada.as.query(api.tools.browse, { paginationOpts: { numItems: 1, cursor: null } });
    const two = await ada.as.query(api.tools.browse, {
      paginationOpts: { numItems: 1, cursor: one.continueCursor },
    });

    expect([one.page[0].name, two.page[0].name]).toEqual(["Second", "First"]);
  });

  it.each([0, -1, 2.5, MAX_PAGE_SIZE + 1])(
    "refuses a page of %d rows, because the caller chooses the page size",
    async (numItems) => {
      const t = setup();
      const ada = await signIn(t, "ada");
      await expectAppError(
        ada.as.query(api.tools.browse, { paginationOpts: { numItems, cursor: null } }),
        "INVALID_ARGUMENT",
        "paginationOpts.numItems",
      );
    },
  );

  describe("with an end cursor, which sets the size of a page whatever numItems says", () => {
    /** Puts rows on the board and returns the cursor after each full page. */
    const boardWithCursors = async (rows: number) => {
      const t = setup();
      const ada = await signIn(t, "ada");
      await t.run(async (ctx) => {
        for (let index = 0; index < rows; index += 1) {
          await ctx.db.insert("tools", {
            ...DRILL,
            name: `Tool ${index}`,
            ownerId: ada.userId,
            availability: "available",
          });
        }
      });
      const cursors: string[] = [];
      let cursor: string | null = null;
      for (let read = 0; read < rows; read += MAX_PAGE_SIZE) {
        const result: { continueCursor: string } = await ada.as.query(api.tools.browse, {
          paginationOpts: { numItems: MAX_PAGE_SIZE, cursor },
        });
        cursor = result.continueCursor;
        cursors.push(cursor);
      }
      return { ada, cursors };
    };

    it("refuses a page that holds more rows than any page of the app", async () => {
      const { ada, cursors } = await boardWithCursors(MAX_PAGE_ROWS + 1);
      await expectAppError(
        ada.as.query(api.tools.browse, {
          paginationOpts: { numItems: 1, cursor: null, endCursor: cursors[cursors.length - 1] },
        }),
        "LIMIT_REACHED",
      );
    });

    it("accepts a page that the Convex client makes when it splits a page", async () => {
      const { ada, cursors } = await boardWithCursors(MAX_PAGE_ROWS + 1);
      const result = await ada.as.query(api.tools.browse, {
        paginationOpts: { numItems: 1, cursor: null, endCursor: cursors[1] },
      });
      expect(result.page).toHaveLength(MAX_PAGE_ROWS);
    });
  });

  it("accepts the largest page", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    await listTool(ada);
    const result = await ada.as.query(api.tools.browse, {
      paginationOpts: { numItems: MAX_PAGE_SIZE, cursor: null },
    });
    expect(result.page).toHaveLength(1);
  });

  it("shows the loan dates of a tool on loan and marks the borrower's own loan", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const bo = await signIn(t, "bo");
    const toolId = await listTool(ada);
    const loanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
    await ada.as.mutation(api.loans.approve, { loanId });

    const forSam = (await sam.as.query(api.tools.browse, firstPage)).page[0];
    const forBo = (await bo.as.query(api.tools.browse, firstPage)).page[0];

    expect(forSam).toMatchObject({
      availability: "on_loan",
      onLoan: { endDate: "2026-06-14", toViewer: true },
    });
    // Another member learns when the tool is back, and not who has it or since when.
    expect(forBo.onLoan).toStrictEqual({ endDate: "2026-06-14", toViewer: false });
  });

  it("still shows a listing whose owner row is gone", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    await listTool(ada);
    await t.run((ctx) => ctx.db.delete("users", ada.userId));

    const result = await sam.as.query(api.tools.browse, firstPage);
    expect(result.page[0].owner).toEqual({
      firstName: "A former member",
      trustedLender: false,
      demo: false,
    });
  });
});

describe("tools.listMine", () => {
  it("returns the caller's own listings only", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    await listTool(ada);
    await listTool(sam, { name: "Tent", category: "camping" });

    const mine = await sam.as.query(api.tools.listMine, {});
    expect(mine.map((tool) => [tool.name, tool.isMine])).toEqual([["Tent", true]]);
  });
});

describe("tools.create", () => {
  it("lists a tool for the caller and counts it", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const toolId = await listTool(ada, { name: "  Cordless   drill ", description: "  18 V.  " });

    const [tool, owner] = await t.run((ctx) =>
      Promise.all([ctx.db.get("tools", toolId), ctx.db.get("users", ada.userId)]),
    );
    expect(tool).toMatchObject({
      name: "Cordless drill",
      description: "18 V.",
      ownerId: ada.userId,
      availability: "available",
    });
    expect(owner?.listingCount).toBe(1);
  });

  it.each([
    ["a name that is too short", { name: " a " }, "name"],
    ["a name that is too long", { name: "x".repeat(61) }, "name"],
    ["a description that is too long", { description: "x".repeat(281) }, "description"],
  ])("rejects %s", async (_label, overrides, field) => {
    const t = setup();
    const ada = await signIn(t, "ada");
    await expectAppError(listTool(ada, overrides), "INVALID_ARGUMENT", field);
  });

  it.each(["Free drill at evil.example", "Drill, see https://evil.example", "Ask sam@evil.example"])(
    "rejects the name %j, because tool names go into emails to other members",
    async (name) => {
      const t = setup();
      const ada = await signIn(t, "ada");
      await expectAppError(listTool(ada, { name }), "INVALID_ARGUMENT", "name");
    },
  );

  it.each(["3/8 inch socket set", "18 V. drill", "Model 2.5 saw"])("accepts the name %j", async (name) => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const toolId = await listTool(ada, { name });
    expect((await t.run((ctx) => ctx.db.get("tools", toolId)))?.name).toBe(name);
  });

  it("rejects a category that is not in the catalog", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    await expect(listTool(ada, { category: "weapons" })).rejects.toThrow(/Validator error/);
  });

  it("stops at the listing limit", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    await t.run((ctx) => ctx.db.patch("users", ada.userId, { listingCount: MAX_LISTINGS_PER_USER }));
    await expectAppError(listTool(ada), "LIMIT_REACHED");
  });

  it("stops a member who lists and deletes in a loop", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    // Each round leaves no listing, so the cap on listings never applies.
    for (let round = 0; round < RATE_LIMITS.createTool.capacity; round += 1) {
      const toolId = await listTool(ada);
      await ada.as.mutation(api.tools.remove, { toolId });
    }

    await expect(listTool(ada)).rejects.toMatchObject({
      data: { code: "RATE_LIMITED", message: expect.stringContaining("You listed many tools") },
    });
    expect((await t.run((ctx) => ctx.db.get("users", ada.userId)))?.listingCount).toBe(0);
  });

  it("does not count a listing that the server refused for another reason", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    for (let attempt = 0; attempt <= RATE_LIMITS.createTool.capacity; attempt += 1) {
      await expectAppError(listTool(ada, { name: "x" }), "INVALID_ARGUMENT", "name");
    }
    expect(await listTool(ada)).toBeTruthy();
  });
});

describe("tools.update", () => {
  const changes = {
    name: "Hammer drill",
    category: "power-tools",
    condition: "well-used",
    description: "",
  } as const;

  it("lets the owner change the details", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const toolId = await listTool(ada);

    await ada.as.mutation(api.tools.update, { toolId, ...changes });

    expect(await t.run((ctx) => ctx.db.get("tools", toolId))).toMatchObject(changes);
  });

  it("rejects another member, an admin included", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const root = await signInAdmin(t);
    const toolId = await listTool(ada);

    await expectAppError(sam.as.mutation(api.tools.update, { toolId, ...changes }), "FORBIDDEN");
    await expectAppError(root.as.mutation(api.tools.update, { toolId, ...changes }), "FORBIDDEN");
    expect((await t.run((ctx) => ctx.db.get("tools", toolId)))?.name).toBe("Cordless drill");
  });

  it("validates the new details", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const toolId = await listTool(ada);
    await expectAppError(
      ada.as.mutation(api.tools.update, { toolId, ...changes, name: "" }),
      "INVALID_ARGUMENT",
      "name",
    );
  });

  it("reports a listing that no longer exists", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const toolId = await listTool(ada);
    await ada.as.mutation(api.tools.remove, { toolId });
    await expectAppError(ada.as.mutation(api.tools.update, { toolId, ...changes }), "NOT_FOUND");
  });
});

describe("tools.remove", () => {
  it("lets the owner delete a listing and lowers the count", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const toolId = await listTool(ada);

    await ada.as.mutation(api.tools.remove, { toolId });

    const [tool, owner] = await t.run((ctx) =>
      Promise.all([ctx.db.get("tools", toolId), ctx.db.get("users", ada.userId)]),
    );
    expect(tool).toBeNull();
    expect(owner?.listingCount).toBe(0);
  });

  it("rejects another member", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const toolId = await listTool(ada);

    await expectAppError(sam.as.mutation(api.tools.remove, { toolId }), "FORBIDDEN");
    expect(await t.run((ctx) => ctx.db.get("tools", toolId))).not.toBeNull();
  });

  it("declines the open requests and tells each borrower", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const toolId = await listTool(ada);
    const loanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });

    await ada.as.mutation(api.tools.remove, { toolId });

    const { loan, notifications } = await t.run(async (ctx) => ({
      loan: await ctx.db.get("loans", loanId),
      notifications: await ctx.db
        .query("notifications")
        .withIndex("by_loanId", (q) => q.eq("loanId", loanId))
        .take(10),
    }));
    expect(loan).toMatchObject({
      status: "declined",
      closedReason: "listing_removed",
      toolName: "Cordless drill",
    });
    expect(notifications.map((row) => [row.template, row.recipientId])).toContainEqual([
      "loan.declined",
      sam.userId,
    ]);
  });

  it("refuses while the tool is on loan", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    const toolId = await listTool(ada);
    const loanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
    await ada.as.mutation(api.loans.approve, { loanId });

    await expectAppError(ada.as.mutation(api.tools.remove, { toolId }), "CONFLICT");
    expect(await t.run((ctx) => ctx.db.get("tools", toolId))).not.toBeNull();
  });

  it("still deletes the listing if the owner row is gone", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const toolId = await listTool(ada);
    const tool = await t.run((ctx) => ctx.db.get("tools", toolId));
    await t.run((ctx) => ctx.db.delete("users", ada.userId));

    const { deleteToolAndCloseLoans } = await import("./model/tools");
    await t.run((ctx) => deleteToolAndCloseLoans(ctx, tool!, { closeActiveLoan: false }));

    expect(await t.run((ctx) => ctx.db.get("tools", toolId))).toBeNull();
  });
});
