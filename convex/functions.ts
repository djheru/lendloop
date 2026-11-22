import { customCtx, customMutation, customQuery } from "convex-helpers/server/customFunctions";
import { mutation as rawMutation, query as rawQuery } from "./_generated/server";
import { requireAdmin, requireIdentity, requireUser } from "./model/auth";

/**
 * Every public Convex function in this app is built with one of these
 * builders. The builder name states who can call the function, and the check
 * runs before the handler. ESLint forbids the raw `query` and `mutation`
 * builders in every other file, so a function cannot skip its check.
 *
 * | Builder            | Caller                         | Adds to `ctx`  |
 * | ------------------ | ------------------------------ | -------------- |
 * | `publicQuery`      | Anyone, signed in or not       | nothing        |
 * | `identityMutation` | A valid Clerk session          | `ctx.identity` |
 * | `userQuery`        | A member with a user row       | `ctx.user`     |
 * | `userMutation`     | A member with a user row       | `ctx.user`     |
 * | `adminQuery`       | A member whose role is `admin` | `ctx.user`     |
 * | `adminMutation`    | A member whose role is `admin` | `ctx.user`     |
 *
 * A role check answers "can this person use this function". Each handler
 * still checks ownership of the specific document it touches.
 */

/** No sign-in needed. Return only data that the whole internet can see. */
export const publicQuery = customQuery(
  rawQuery,
  customCtx(async () => ({})),
);

/** For the first call after sign-in, before the user row exists. */
export const identityMutation = customMutation(
  rawMutation,
  customCtx(async (ctx) => ({ identity: await requireIdentity(ctx) })),
);

export const userQuery = customQuery(
  rawQuery,
  customCtx(async (ctx) => ({ user: await requireUser(ctx) })),
);

export const userMutation = customMutation(
  rawMutation,
  customCtx(async (ctx) => ({ user: await requireUser(ctx) })),
);

export const adminQuery = customQuery(
  rawQuery,
  customCtx(async (ctx) => ({ user: await requireAdmin(ctx) })),
);

export const adminMutation = customMutation(
  rawMutation,
  customCtx(async (ctx) => ({ user: await requireAdmin(ctx) })),
);
