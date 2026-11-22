import type { ReactNode } from "react";
import type { LoanView } from "@convex/model/loans";
import { Chip } from "@/components/ui/chip";
import { TrustedMark } from "@/components/ui/trusted-mark";
import { cx } from "@/lib/cx";
import { countDays, describeDue, formatRange } from "@/lib/dates";
import { describeStatus } from "@/lib/loans";
import { daysBetween, parseIsoDate } from "@shared/dates";
import { ActivityList } from "./activity-list";

export type LoanSide = "borrower" | "lender";

interface LoanRowProps {
  loan: LoanView;
  /** Which party reads this row. */
  side: LoanSide;
  /** The reader's local date. */
  today: string;
  now: number;
  /** The buttons for what this reader can do with the loan. */
  actions?: ReactNode;
}

const COUNTERPART_LABEL = { borrower: "Lender", lender: "Borrower" } as const satisfies Record<
  LoanSide,
  string
>;

const DUE_TONE = {
  calm: "text-muted",
  soon: "font-semibold text-ink",
  late: "font-semibold text-alert",
} as const;

const lengthOf = (loan: LoanView): string | null => {
  const [start, end] = [parseIsoDate(loan.startDate), parseIsoDate(loan.endDate)];
  return start === null || end === null ? null : countDays(daysBetween(start, end) + 1);
};

/** One loan as a ledger line: the tool, the other party, the dates, the state, the activity. */
export const LoanRow = ({ loan, side, today, now, actions }: LoanRowProps) => {
  const status = describeStatus(loan, today);
  const due = loan.status === "approved" ? describeDue(loan.endDate, today) : null;

  return (
    <li className="border-b border-line py-5" data-status={loan.status}>
      <article className="grid gap-x-8 gap-y-3 md:grid-cols-[minmax(0,1fr)_11rem_13.5rem] md:items-start">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h3 className="font-display text-[1.75rem] leading-none font-bold break-words uppercase">
              {loan.toolName}
            </h3>
            <Chip tone={status.tone}>{status.label}</Chip>
          </div>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
            <span>
              {COUNTERPART_LABEL[side]}:{" "}
              <span className="font-medium text-ink">{loan.counterpart.firstName}</span>
            </span>
            {side === "borrower" && loan.counterpart.trustedLender && (
              <TrustedMark className="text-sm text-ink" />
            )}
          </p>
        </div>

        <div>
          <p className="font-medium tabular-nums">{formatRange(loan.startDate, loan.endDate)}</p>
          <p className={cx("text-sm", due ? DUE_TONE[due.tone] : "text-muted")}>
            {due ? due.text : lengthOf(loan)}
          </p>
        </div>

        {/* The column stays, with or without buttons, so the dates line up down the page. */}
        <div className="flex flex-wrap gap-2 md:justify-end">{actions}</div>

        {loan.activity.length > 0 && (
          <div className="md:col-span-3">
            <ActivityList
              activity={loan.activity}
              counterpartFirstName={loan.counterpart.firstName}
              now={now}
            />
          </div>
        )}
      </article>
    </li>
  );
};
