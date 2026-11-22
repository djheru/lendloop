"use client";

import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import type { ReactNode } from "react";
import { api } from "@convex/_generated/api";
import type { ToolView } from "@convex/model/tools";
import { ListingsTable, LoansTable, MembersTable } from "@/components/admin/admin-tables";
import { HealthPanel } from "@/components/admin/health-panel";
import { PageHeading } from "@/components/layout/app-header";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { useRun } from "@/components/ui/use-run";
import { todayLocal } from "@/lib/dates";
import { useNow } from "@/lib/use-now";
import { useCurrentUser } from "../_shell/member";

const PAGE_SIZE = 25;

interface AdminSectionProps {
  title: string;
  children: ReactNode;
}

const AdminSection = ({ title, children }: AdminSectionProps) => (
  <section className="mb-14">
    <h2 className="border-b-[1.5px] border-ink pb-2 font-display text-4xl leading-none font-extrabold uppercase">
      {title}
    </h2>
    {children}
  </section>
);

interface LoadMoreProps {
  status: string;
  onLoadMore: () => void;
  label: string;
}

const LoadMore = ({ status, onLoadMore, label }: LoadMoreProps) =>
  status === "CanLoadMore" ? (
    <div className="mt-5">
      <Button variant="secondary" size="sm" onClick={onLoadMore}>
        {label}
      </Button>
    </div>
  ) : null;

const AdminTools = () => {
  const now = useNow();
  const { run, isPending } = useRun();
  const [removing, setRemoving] = useState<ToolView | null>(null);

  const health = useQuery(api.admin.automationHealth);
  const members = useQuery(api.admin.listMembers);
  const loans = usePaginatedQuery(api.admin.listLoans, {}, { initialNumItems: PAGE_SIZE });
  const tools = usePaginatedQuery(api.tools.browse, {}, { initialNumItems: PAGE_SIZE });

  const markReturned = useMutation(api.loans.markReturned);
  const setTrustedLender = useMutation(api.admin.setTrustedLender);
  const removeTool = useMutation(api.admin.removeTool);
  const retryNotification = useMutation(api.admin.retryNotification);

  if (now === null) return <p className="text-muted">Loading</p>;
  const today = todayLocal(new Date(now));

  const confirmRemove = async (tool: ToolView): Promise<void> => {
    await run(() => removeTool({ toolId: tool._id }), { success: `${tool.name} is removed.`, key: tool._id });
    setRemoving(null);
  };

  return (
    <>
      <AdminSection title="Automation">
        {health === undefined ? (
          <p className="py-5 text-muted">Loading</p>
        ) : (
          <HealthPanel
            health={health}
            now={now}
            isBusy={isPending}
            onRetry={(notice) =>
              void run(() => retryNotification({ notificationId: notice._id }), {
                key: notice._id,
                success:
                  notice.kind === "overdue_reminder"
                    ? "Released. The next reminder run tries it again."
                    : "Queued. LendLoop sends it to n8n again.",
              })
            }
          />
        )}
      </AdminSection>

      <AdminSection title="Loans">
        {loans.results.length === 0 && loans.status !== "LoadingFirstPage" ? (
          <p className="py-5 text-muted">No one has asked to borrow a tool yet.</p>
        ) : (
          <LoansTable
            loans={loans.results}
            today={today}
            isBusy={isPending}
            onMarkReturned={(loan) =>
              void run(() => markReturned({ loanId: loan._id }), {
                key: loan._id,
                success: `${loan.toolName} is marked as returned.`,
              })
            }
          />
        )}
        <LoadMore
          status={loans.status}
          onLoadMore={() => loans.loadMore(PAGE_SIZE)}
          label="Show more loans"
        />
      </AdminSection>

      <AdminSection title="Listings">
        {tools.results.length === 0 && tools.status !== "LoadingFirstPage" ? (
          <p className="py-5 text-muted">The board is empty.</p>
        ) : (
          <ListingsTable tools={tools.results} isBusy={isPending} onRemove={setRemoving} />
        )}
        <LoadMore
          status={tools.status}
          onLoadMore={() => tools.loadMore(PAGE_SIZE)}
          label="Show more listings"
        />
      </AdminSection>

      <AdminSection title="Members">
        {members === undefined ? (
          <p className="py-5 text-muted">Loading</p>
        ) : (
          <MembersTable
            members={members}
            isBusy={isPending}
            onSetTrusted={(member, trusted) =>
              void run(() => setTrustedLender({ userId: member._id, trusted }), {
                key: member._id,
                success: trusted
                  ? `${member.name} is a trusted lender.`
                  : `${member.name} is no longer marked as trusted.`,
              })
            }
          />
        )}
      </AdminSection>

      <ConfirmDialog
        open={removing !== null}
        title="Remove this listing?"
        confirmLabel="Remove listing"
        pending={removing !== null && isPending(removing._id)}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && void confirmRemove(removing)}
      >
        {removing?.name} comes off the board for everyone. Open requests are declined, and a loan in progress
        is closed.
      </ConfirmDialog>
    </>
  );
};

export const AdminScreen = () => {
  const user = useCurrentUser();

  // The Convex functions enforce the role. This check only avoids calls that would fail.
  if (user.role !== "admin") {
    return (
      <EmptyState
        title="This page is for admins"
        action={
          <Link href="/browse" className={buttonClass("primary")}>
            Go to the board
          </Link>
        }
      >
        Your account does not have the admin role.
      </EmptyState>
    );
  }

  return (
    <>
      <PageHeading title="Admin">Every loan, every listing, and the health of the automation.</PageHeading>
      <AdminTools />
    </>
  );
};
