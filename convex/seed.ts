import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { internalMutation } from "./_generated/server";
import type { ToolCategory, ToolCondition } from "../shared/catalog";
import { addDays, toIsoDate } from "../shared/dates";
import { demoTokenIdentifier, isDemoNeighbor, listDemoNeighbors } from "./model/demoNeighbors";
import { deleteToolAndCloseLoans } from "./model/tools";

/**
 * Demo data, for local development and for a demonstration deployment.
 *
 *   npx convex run seed:demo
 *   npx convex run seed:clear
 *   npx convex run seed:overdueLoan '{"borrowerEmail":"you@example.com"}'
 *
 * The functions are internal, so only a person with access to the deployment
 * can run them: with the Convex CLI, or with **Run Function** on the
 * Functions page of the Convex dashboard.
 *
 * The demo neighbors have no Clerk account and cannot sign in. Their
 * addresses use the reserved `example.com` domain, and LendLoop sends them
 * nothing. A demo neighbor answers a request by itself, so a visitor with one
 * account sees a whole loan. See `./model/demoNeighbors.ts`.
 *
 * `seed:clear` takes the demo data out again. Run it before real neighbors
 * use a deployment.
 */

const MAX_DEMO_TOOLS_PER_NEIGHBOR = 20;

interface DemoTool {
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}

interface DemoNeighbor {
  id: string;
  name: string;
  trustedLender: boolean;
  tools: DemoTool[];
}

const NEIGHBORS: DemoNeighbor[] = [
  {
    id: "mara",
    name: "Mara Okafor",
    trustedLender: true,
    tools: [
      {
        name: "Cordless drill",
        category: "power-tools",
        condition: "good",
        description: "18 V with two batteries and a bit set.",
      },
      {
        name: "Orbital sander",
        category: "power-tools",
        condition: "like-new",
        description: "Takes 125 mm discs. A few discs are in the case.",
      },
      {
        name: "Extension ladder",
        category: "ladders",
        condition: "good",
        description: "Reaches a first-floor gutter. Needs two people to carry.",
      },
      {
        name: "Wheelbarrow",
        category: "garden",
        condition: "well-used",
        description: "The tyre holds air. The tray has seen some concrete.",
      },
    ],
  },
  {
    id: "jonas",
    name: "Jonas Lindqvist",
    trustedLender: false,
    tools: [
      {
        name: "Four-person tent",
        category: "camping",
        condition: "good",
        description: "Pitches in ten minutes. Pegs and a mallet are in the bag.",
      },
      {
        name: "Camping stove",
        category: "camping",
        condition: "good",
        description: "Two burners. Bring your own gas canister.",
      },
      {
        name: "Stand mixer",
        category: "kitchen",
        condition: "like-new",
        description: "With the dough hook and the whisk.",
      },
      {
        name: "Pressure washer",
        category: "cleaning",
        condition: "good",
        description: "Patio head included. Connects to a garden tap.",
      },
    ],
  },
  {
    id: "priya",
    name: "Priya Raman",
    trustedLender: true,
    tools: [
      {
        name: "Hedge trimmer",
        category: "garden",
        condition: "good",
        description: "Electric, with a 10 m cable.",
      },
      {
        name: "Socket set",
        category: "hand-tools",
        condition: "like-new",
        description: "Metric, 8 to 24 mm, with a ratchet.",
      },
      {
        name: "Step ladder",
        category: "ladders",
        condition: "good",
        description: "Three steps. Fits in a car boot.",
      },
      {
        name: "Pasta machine",
        category: "kitchen",
        condition: "well-used",
        description: "Clamps to a table. Cuts tagliatelle and spaghetti.",
      },
      {
        name: "Hand truck",
        category: "other",
        condition: "good",
        description: "Carries a washing machine. Folds flat.",
      },
    ],
  },
];

interface SeedResult {
  neighbors: number;
  tools: number;
  /** The user rows of all demo neighbors, new and old. */
  ownerIds: Id<"users">[];
}

/** Adds the demo neighbors that are missing. Running it again adds nothing. */
const ensureNeighbors = async (ctx: MutationCtx): Promise<SeedResult> => {
  const result: SeedResult = { neighbors: 0, tools: 0, ownerIds: [] };

  for (const neighbor of NEIGHBORS) {
    const tokenIdentifier = demoTokenIdentifier(neighbor.id);
    const existing = await ctx.db
      .query("users")
      .withIndex("by_tokenIdentifier", (q) => q.eq("tokenIdentifier", tokenIdentifier))
      .unique();
    if (existing !== null) {
      result.ownerIds.push(existing._id);
      continue;
    }

    const ownerId = await ctx.db.insert("users", {
      tokenIdentifier,
      email: `${neighbor.id}@example.com`,
      name: neighbor.name,
      firstName: neighbor.name.split(" ")[0],
      role: "user",
      trustedLender: neighbor.trustedLender,
      listingCount: neighbor.tools.length,
    });
    for (const tool of neighbor.tools) {
      await ctx.db.insert("tools", { ...tool, ownerId, availability: "available" });
    }
    result.ownerIds.push(ownerId);
    result.neighbors += 1;
    result.tools += neighbor.tools.length;
  }
  return result;
};

