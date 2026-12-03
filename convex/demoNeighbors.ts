import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { LoanStatus } from "../shared/loans";
import { DEMO_RETURN_DELAY_MS, isDemoNeighbor } from "./model/demoNeighbors";
import { approveRequest, completeLoan, datesAreOver, declineRequest } from "./model/loans";

/**
 * What a demo neighbor does by itself. See `./model/demoNeighbors.ts` for the
 * reason. Convex schedules these two functions. Both are internal, and both
 * use the same model functions as a member's own approval, so every loan rule
 * holds and the borrower gets the same messages.
 */

/**
 * The loan, if it has this status and its lender is a demo neighbor.
 * Otherwise `null`: the member or an admin acted first, the demo data was
 * removed, or the loan belongs to a member. These functions never act for a
 * member, also when a person with access to the deployment runs one by hand.
 */
const loadDemoLoan = async (
  ctx: MutationCtx,
  loanId: Id<"loans">,
  status: LoanStatus,
): Promise<Doc<"loans"> | null> => {
  const loan = await ctx.db.get("loans", loanId);
  if (loan === null || loan.status !== status) return null;
  const lender = await ctx.db.get("users", loan.lenderId);
  return lender !== null && isDemoNeighbor(lender) ? loan : null;
};

/**
 * A demo neighbor approves a request if it can, and declines it if it
 * cannot: the tool is out, the dates are over, or the listing is gone. These
 * are the cases in which `approveRequest` refuses. A request must not stay
 * open with nobody to answer it, so the answer is then "no".
 */
export const answerRequest = internalMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await loadDemoLoan(ctx, loanId, "requested");
    if (loan === null) return null;

    const tool = await ctx.db.get("tools", loan.toolId);
    if (tool === null || tool.activeLoan !== undefined || datesAreOver(loan, Date.now())) {
      await declineRequest(ctx, loan);
      return null;
    }

    await approveRequest(ctx, loan);
    await ctx.scheduler.runAfter(DEMO_RETURN_DELAY_MS, internal.demoNeighbors.takeBack, { loanId });
    return null;
  },
});

/** A demo neighbor marks the loan as returned, so the tool is free for the next visitor. */
export const takeBack = internalMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await loadDemoLoan(ctx, loanId, "approved");
    if (loan !== null) await completeLoan(ctx, loan);
    return null;
  },
});
