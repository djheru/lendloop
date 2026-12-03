import { v } from "convex/values";
import type { Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { addDays, rangesOverlap, toIsoDate } from "../../shared/dates";
import {
  checkLoanWindow,
  LOAN_STATUSES,
  LOAN_STATUS_LABELS,
  LOAN_WINDOW_FIELDS,
  LOAN_WINDOW_MESSAGES,
  START_DATE_GRACE_DAYS,
} from "../../shared/loans";
import type { LoanStatus } from "../../shared/loans";
import { loanStatusValidator } from "../validators";
import { isAdmin } from "./auth";
import { appError } from "./errors";
import { enqueueLoanEvent, loadLoanActivity, loanActivityValidator } from "./notifications";
import { consumeRateLimit } from "./rateLimits";
import { MAX_PENDING_REQUESTS_PER_TOOL } from "./tools";

/** A cap on open requests for each borrower. It bounds the checks below. */
export const MAX_OPEN_REQUESTS_PER_BORROWER = 20;

/** How many loans of each status one list query returns, newest first. */
export const LIST_LIMITS = {
  requested: 30,
  approved: 30,
  returned: 15,
  declined: 10,
  cancelled: 10,
} as const satisfies Record<LoanStatus, number>;

export type LoanParty = "lender" | "borrower" | "admin";

export interface LoanAccess {
  loan: Doc<"loans">;
  /** How the caller relates to the loan. A party who is also an admin acts as the party. */
  party: LoanParty;
}

const partyOf = (loan: Doc<"loans">, user: Doc<"users">): LoanParty | null => {
  if (loan.lenderId === user._id) return "lender";
  if (loan.borrowerId === user._id) return "borrower";
  return isAdmin(user) ? "admin" : null;
};

/**
 * Loads a loan for the caller. A loan is private to its two parties and to
 * admins. A stranger gets `NOT_FOUND`, the same answer as for an ID that does
 * not exist, so nobody can probe for other people's loans.
 */
export const requireLoanAccess = async (
  ctx: QueryCtx,
  user: Doc<"users">,
  loanId: Id<"loans">,
): Promise<LoanAccess> => {
  const loan = await ctx.db.get("loans", loanId);
  const party = loan === null ? null : partyOf(loan, user);
  if (loan === null || party === null) throw appError("NOT_FOUND", "This request no longer exists.");
  return { loan, party };
};

/** Throws `FORBIDDEN` unless the caller relates to the loan in an allowed way. */
export const requireParty = (access: LoanAccess, allowed: readonly LoanParty[], message: string): void => {
  if (!allowed.includes(access.party)) throw appError("FORBIDDEN", message);
};

const requireOpenRequest = (loan: Doc<"loans">): void => {
  if (loan.status !== "requested") {
    throw appError("CONFLICT", `This request is already ${LOAN_STATUS_LABELS[loan.status].toLowerCase()}.`);
  }
};

export interface RequestInput {
  toolId: Id<"tools">;
  startDate: string;
  endDate: string;
}

/** A member asks to borrow a tool. The lender hears about it. */
export const createRequest = async (
  ctx: MutationCtx,
  borrower: Doc<"users">,
  input: RequestInput,
): Promise<Id<"loans">> => {
  const tool = await ctx.db.get("tools", input.toolId);
  if (tool === null) throw appError("NOT_FOUND", "This listing no longer exists.");
  if (tool.ownerId === borrower._id) throw appError("FORBIDDEN", "You cannot borrow your own tool.");

  const loanWindow = checkLoanWindow({
    startDate: input.startDate,
    endDate: input.endDate,
    today: toIsoDate(Date.now()),
  });
  if (!loanWindow.ok) {
    throw appError(
      "INVALID_ARGUMENT",
      LOAN_WINDOW_MESSAGES[loanWindow.issue],
      LOAN_WINDOW_FIELDS[loanWindow.issue],
    );
  }

  if (tool.activeLoan !== undefined && rangesOverlap(tool.activeLoan, loanWindow)) {
    throw appError(
      "CONFLICT",
      `This tool is on loan until ${tool.activeLoan.endDate}. Choose dates after that.`,
      "startDate",
    );
  }

  const [borrowerRequests, toolRequests] = await Promise.all([
    ctx.db
      .query("loans")
      .withIndex("by_borrowerId_and_status", (q) =>
        q.eq("borrowerId", borrower._id).eq("status", "requested"),
      )
      .take(MAX_OPEN_REQUESTS_PER_BORROWER),
    ctx.db
      .query("loans")
      .withIndex("by_toolId_and_status", (q) => q.eq("toolId", tool._id).eq("status", "requested"))
      .take(MAX_PENDING_REQUESTS_PER_TOOL),
  ]);

  if (borrowerRequests.some((request) => request.toolId === tool._id)) {
    throw appError("CONFLICT", "You already have an open request for this tool.");
  }
  if (borrowerRequests.length >= MAX_OPEN_REQUESTS_PER_BORROWER) {
    throw appError("LIMIT_REACHED", "You have too many open requests. Cancel one or wait for an answer.");
  }
  if (toolRequests.length >= MAX_PENDING_REQUESTS_PER_TOOL) {
    throw appError("LIMIT_REACHED", "This tool has too many open requests. Try again later.");
  }

  // The caps above count open requests only. This one counts every request,
  // so a member who asks and cancels in a loop cannot fill the lender's inbox.
  await consumeRateLimit(ctx, "requestLoan", borrower._id);

  const loanId = await ctx.db.insert("loans", {
    toolId: tool._id,
    toolName: tool.name,
    lenderId: tool.ownerId,
    borrowerId: borrower._id,
    startDate: loanWindow.startDate,
    endDate: loanWindow.endDate,
    status: "requested",
  });
  await enqueueLoanEvent(ctx, { loanId, recipientId: tool.ownerId, template: "loan.requested" });
  return loanId;
};

/**
 * True if a loan for these dates cannot start any more: its last day is
 * before yesterday. Yesterday still counts, for the same reason as in
 * `checkLoanWindow`: the server uses the UTC date.
 */
export const datesAreOver = (loan: Pick<Doc<"loans">, "endDate">, now: number): boolean =>
  loan.endDate < addDays(toIsoDate(now), -START_DATE_GRACE_DAYS);

/** The lender says no. The borrower hears about it. */
export const declineRequest = async (ctx: MutationCtx, loan: Doc<"loans">): Promise<void> => {
  requireOpenRequest(loan);
  await ctx.db.patch("loans", loan._id, { status: "declined", decidedAt: Date.now() });
  await enqueueLoanEvent(ctx, { loanId: loan._id, recipientId: loan.borrowerId, template: "loan.declined" });
};

/**
 * The lender says yes. The tool is on loan from this moment until the lender
 * marks it as returned. Open requests for overlapping dates cannot happen any
 * more, so they are declined in the same transaction.
 *
 * Convex runs a mutation as a serializable transaction. Two approvals for the
 * same tool cannot both see "no active loan": one commits, and Convex reruns
 * the other, which then fails with `CONFLICT`.
 */
export const approveRequest = async (ctx: MutationCtx, loan: Doc<"loans">): Promise<void> => {
  requireOpenRequest(loan);

  const tool = await ctx.db.get("tools", loan.toolId);
  if (tool === null) throw appError("NOT_FOUND", "This listing no longer exists.");
  if (tool.activeLoan !== undefined) {
    throw appError(
      "CONFLICT",
      `This tool is on loan until ${tool.activeLoan.endDate}. Mark that loan as returned first.`,
    );
  }

  const now = Date.now();
  if (datesAreOver(loan, now)) {
    throw appError("CONFLICT", "These dates have passed. Decline the request so the borrower can ask again.");
  }

  await ctx.db.patch("loans", loan._id, { status: "approved", decidedAt: now });
  await ctx.db.patch("tools", tool._id, {
    availability: "on_loan",
    activeLoan: {
      loanId: loan._id,
      borrowerId: loan.borrowerId,
      startDate: loan.startDate,
      endDate: loan.endDate,
    },
  });
  await enqueueLoanEvent(ctx, { loanId: loan._id, recipientId: loan.borrowerId, template: "loan.approved" });

  const otherRequests = await ctx.db
    .query("loans")
    .withIndex("by_toolId_and_status", (q) => q.eq("toolId", tool._id).eq("status", "requested"))
    .take(MAX_PENDING_REQUESTS_PER_TOOL);
  for (const other of otherRequests) {
    if (rangesOverlap(other, loan)) await declineRequest(ctx, other);
  }
};

/** The borrower withdraws an open request. The lender hears about it. */
export const cancelRequest = async (ctx: MutationCtx, loan: Doc<"loans">): Promise<void> => {
  requireOpenRequest(loan);
  await ctx.db.patch("loans", loan._id, { status: "cancelled", decidedAt: Date.now() });
  await enqueueLoanEvent(ctx, { loanId: loan._id, recipientId: loan.lenderId, template: "loan.cancelled" });
};

/** The tool is back. The listing is available again and the borrower hears about it. */
export const completeLoan = async (ctx: MutationCtx, loan: Doc<"loans">): Promise<void> => {
  if (loan.status !== "approved") {
    throw appError(
      "CONFLICT",
      loan.status === "returned"
        ? "This loan is already marked as returned."
        : "Only an approved loan can be marked as returned.",
    );
  }

  await ctx.db.patch("loans", loan._id, { status: "returned", returnedAt: Date.now() });

  const tool = await ctx.db.get("tools", loan.toolId);
  if (tool !== null && tool.activeLoan?.loanId === loan._id) {
    await ctx.db.patch("tools", tool._id, { availability: "available", activeLoan: undefined });
  }
  await enqueueLoanEvent(ctx, { loanId: loan._id, recipientId: loan.borrowerId, template: "loan.returned" });
};

/** What a party sees of a loan. The other party appears by first name only. */
export const loanViewValidator = v.object({
  _id: v.id("loans"),
  toolName: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  status: loanStatusValidator,
  closedReason: v.union(v.null(), v.literal("listing_removed")),
  requestedAt: v.number(),
  counterpart: v.object({ firstName: v.string(), trustedLender: v.boolean() }),
  activity: v.array(loanActivityValidator),
});

export type LoanView = Infer<typeof loanViewValidator>;

export type LoanSide = "borrower" | "lender";

const FORMER_MEMBER = { firstName: "A former member", trustedLender: false } as const;

const toLoanView = async (
  ctx: QueryCtx,
  loan: Doc<"loans">,
  viewer: Doc<"users">,
  side: LoanSide,
): Promise<LoanView> => {
  const counterpartId = side === "borrower" ? loan.lenderId : loan.borrowerId;
  const [counterpart, activity] = await Promise.all([
    ctx.db.get("users", counterpartId),
    loadLoanActivity(ctx, loan._id, viewer),
  ]);
  return {
    _id: loan._id,
    toolName: loan.toolName,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    closedReason: loan.closedReason ?? null,
    requestedAt: loan._creationTime,
    counterpart: counterpart
      ? { firstName: counterpart.firstName, trustedLender: counterpart.trustedLender }
      : FORMER_MEMBER,
    activity,
  };
};

const loadByStatus = (
  ctx: QueryCtx,
  viewer: Doc<"users">,
  side: LoanSide,
  status: LoanStatus,
): Promise<Doc<"loans">[]> =>
  side === "borrower"
    ? ctx.db
        .query("loans")
        .withIndex("by_borrowerId_and_status", (q) => q.eq("borrowerId", viewer._id).eq("status", status))
        .order("desc")
        .take(LIST_LIMITS[status])
    : ctx.db
        .query("loans")
        .withIndex("by_lenderId_and_status", (q) => q.eq("lenderId", viewer._id).eq("status", status))
        .order("desc")
        .take(LIST_LIMITS[status]);

/**
 * The caller's own loans on one side, newest first inside each status.
 * The caller's ID comes from the session, never from an argument.
 */
export const listLoansFor = async (
  ctx: QueryCtx,
  viewer: Doc<"users">,
  side: LoanSide,
): Promise<LoanView[]> => {
  const groups = await Promise.all(LOAN_STATUSES.map((status) => loadByStatus(ctx, viewer, side, status)));
  return await Promise.all(groups.flat().map((loan) => toLoanView(ctx, loan, viewer, side)));
};
