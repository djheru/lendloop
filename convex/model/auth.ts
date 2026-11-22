import type { UserIdentity } from "convex/server";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { appError } from "./errors";

type ReadCtx = QueryCtx | MutationCtx;

/**
 * Access control starts here. The caller's identity always comes from the
 * verified token. No function accepts a user ID as an argument to decide who
 * the caller is.
 */

/** The verified token, or an `UNAUTHENTICATED` error. */
export const requireIdentity = async (ctx: ReadCtx): Promise<UserIdentity> => {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) throw appError("UNAUTHENTICATED", "Sign in to continue.");
  return identity;
};

/** The caller's user row, or `null` for a visitor or a first-time sign-in. */
export const getCurrentUser = async (ctx: ReadCtx): Promise<Doc<"users"> | null> => {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_tokenIdentifier", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
};

/** The caller's user row, or an `UNAUTHENTICATED` error. */
export const requireUser = async (ctx: ReadCtx): Promise<Doc<"users">> => {
  const user = await getCurrentUser(ctx);
  if (user === null) throw appError("UNAUTHENTICATED", "Sign in to continue.");
  return user;
};

export const isAdmin = (user: Doc<"users">): boolean => user.role === "admin";

/** The caller's user row if the caller is an admin, otherwise an error. */
export const requireAdmin = async (ctx: ReadCtx): Promise<Doc<"users">> => {
  const user = await requireUser(ctx);
  if (!isAdmin(user)) throw appError("FORBIDDEN", "This action needs an admin.");
  return user;
};
