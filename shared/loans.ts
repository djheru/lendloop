import { addDays, daysBetween, parseIsoDate } from "./dates";
import type { IsoDate } from "./dates";

export const LOAN_STATUSES = ["requested", "approved", "declined", "cancelled", "returned"] as const;

export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const LOAN_STATUS_LABELS = {
  requested: "Requested",
  approved: "Approved",
  declined: "Declined",
  cancelled: "Cancelled",
  returned: "Returned",
} as const satisfies Record<LoanStatus, string>;

/** The longest loan, counted in calendar days with both ends included. */
export const MAX_LOAN_DAYS = 30;

/** How far ahead a loan can start. */
export const MAX_ADVANCE_DAYS = 90;

/**
 * The server uses the UTC date. A borrower west of UTC can still be on the
 * previous calendar day, so a start date one day before the UTC date is valid.
 */
export const START_DATE_GRACE_DAYS = 1;

export const LOAN_WINDOW_ISSUES = [
  "invalid_start_date",
  "invalid_end_date",
  "end_before_start",
  "starts_in_past",
  "too_long",
  "too_far_ahead",
] as const;

export type LoanWindowIssue = (typeof LOAN_WINDOW_ISSUES)[number];

export const LOAN_WINDOW_MESSAGES = {
  invalid_start_date: "Choose a valid start date.",
  invalid_end_date: "Choose a valid return date.",
  end_before_start: "The return date must be on or after the start date.",
  starts_in_past: "The start date is in the past.",
  too_long: `A loan can last ${MAX_LOAN_DAYS} days at most.`,
  too_far_ahead: `A loan can start ${MAX_ADVANCE_DAYS} days from now at most.`,
} as const satisfies Record<LoanWindowIssue, string>;

/** The form field that each issue belongs to. */
export const LOAN_WINDOW_FIELDS = {
  invalid_start_date: "startDate",
  invalid_end_date: "endDate",
  end_before_start: "endDate",
  starts_in_past: "startDate",
  too_long: "endDate",
  too_far_ahead: "startDate",
} as const satisfies Record<LoanWindowIssue, "startDate" | "endDate">;

export interface LoanWindowInput {
  startDate: string;
  endDate: string;
  today: IsoDate;
}

export type LoanWindowResult =
  { ok: true; startDate: IsoDate; endDate: IsoDate; days: number } | { ok: false; issue: LoanWindowIssue };

/**
 * Checks the dates of a borrow request. The UI calls it for instant feedback.
 * The Convex mutation calls it again and its answer is the one that counts.
 */
export const checkLoanWindow = ({ startDate, endDate, today }: LoanWindowInput): LoanWindowResult => {
  const start = parseIsoDate(startDate);
  if (start === null) return { ok: false, issue: "invalid_start_date" };

  const end = parseIsoDate(endDate);
  if (end === null) return { ok: false, issue: "invalid_end_date" };

  if (end < start) return { ok: false, issue: "end_before_start" };
  if (start < addDays(today, -START_DATE_GRACE_DAYS)) return { ok: false, issue: "starts_in_past" };
  if (start > addDays(today, MAX_ADVANCE_DAYS)) return { ok: false, issue: "too_far_ahead" };

  const days = daysBetween(start, end) + 1;
  if (days > MAX_LOAN_DAYS) return { ok: false, issue: "too_long" };

  return { ok: true, startDate: start, endDate: end, days };
};

/** True if an approved loan is past its return date on `today`. */
export const isOverdue = (loan: { status: LoanStatus; endDate: string }, today: string): boolean =>
  loan.status === "approved" && loan.endDate < today;
