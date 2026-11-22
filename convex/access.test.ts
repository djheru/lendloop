import { makeFunctionReference } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  DRILL,
  expectAppError,
  IDENTITIES,
  JUNE_12_TO_14,
  listTool,
  modules,
  setup,
  signIn,
  signInAdmin,
} from "./test.setup";
import type { TestConvex } from "./test.setup";

/**
 * The access matrix of the whole public API.
 *
 * `RULES` names every function that a browser can call and who can call it.
 * The first test fails if a public function exists without a rule, so nobody
 * can add an endpoint without deciding who can use it. The other tests call
 * every function as each kind of caller and check the answer.
 */

afterEach(() => {
  vi.useRealTimers();
});

/**
 * - `public`: anyone on the internet
 * - `session`: a valid Clerk session, with or without a user row
 * - `member`: a signed-in member
 * - `admin`: a member whose role is admin
 */
type Access = "public" | "session" | "member" | "admin";

interface Fixtures {
  toolId: Id<"tools">;
  loanId: Id<"loans">;
  samId: Id<"users">;
  /** A loan event that could not be delivered. */
  notificationId: Id<"notifications">;
}

interface Rule {
  access: Access;
  kind: "query" | "mutation";
  args: (fixtures: Fixtures) => Record<string, unknown>;
}

const none = () => ({});
const firstPage = () => ({ paginationOpts: { numItems: 5, cursor: null } });
const theLoan = ({ loanId }: Fixtures) => ({ loanId });

const RULES: Record<string, Rule> = {
  "admin:automationHealth": { access: "admin", kind: "query", args: none },
  "admin:listLoans": { access: "admin", kind: "query", args: firstPage },
  "admin:listMembers": { access: "admin", kind: "query", args: none },
  "admin:removeTool": { access: "admin", kind: "mutation", args: ({ toolId }) => ({ toolId }) },
  "admin:retryNotification": {
    access: "admin",
    kind: "mutation",
    args: ({ notificationId }) => ({ notificationId }),
  },
  "admin:setTrustedLender": {
    access: "admin",
    kind: "mutation",
    args: ({ samId }) => ({ userId: samId, trusted: true }),
  },
  "loans:approve": { access: "member", kind: "mutation", args: theLoan },
  "loans:cancel": { access: "member", kind: "mutation", args: theLoan },
  "loans:decline": { access: "member", kind: "mutation", args: theLoan },
  "loans:listIncoming": { access: "member", kind: "query", args: none },
  "loans:listMine": { access: "member", kind: "query", args: none },
  "loans:markReturned": { access: "member", kind: "mutation", args: theLoan },
  "loans:request": {
    access: "member",
    kind: "mutation",
    args: ({ toolId }) => ({ toolId, ...JUNE_12_TO_14 }),
  },
  "tools:browse": { access: "member", kind: "query", args: firstPage },
  "tools:create": { access: "member", kind: "mutation", args: () => ({ ...DRILL }) },
  "tools:listAvailable": { access: "public", kind: "query", args: none },
  "tools:listMine": { access: "member", kind: "query", args: none },
  "tools:remove": { access: "member", kind: "mutation", args: ({ toolId }) => ({ toolId }) },
  "tools:update": { access: "member", kind: "mutation", args: ({ toolId }) => ({ toolId, ...DRILL }) },
  "users:current": { access: "public", kind: "query", args: none },
  "users:ensureCurrent": { access: "session", kind: "mutation", args: none },
};

const rulesWith = (...levels: Access[]): Array<[string, Rule]> =>
  Object.entries(RULES).filter(([, rule]) => levels.includes(rule.access));

interface ArgField {
  fieldType: { type: string; tableName?: string };
}

interface PublicFunction {
  isPublic: true;
  isQuery?: true;
  isMutation?: true;
  exportArgs: () => string;
  exportReturns: () => string;
}

interface Discovered {
  name: string;
  kind: "query" | "mutation" | "action";
  /** Arguments that are IDs of the `users` table. */
  userIdArgs: string[];
  returnsType: string;
}

const isPublicFunction = (value: unknown): value is PublicFunction =>
  typeof value === "function" && "isPublic" in value && value.isPublic === true;

const kindOf = (fn: PublicFunction): Discovered["kind"] => {
  if (fn.isQuery) return "query";
  return fn.isMutation ? "mutation" : "action";
};

const describeFunction = (name: string, fn: PublicFunction): Discovered => {
  const args = JSON.parse(fn.exportArgs()) as { value?: Record<string, ArgField> };
  const returns = JSON.parse(fn.exportReturns()) as { type: string };
  return {
    name,
    kind: kindOf(fn),
    userIdArgs: Object.entries(args.value ?? {})
      .filter(([, field]) => field.fieldType.type === "id" && field.fieldType.tableName === "users")
      .map(([argName]) => argName),
    returnsType: returns.type,
  };
};

