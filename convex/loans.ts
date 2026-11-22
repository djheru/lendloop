import { v } from "convex/values";
import { userMutation, userQuery } from "./functions";
import {
  approveRequest,
  cancelRequest,
  completeLoan,
  createRequest,
  declineRequest,
  listLoansFor,
  loanViewValidator,
  requireLoanAccess,
  requireParty,
} from "./model/loans";

/** The requests that the caller made as a borrower. */
export const listMine = userQuery({
  args: {},
  returns: v.array(loanViewValidator),
  handler: (ctx) => listLoansFor(ctx, ctx.user, "borrower"),
});

/** The requests for the caller's own tools. */
export const listIncoming = userQuery({
  args: {},
  returns: v.array(loanViewValidator),
  handler: (ctx) => listLoansFor(ctx, ctx.user, "lender"),
});

/** Ask to borrow a tool for a date range. */
export const request = userMutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  returns: v.id("loans"),
  handler: (ctx, args) => createRequest(ctx, ctx.user, args),
});

/** The borrower withdraws a request that has no answer yet. */
export const cancel = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const access = await requireLoanAccess(ctx, ctx.user, loanId);
    requireParty(access, ["borrower"], "Only the borrower can cancel a request.");
    await cancelRequest(ctx, access.loan);
    return null;
  },
});

/** The lender approves a request for their own tool. */
export const approve = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const access = await requireLoanAccess(ctx, ctx.user, loanId);
    requireParty(access, ["lender"], "Only the lender can approve a request.");
    await approveRequest(ctx, access.loan);
    return null;
  },
});

/** The lender declines a request for their own tool. */
export const decline = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const access = await requireLoanAccess(ctx, ctx.user, loanId);
    requireParty(access, ["lender"], "Only the lender can decline a request.");
    await declineRequest(ctx, access.loan);
    return null;
  },
});

/**
 * The lender confirms that the tool is back. The borrower cannot do this,
 * because only the lender knows that the tool arrived. An admin can do it to
 * resolve a dispute.
 */
export const markReturned = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const access = await requireLoanAccess(ctx, ctx.user, loanId);
    requireParty(access, ["lender", "admin"], "Only the lender can mark a loan as returned.");
    await completeLoan(ctx, access.loan);
    return null;
  },
});
