"use client";

import { useMutation, useQuery } from "convex/react";
import type { ReactNode } from "react";
import { api } from "@convex/_generated/api";
import type { LoanView } from "@convex/model/loans";
import { LoanRow } from "@/components/loans/loan-row";
import type { LoanSide } from "@/components/loans/loan-row";
import { LoanSection } from "@/components/loans/loan-section";
import { Button } from "@/components/ui/button";
import { useRun } from "@/components/ui/use-run";
import { todayLocal } from "@/lib/dates";
import { groupLoans } from "@/lib/loans";
import { useNow } from "@/lib/use-now";

interface SectionText {
  title: string;
  empty: string;
}

interface LoansScreenProps {
  side: LoanSide;
  /** The page heading. */
  heading: ReactNode;
  sections: { open: SectionText; active: SectionText; closed: SectionText };
}

/**
 * The two loan pages are the same screen from two sides. The borrower sees
 * "My requests" and can cancel. The lender sees "Incoming requests" and can
 * approve, decline, and mark a loan as returned.
 */
export const LoansScreen = ({ side, heading, sections }: LoansScreenProps) => {
  const now = useNow();
  const loans = useQuery(side === "borrower" ? api.loans.listMine : api.loans.listIncoming);
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const cancel = useMutation(api.loans.cancel);
  const markReturned = useMutation(api.loans.markReturned);
  const { run, isPending } = useRun();

  if (loans === undefined || now === null) {
    return (
      <>
        {heading}
        <p className="text-muted">Loading</p>
      </>
    );
  }

  const today = todayLocal(new Date(now));
  const groups = groupLoans(loans);

  const actionsFor = (loan: LoanView): ReactNode => {
    const { _id: loanId, toolName, counterpart } = loan;
    if (side === "borrower") {
      return loan.status === "requested" ? (
        <Button
          variant="secondary"
          size="sm"
          pending={isPending(loanId)}
          aria-label={`Cancel request for ${toolName}`}
          onClick={() => void run(() => cancel({ loanId }), { success: "Request cancelled.", key: loanId })}
        >
          Cancel request
        </Button>
      ) : null;
    }
    if (loan.status === "requested") {
      return (
        <>
          <Button
            size="sm"
            pending={isPending(loanId)}
            aria-label={`Approve ${counterpart.firstName}'s request for ${toolName}`}
            onClick={() =>
              void run(() => approve({ loanId }), {
                success: `Approved. ${counterpart.firstName} is told.`,
                key: loanId,
              })
            }
          >
            Approve
          </Button>
          <Button
            variant="secondary"
            size="sm"
            pending={isPending(loanId)}
            aria-label={`Decline ${counterpart.firstName}'s request for ${toolName}`}
            onClick={() =>
              void run(() => decline({ loanId }), {
                success: `Declined. ${counterpart.firstName} is told.`,
                key: loanId,
              })
            }
          >
            Decline
          </Button>
        </>
      );
    }
    return loan.status === "approved" ? (
      <Button
        size="sm"
        pending={isPending(loanId)}
        aria-label={`Mark ${toolName} as returned`}
        onClick={() =>
          void run(() => markReturned({ loanId }), {
            success: `${toolName} is back on the board.`,
            key: loanId,
          })
        }
      >
        Mark returned
      </Button>
    ) : null;
  };

  const rows = (items: LoanView[]): ReactNode =>
    items.map((loan) => (
      <LoanRow key={loan._id} loan={loan} side={side} today={today} now={now} actions={actionsFor(loan)} />
    ));

  return (
    <>
      {heading}
      <LoanSection title={sections.open.title} count={groups.open.length} empty={sections.open.empty}>
        {rows(groups.open)}
      </LoanSection>
      <LoanSection title={sections.active.title} count={groups.active.length} empty={sections.active.empty}>
        {rows(groups.active)}
      </LoanSection>
      <LoanSection title={sections.closed.title} count={groups.closed.length} empty={sections.closed.empty}>
        {rows(groups.closed)}
      </LoanSection>
    </>
  );
};
