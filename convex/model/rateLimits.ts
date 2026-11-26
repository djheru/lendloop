import { DAY, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import type { RateLimitConfig } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { appError } from "./errors";

/**
 * How often one member can do the two things that reach other people.
 *
 * - A request sends an email to the lender. A member who asks and cancels in
 *   a loop could fill a neighbor's inbox, and the caps on open requests do
 *   not stop that, because a cancelled request is not open.
 * - A listing puts its name on the public page.
 *
 * Each limit is a token bucket: a member can use 10 in one go, and gets 20
 * back over a day. The count belongs to the member. It bounds one account,
 * not a person who makes many accounts.
 */
export const RATE_LIMITS = {
  requestLoan: { kind: "token bucket", rate: 20, period: DAY, capacity: 10 },
  createTool: { kind: "token bucket", rate: 20, period: DAY, capacity: 10 },
} as const satisfies Record<string, RateLimitConfig>;

export type RateLimitName = keyof typeof RATE_LIMITS;

export const RATE_LIMIT_NAMES = Object.keys(RATE_LIMITS) as RateLimitName[];

const REFUSALS = {
  requestLoan: "You sent many requests in a short time.",
  createTool: "You listed many tools in a short time.",
} as const satisfies Record<RateLimitName, string>;

const rateLimiter = new RateLimiter(components.rateLimiter, RATE_LIMITS);

const waitText = (milliseconds: number): string => {
  const minutes = Math.ceil(milliseconds / MINUTE);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
};

/**
 * Takes one unit of the member's allowance, or throws `RATE_LIMITED`.
 *
 * Call it after the other checks, so a request that the server refuses for
 * another reason costs an honest member nothing. The count is part of the
 * mutation's transaction: it commits or rolls back with the request.
 */
export const consumeRateLimit = async (
  ctx: MutationCtx,
  name: RateLimitName,
  userId: Id<"users">,
): Promise<void> => {
  const status = await rateLimiter.limit(ctx, name, { key: userId });
  if (!status.ok) {
    throw appError("RATE_LIMITED", `${REFUSALS[name]} Try again in ${waitText(status.retryAfter)}.`);
  }
};

/** Gives a member the full allowance back. */
export const resetRateLimits = async (ctx: MutationCtx, userId: Id<"users">): Promise<void> => {
  await Promise.all(RATE_LIMIT_NAMES.map((name) => rateLimiter.reset(ctx, name, { key: userId })));
};
