/// <reference types="vite/client" />
import rateLimiter from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { expect, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { isAppErrorData } from "../shared/errors";
import type { AppErrorCode } from "../shared/errors";
import schema from "./schema";

/**
 * Shared setup for the Convex tests. The file name has two dots, so Convex
 * does not deploy it.
 */

/**
 * Every Convex module, without the test files. `convex-test` needs the map.
 * Vite 8 does not match the extglob pattern from the Convex docs, so the
 * exclusions are separate negated patterns.
 *
 * `convex.config.ts` mounts a component, which only the Convex bundler can
 * evaluate. It holds no function, so the tests lose nothing without it.
 */
export const modules = import.meta.glob([
  "./**/*.{ts,js}",
  "!./**/*.test.ts",
  "!./**/*.d.ts",
  "!./test.setup.ts",
  "!./convex.config.ts",
]);

/** Tests run at a fixed instant, so every date rule has one right answer. */
export const NOW = new Date("2026-06-10T12:00:00.000Z");
export const TODAY = "2026-06-10";

/**
 * `convex-test` keeps a clock that never moves backward. A test that needs
 * old records starts in the past and moves the time forward.
 */
export const setup = (startAt: Date = NOW) => {
  vi.useFakeTimers();
  vi.setSystemTime(startAt);
  const t = convexTest(schema, modules);
  // The app mounts this component in convex/convex.config.ts. A test backend needs it too.
  rateLimiter.register(t);
  return t;
};

export type TestConvex = ReturnType<typeof setup>;

const ISSUER = "https://clerk.lendloop.test";

const identityOf = (id: string, name: string) => ({
  issuer: ISSUER,
  subject: id,
  tokenIdentifier: `${ISSUER}|${id}`,
  name,
  givenName: name.split(" ")[0],
  email: `${id}@example.com`,
  emailVerified: true,
});

/** The cast of the tests. Ada lends, Sam and Bo borrow, Root is the admin, Eve is a stranger. */
export const IDENTITIES = {
  ada: identityOf("ada", "Ada Lovelace"),
  sam: identityOf("sam", "Sam Carter"),
  bo: identityOf("bo", "Bo Jensen"),
  root: identityOf("root", "Root Admin"),
  eve: identityOf("eve", "Eve Stranger"),
} as const;

export type PersonName = keyof typeof IDENTITIES;

/** Signs a person in the way the app does: a session, then `ensureCurrent`. */
export const signIn = async (t: TestConvex, person: PersonName) => {
  const as = t.withIdentity(IDENTITIES[person]);
  const user = await as.mutation(api.users.ensureCurrent, {});
  return { as, userId: user._id };
};

export type Member = Awaited<ReturnType<typeof signIn>>;

export const signInAdmin = async (t: TestConvex): Promise<Member> => {
  const member = await signIn(t, "root");
  await t.mutation(internal.users.setRole, { email: IDENTITIES.root.email, role: "admin" });
  return member;
};

export const DRILL = {
  name: "Cordless drill",
  category: "power-tools",
  condition: "good",
  description: "18 V, two batteries.",
} as const;

export const listTool = (
  member: Member,
  overrides: Partial<Record<keyof typeof DRILL, string>> = {},
): Promise<Id<"tools">> => member.as.mutation(api.tools.create, { ...DRILL, ...overrides } as typeof DRILL);

export const JUNE_12_TO_14 = { startDate: "2026-06-12", endDate: "2026-06-14" } as const;
export const JUNE_20_TO_22 = { startDate: "2026-06-20", endDate: "2026-06-22" } as const;

/** Asserts that a call fails with an expected `ConvexError` code. */
export const expectAppError = async (
  call: Promise<unknown>,
  code: AppErrorCode,
  field?: string,
): Promise<void> => {
  const error: unknown = await call.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error, "the call must fail").toBeInstanceOf(ConvexError);
  const data: unknown = (error as ConvexError<string>).data;
  expect(isAppErrorData(data), "the error must carry app error data").toBe(true);
  expect(data).toMatchObject(field === undefined ? { code } : { code, field });
};

/** Lets the scheduled functions that are due run, and repeats until none is left. */
export const runScheduled = (t: TestConvex): Promise<void> => t.finishAllScheduledFunctions(vi.runAllTimers);
