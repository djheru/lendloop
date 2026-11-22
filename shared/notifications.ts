/**
 * Vocabulary of the notification ledger. See `docs/automation-contract.md`.
 */

export const LOAN_EVENT_TEMPLATES = [
  "loan.requested",
  "loan.approved",
  "loan.declined",
  "loan.cancelled",
  "loan.returned",
] as const;

export type LoanEventTemplate = (typeof LOAN_EVENT_TEMPLATES)[number];

export const REMINDER_TEMPLATE = "loan.overdue";

export const NOTIFICATION_TEMPLATES = [...LOAN_EVENT_TEMPLATES, REMINDER_TEMPLATE] as const;

export type NotificationTemplate = (typeof NOTIFICATION_TEMPLATES)[number];

export const NOTIFICATION_KINDS = ["loan_event", "overdue_reminder"] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/**
 * - `queued`: Convex has not delivered the event to n8n yet.
 * - `dispatched`: n8n accepted the webhook.
 * - `claimed`: n8n is about to send the message.
 * - `sent`: n8n sent the message.
 * - `failed`: n8n could not send the message.
 * - `undeliverable`: Convex could not reach n8n after all retries.
 */
export const NOTIFICATION_STATUSES = [
  "queued",
  "dispatched",
  "claimed",
  "sent",
  "failed",
  "undeliverable",
] as const;

export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/** The states that n8n can report. */
export const REPORTABLE_STATUSES = ["claimed", "sent", "failed"] as const;

export type ReportableStatus = (typeof REPORTABLE_STATUSES)[number];

export interface ReportOutcome {
  /** The state after the report. */
  status: NotificationStatus;
  /** True if the report changed the state. n8n sends only after an accepted claim. */
  accepted: boolean;
}

const CLAIMABLE: readonly NotificationStatus[] = ["queued", "dispatched", "failed"];

/**
 * The state machine of the contract, for a key that has a ledger row.
 *
 * Every transition is idempotent: the same report twice changes nothing the
 * second time. A message is sent at most once for each key, because only one
 * `claimed` report is ever accepted before a result.
 */
export const applyReport = (current: NotificationStatus, report: ReportableStatus): ReportOutcome => {
  if (report === "claimed") {
    return CLAIMABLE.includes(current)
      ? { status: "claimed", accepted: true }
      : { status: current, accepted: false };
  }
  return current === "claimed" ? { status: report, accepted: true } : { status: current, accepted: false };
};

/**
 * A message is "on its way" for a few seconds. After this long in `dispatched`
 * or `claimed` with no result, n8n stopped halfway and an admin must look.
 * The admin page and the retry function use the same limit.
 */
export const STALLED_AFTER_MS = 600_000;

/**
 * A loan event waits in `queued` between delivery attempts, 32 minutes at
 * most. One that is older has lost its delivery run, and the sweeper starts
 * a new one.
 */
export const STUCK_QUEUED_AFTER_MS = 2_700_000;
