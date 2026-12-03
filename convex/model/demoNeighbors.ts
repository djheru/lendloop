import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { LoanEventTemplate } from "../../shared/notifications";

/**
 * Demo neighbors are the people that `seed:demo` puts on the board, so that a
 * visitor has tools to look at and to borrow. See `../seed.ts`.
 *
 * A demo neighbor has no Clerk account and no mailbox. Two rules follow:
 *
 * - LendLoop records no message for a demo neighbor and sends none. The
 *   address of a demo neighbor does not exist, so an email would bounce.
 *   Three places pick a recipient, and each one has the rule:
 *   `enqueueLoanEvent` records nothing, and `getJob` and `prepareReminders`
 *   in `../automation/` give n8n no address of a demo neighbor.
 * - A demo neighbor cannot read a request, so it answers by itself. It
 *   approves a request after a short time, or declines it if it cannot
 *   approve, and takes the tool back some minutes later. A visitor with one
 *   account then sees a whole loan.
 *
 * A deployment without demo neighbors runs none of this.
 */

/** No sign-in provider has this address: `.invalid` is a reserved name that never resolves. */
const DEMO_ISSUER = "https://seed.lendloop.invalid";

/** A token identifier is `issuer|subject`. Every demo neighbor has this start, and no member has it. */
const TOKEN_PREFIX = `${DEMO_ISSUER}|`;

/**
 * The end of the index range of the prefix. `}` is the character after `|`,
 * so every text that starts with the prefix sorts before this one.
 */
const TOKEN_PREFIX_END = `${DEMO_ISSUER}}`;

/** A cap on the query below. The seed has three demo neighbors. */
const MAX_DEMO_NEIGHBORS = 20;

/** How long a demo neighbor takes to answer a request. */
export const DEMO_ANSWER_DELAY_MS = 30_000;

/** How long a demo neighbor lets a member keep a tool. */
export const DEMO_RETURN_DELAY_MS = 600_000;

export const demoTokenIdentifier = (id: string): string => `${TOKEN_PREFIX}${id}`;

export const isDemoNeighbor = (user: Pick<Doc<"users">, "tokenIdentifier">): boolean =>
  user.tokenIdentifier.startsWith(TOKEN_PREFIX);

/** Every demo neighbor of the deployment, also one that a later version of the seed no longer has. */
export const listDemoNeighbors = (ctx: QueryCtx): Promise<Doc<"users">[]> =>
  ctx.db
    .query("users")
    .withIndex("by_tokenIdentifier", (q) =>
      q.gte("tokenIdentifier", TOKEN_PREFIX).lt("tokenIdentifier", TOKEN_PREFIX_END),
    )
    .take(MAX_DEMO_NEIGHBORS);

export interface DemoLoanEvent {
  loanId: Id<"loans">;
  template: LoanEventTemplate;
}

/**
 * What a demo neighbor does with a loan event. A member gets an email and
 * then acts. A demo neighbor acts by itself: a request gets an answer after
 * a short time. No other event needs an action.
 */
export const reactToLoanEvent = async (ctx: MutationCtx, event: DemoLoanEvent): Promise<void> => {
  if (event.template !== "loan.requested") return;
  await ctx.scheduler.runAfter(DEMO_ANSWER_DELAY_MS, internal.demoNeighbors.answerRequest, {
    loanId: event.loanId,
  });
};