/** Reads the real modules, so the list cannot go stale. */
const discoverPublicFunctions = async (): Promise<Discovered[]> => {
  const found: Discovered[] = [];
  for (const [path, load] of Object.entries(modules)) {
    if (path.includes("_generated")) continue;
    const moduleName = path.replace(/^\.\//, "").replace(/\.ts$/, "");
    const exports = (await load()) as Record<string, unknown>;
    for (const [exportName, value] of Object.entries(exports)) {
      if (isPublicFunction(value)) found.push(describeFunction(`${moduleName}:${exportName}`, value));
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
};

/** Ada lists a drill. Sam asks to borrow it. */
const fixturesFor = async (t: TestConvex): Promise<Fixtures> => {
  const ada = await signIn(t, "ada");
  const sam = await signIn(t, "sam");
  const toolId = await listTool(ada);
  const loanId = await sam.as.mutation(api.loans.request, { toolId, ...JUNE_12_TO_14 });
  const notificationId = await t.run(async (ctx) => {
    const notification = await ctx.db
      .query("notifications")
      .withIndex("by_loanId", (q) => q.eq("loanId", loanId))
      .unique();
    await ctx.db.patch("notifications", notification!._id, { status: "undeliverable" });
    return notification!._id;
  });
  return { toolId, loanId, samId: sam.userId, notificationId };
};

type Caller = Pick<TestConvex, "query" | "mutation">;

const call = (caller: Caller, name: string, rule: Rule, fixtures: Fixtures): Promise<unknown> =>
  rule.kind === "query"
    ? caller.query(makeFunctionReference<"query">(name), rule.args(fixtures))
    : caller.mutation(makeFunctionReference<"mutation">(name), rule.args(fixtures));

describe("the public API", () => {
  it("has an access rule for every function a browser can call", async () => {
    const discovered = await discoverPublicFunctions();
    expect(discovered.map((fn) => fn.name)).toEqual(Object.keys(RULES).sort());
  });

  it("has only queries and mutations: a browser cannot call an action", async () => {
    const discovered = await discoverPublicFunctions();
    expect(discovered.map((fn) => [fn.name, fn.kind])).toEqual(
      Object.keys(RULES)
        .sort()
        .map((name) => [name, RULES[name].kind]),
    );
  });

  it("declares the exact shape that every function returns", async () => {
    const discovered = await discoverPublicFunctions();
    expect(discovered.filter((fn) => fn.returnsType === "any")).toEqual([]);
  });

  it("takes a user ID as an argument only in admin functions, and only as the target", async () => {
    const discovered = await discoverPublicFunctions();
    const withUserIds = discovered.filter((fn) => fn.userIdArgs.length > 0);
    expect(withUserIds.map((fn) => [fn.name, RULES[fn.name].access])).toEqual([
      ["admin:setTrustedLender", "admin"],
    ]);
  });

  it("opens only the two read-only functions to visitors", () => {
    expect(rulesWith("public").map(([name]) => name)).toEqual(["tools:listAvailable", "users:current"]);
    expect(rulesWith("public").every(([, rule]) => rule.kind === "query")).toBe(true);
  });
});

describe("a visitor with no session", () => {
  it.each(rulesWith("public"))("can call %s", async (name, rule) => {
    const t = setup();
    const fixtures = await fixturesFor(t);
    await expect(call(t, name, rule, fixtures)).resolves.toBeDefined();
  });

  it.each(rulesWith("session", "member", "admin"))("cannot call %s", async (name, rule) => {
    const t = setup();
    const fixtures = await fixturesFor(t);
    await expectAppError(call(t, name, rule, fixtures), "UNAUTHENTICATED");
  });
});

describe("a session that has no user row yet", () => {
  it.each(rulesWith("member", "admin"))("cannot call %s", async (name, rule) => {
    const t = setup();
    const fixtures = await fixturesFor(t);
    await expectAppError(call(t.withIdentity(IDENTITIES.eve), name, rule, fixtures), "UNAUTHENTICATED");
  });
});

describe("a member", () => {
  it.each(rulesWith("admin"))("cannot call %s", async (name, rule) => {
    const t = setup();
    const fixtures = await fixturesFor(t);
    const eve = await signIn(t, "eve");
    await expectAppError(call(eve.as, name, rule, fixtures), "FORBIDDEN");
  });
});

describe("an admin", () => {
  it.each(rulesWith("admin"))("can call %s", async (name, rule) => {
    const t = setup();
    const fixtures = await fixturesFor(t);
    const root = await signInAdmin(t);
    await expect(call(root.as, name, rule, fixtures)).resolves.toBeDefined();
  });

  it("is still bound by ownership: an admin cannot act as the lender or the borrower", async () => {
    const t = setup();
    const { toolId, loanId } = await fixturesFor(t);
    const root = await signInAdmin(t);

    await expectAppError(root.as.mutation(api.loans.approve, { loanId }), "FORBIDDEN");
    await expectAppError(root.as.mutation(api.loans.decline, { loanId }), "FORBIDDEN");
    await expectAppError(root.as.mutation(api.loans.cancel, { loanId }), "FORBIDDEN");
    await expectAppError(root.as.mutation(api.tools.update, { toolId, ...DRILL }), "FORBIDDEN");
    await expectAppError(root.as.mutation(api.tools.remove, { toolId }), "FORBIDDEN");
  });
});

describe("a member acting on another member's data", () => {
  it("cannot change, delete, or decide anything that belongs to someone else", async () => {
    const t = setup();
    const { toolId, loanId } = await fixturesFor(t);
    const eve = await signIn(t, "eve");

    await expectAppError(eve.as.mutation(api.tools.update, { toolId, ...DRILL }), "FORBIDDEN");
    await expectAppError(eve.as.mutation(api.tools.remove, { toolId }), "FORBIDDEN");
    for (const action of ["approve", "decline", "cancel", "markReturned"] as const) {
      await expectAppError(eve.as.mutation(api.loans[action], { loanId }), "NOT_FOUND");
    }
  });
});
