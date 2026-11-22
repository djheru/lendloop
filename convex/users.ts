import type { UserIdentity } from "convex/server";
import { v } from "convex/values";
import type { Infer } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";
import { identityMutation, publicQuery } from "./functions";
import { getCurrentUser } from "./model/auth";
import { appError } from "./model/errors";
import { looksLikeLink } from "../shared/catalog";
import { userRoleValidator } from "./validators";

const NAME_MAX_LENGTH = 80;
const FIRST_NAME_MAX_LENGTH = 40;

/** Shown when Clerk has no usable name. It gives nothing away about the person. */
export const FALLBACK_NAME = "Neighbor";

/**
 * A name is letters, with spaces, periods, apostrophes, and hyphens inside.
 * First names travel into the emails that LendLoop sends to other members.
 * A person sets their own name in Clerk, so anything that could read as a
 * message or a link ("Account locked, see evil.example") is not a name here.
 */
const NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u;

/** What the app knows about the signed-in member. No email: the UI has no use for it. */
const currentUserValidator = v.object({
  _id: v.id("users"),
  name: v.string(),
  firstName: v.string(),
  role: userRoleValidator,
  trustedLender: v.boolean(),
});

type CurrentUser = Infer<typeof currentUserValidator>;

const toCurrentUser = (user: Doc<"users">): CurrentUser => ({
  _id: user._id,
  name: user.name,
  firstName: user.firstName,
  role: user.role,
  trustedLender: user.trustedLender,
});

interface Profile {
  email: string;
  name: string;
  firstName: string;
}

const cleanName = (value: string | undefined, maxLength: number): string | null => {
  const text = (value ?? "").trim().replace(/\s+/g, " ");
  const isName =
    text.length > 0 && text.length <= maxLength && NAME_PATTERN.test(text) && !looksLikeLink(text);
  return isName ? text : null;
};

const firstWord = (value: string): string => value.split(" ")[0];

/** Reads the profile claims of the Clerk token. See `scripts/setup-clerk.mts`. */
const profileFromIdentity = (identity: UserIdentity): Profile => {
  const email = identity.email?.trim().toLowerCase();
  if (!email) {
    throw appError(
      "INVALID_ARGUMENT",
      "Your account has no email address. Add one and sign in again.",
      "email",
    );
  }
  // The claim must say `true`. A token without the claim does not pass.
  if (identity.emailVerified !== true) {
    throw appError("FORBIDDEN", "Verify your email address, then sign in again.");
  }

  // The fallback is a fixed word. It is never built from the email address,
  // which other members must not see.
  const name = cleanName(identity.name, NAME_MAX_LENGTH);
  const firstName =
    cleanName(identity.givenName, FIRST_NAME_MAX_LENGTH) ??
    cleanName(name === null ? undefined : firstWord(name), FIRST_NAME_MAX_LENGTH) ??
    FALLBACK_NAME;
  return { email, name: name ?? firstName, firstName };
};

/**
 * Creates the caller's user row on the first sign-in and keeps the profile
 * fields current after that. The app calls it one time after each sign-in.
 *
 * A new member always starts with the role `user`. No public function can
 * change a role. See `setRole`.
 */
export const ensureCurrent = identityMutation({
  args: {},
  returns: currentUserValidator,
  handler: async (ctx) => {
    const profile = profileFromIdentity(ctx.identity);
    const existing = await getCurrentUser(ctx);

    if (existing === null) {
      const userId = await ctx.db.insert("users", {
        tokenIdentifier: ctx.identity.tokenIdentifier,
        ...profile,
        role: "user",
        trustedLender: false,
        listingCount: 0,
      });
      return {
        _id: userId,
        name: profile.name,
        firstName: profile.firstName,
        role: "user" as const,
        trustedLender: false,
      };
    }

    const isCurrent =
      existing.email === profile.email &&
      existing.name === profile.name &&
      existing.firstName === profile.firstName;
    if (!isCurrent) await ctx.db.patch("users", existing._id, profile);
    return toCurrentUser({ ...existing, ...profile });
  },
});

/** The signed-in member, or `null` for a visitor and before `ensureCurrent` ran. */
export const current = publicQuery({
  args: {},
  returns: v.union(v.null(), currentUserValidator),
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    return user === null ? null : toCurrentUser(user);
  },
});

/**
 * Grants or removes the admin role. This function is internal: the app and
 * the internet cannot call it. A person with access to the deployment runs it:
 *
 *   npx convex run users:setRole '{"email":"ada@example.com","role":"admin"}'
 */
export const setRole = internalMutation({
  args: { email: v.string(), role: userRoleValidator },
  returns: v.null(),
  handler: async (ctx, args) => {
    const email = args.email.trim().toLowerCase();
    const matches = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .take(2);
    if (matches.length !== 1) {
      throw new Error(
        `Expected one user with that email address, found ${matches.length}. They must sign in first.`,
      );
    }
    await ctx.db.patch("users", matches[0]._id, { role: args.role });
    console.info("Role changed", { userId: matches[0]._id, role: args.role });
    return null;
  },
});