/** Three neighbors and their tools, so the board is not empty. */
export const demo = internalMutation({
  args: {},
  returns: v.object({ neighbors: v.number(), tools: v.number() }),
  handler: async (ctx) => {
    const { neighbors, tools } = await ensureNeighbors(ctx);
    return { neighbors, tools };
  },
});

/** One read of the tools of a demo neighbor. The seed gives a neighbor fewer tools than the cap. */
const toolsOf = (ctx: MutationCtx, ownerId: Id<"users">): Promise<Doc<"tools">[]> =>
  ctx.db
    .query("tools")
    .withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId))
    .take(MAX_DEMO_TOOLS_PER_NEIGHBOR);

/**
 * Removes the demo neighbors and their tools. It works like an admin who
 * removes a listing: an open request is declined and the member hears about
 * it, a loan that is out ends, and the history of a member keeps the tool
 * name. Members and their listings are not touched. Running it again
 * removes nothing.
 *
 * The email about a declined request says "A neighbor declined", with no
 * name: Convex builds the email after this function, and the demo neighbor
 * is gone by then.
 */
export const clear = internalMutation({
  args: {},
  returns: v.object({ neighbors: v.number(), tools: v.number() }),
  handler: async (ctx) => {
    const neighbors = await listDemoNeighbors(ctx);
    let tools = 0;

    for (const neighbor of neighbors) {
      // Read again until no tool is left, so that no tool stays on the board without its owner.
      for (let listings = await toolsOf(ctx, neighbor._id); listings.length > 0;) {
        for (const tool of listings) await deleteToolAndCloseLoans(ctx, tool, { closeActiveLoan: true });
        tools += listings.length;
        listings = await toolsOf(ctx, neighbor._id);
      }
      await ctx.db.delete("users", neighbor._id);
    }
    return { neighbors: neighbors.length, tools };
  },
});

/**
 * A tool of a demo neighbor that is on the board. The helper below never
 * touches the listing of a real member, on any deployment.
 */
const findFreeDemoTool = async (ctx: MutationCtx, ownerIds: Id<"users">[]): Promise<Doc<"tools"> | null> => {
  for (const ownerId of ownerIds) {
    const tools = await toolsOf(ctx, ownerId);
    const free = tools.find((tool) => tool.availability === "available");
    if (free !== undefined) return free;
  }
  return null;
};

const DEFAULT_DAYS_OVERDUE = 2;
const MAX_DAYS_OVERDUE = 60;
const DEMO_LOAN_DAYS = 3;

/**
 * Lends a demo tool to a real member and makes the loan overdue, so the
 * reminder workflow has something to do. The app cannot create this state:
 * a request for dates in the past is refused.
 */
export const overdueLoan = internalMutation({
  args: { borrowerEmail: v.string(), daysOverdue: v.optional(v.number()) },
  returns: v.id("loans"),
  handler: async (ctx, args) => {
    const daysOverdue = args.daysOverdue ?? DEFAULT_DAYS_OVERDUE;
    if (!Number.isInteger(daysOverdue) || daysOverdue < 1 || daysOverdue > MAX_DAYS_OVERDUE) {
      throw new Error(`daysOverdue must be a whole number from 1 to ${MAX_DAYS_OVERDUE}.`);
    }

    const email = args.borrowerEmail.trim().toLowerCase();
    const borrowers = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .take(2);
    if (borrowers.length !== 1) {
      throw new Error(
        `Expected one user with that email address, found ${borrowers.length}. They must sign in first.`,
      );
    }
    const borrower = borrowers[0];
    if (isDemoNeighbor(borrower)) {
      throw new Error(
        "That address belongs to a demo neighbor, who cannot borrow. Use the address of a member.",
      );
    }

    const { ownerIds } = await ensureNeighbors(ctx);
    const tool = await findFreeDemoTool(ctx, ownerIds);
    if (tool === null)
      throw new Error("No demo tool is free to lend. Mark a demo loan as returned and run this again.");

    const endDate = addDays(toIsoDate(Date.now()), -daysOverdue);
    const startDate = addDays(endDate, -(DEMO_LOAN_DAYS - 1));
    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      toolName: tool.name,
      lenderId: tool.ownerId,
      borrowerId: borrower._id,
      startDate,
      endDate,
      status: "approved",
      decidedAt: Date.now(),
    });
    await ctx.db.patch("tools", tool._id, {
      availability: "on_loan",
      activeLoan: { loanId, borrowerId: borrower._id, startDate, endDate },
    });
    return loanId;
  },
});
