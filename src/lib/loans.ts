import { isOverdue } from "@shared/loans";
import type { LoanStatus } from "@shared/loans";
import type { NotificationStatus, NotificationTemplate } from "@shared/notifications";

/** The loan fields that the helpers in this file read. */
export interface LoanLike {
  status: LoanStatus;
  startDate: string;
  endDate: string;
  closedReason: "listing_removed" | null;
  requestedAt: number;
}

export interface LoanGroups<T> {
  /** Requests that wait for the lender's answer, oldest first. */
  open: T[];
  /** Approved loans, the one that is due first at the top. */
  active: T[];
  /** Everything that is finished, newest first. */
  closed: T[];
}

/** Sorts loans into the three sections that both loan pages show. */
export const groupLoans = <T extends LoanLike>(loans: readonly T[]): LoanGroups<T> => ({
  open: loans.filter((loan) => loan.status === "requested").sort((a, b) => a.requestedAt - b.requestedAt),
  active: loans
    .filter((loan) => loan.status === "approved")
    .sort((a, b) => a.endDate.localeCompare(b.endDate)),
  closed: loans
    .filter((loan) => loan.status !== "requested" && loan.status !== "approved")
    .sort((a, b) => b.requestedAt - a.requestedAt),
});

export type StatusTone = "waiting" | "active" | "late" | "done" | "stopped";

export interface StatusChip {
  label: string;
  tone: StatusTone;
}

/** The status of a loan in the words of the UI. `today` is the reader's local date. */
export const describeStatus = (loan: LoanLike, today: string): StatusChip => {
  switch (loan.status) {
    case "requested":
      return { label: "Waiting for an answer", tone: "waiting" };
    case "approved":
      if (isOverdue(loan, today)) return { label: "Overdue", tone: "late" };
      return loan.startDate > today
        ? { label: "Approved", tone: "active" }
        : { label: "On loan", tone: "active" };
    case "returned":
      return { label: "Returned", tone: "done" };
    case "declined":
      return {
        label: loan.closedReason === "listing_removed" ? "Listing removed" : "Declined",
        tone: "stopped",
      };
    case "cancelled":
      return {
        label: loan.closedReason === "listing_removed" ? "Listing removed" : "Cancelled",
        tone: "stopped",
      };
  }
};

export interface ActivityLike {
  template: NotificationTemplate;
  status: NotificationStatus;
  toViewer: boolean;
}

export type ActivityTone = "ok" | "pending" | "problem";

export interface ActivityLine {
  text: string;
  tone: ActivityTone;
}

const SUBJECTS = {
  "loan.requested": "Request notice",
  "loan.approved": "Approval notice",
  "loan.declined": "Decline notice",
  "loan.cancelled": "Cancellation notice",
  "loan.returned": "Return notice",
  "loan.overdue": "Overdue reminder",
} as const satisfies Record<NotificationTemplate, string>;

const OUTCOMES = {
  queued: { verb: "on its way to", tone: "pending" },
  dispatched: { verb: "on its way to", tone: "pending" },
  claimed: { verb: "on its way to", tone: "pending" },
  sent: { verb: "sent to", tone: "ok" },
  failed: { verb: "not delivered to", tone: "problem" },
  undeliverable: { verb: "not delivered to", tone: "problem" },
} as const satisfies Record<NotificationStatus, { verb: string; tone: ActivityTone }>;

/**
 * One line of automation activity on a loan, for example
 * `Overdue reminder sent to Sam` or `Approval notice sent to you`.
 */
export const describeActivity = (activity: ActivityLike, counterpartFirstName: string): ActivityLine => {
  const outcome = OUTCOMES[activity.status];
  const recipient = activity.toViewer ? "you" : counterpartFirstName;
  return { text: `${SUBJECTS[activity.template]} ${outcome.verb} ${recipient}`, tone: outcome.tone };
};
