import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Id } from "@convex/_generated/dataModel";
import { NOW, TODAY, toolView } from "@/test/fixtures";
import { ListingsTable, LoansTable, MembersTable } from "./admin-tables";
import type { AdminLoan, AdminMember } from "./admin-tables";
import { STALLED_AFTER_MS } from "@shared/notifications";
import { attentionFrom, HealthPanel, isHealthy } from "./health-panel";
import type { AutomationHealth, HealthNotice } from "./health-panel";

const HEALTHY: AutomationHealth = { failed: [], undeliverable: [], dispatched: [], claimed: [], errors: [] };

const notice = (id: string, overrides: Partial<HealthNotice> = {}): HealthNotice => ({
  _id: id as Id<"notifications">,
  kind: "loan_event",
  reminderDate: null,
  template: "loan.approved",
  status: "failed",
  toolName: "Cordless drill",
  lastError: "SMTP timeout",
  updatedAt: NOW - 120_000,
  ...overrides,
});

const adminLoan = (overrides: Partial<AdminLoan> = {}): AdminLoan => ({
  _id: "loan-1" as Id<"loans">,
  toolName: "Cordless drill",
  startDate: "2026-06-12",
  endDate: "2026-06-14",
  status: "requested",
  closedReason: null,
  requestedAt: NOW,
  lenderName: "Mara Okafor",
  borrowerName: "Sam Carter",
  ...overrides,
});

const member = (overrides: Partial<AdminMember> = {}): AdminMember => ({
  _id: "user-1" as Id<"users">,
  name: "Mara Okafor",
  role: "user",
  trustedLender: false,
  listingCount: 4,
  ...overrides,
});

describe("HealthPanel", () => {
  const renderPanel = (health: AutomationHealth, props: { isBusy?: (id: string) => boolean } = {}) => {
    const onRetry = vi.fn();
    render(<HealthPanel health={health} now={NOW} onRetry={onRetry} {...props} />);
    return { onRetry };
  };

  it("says so when everything went out", () => {
    renderPanel(HEALTHY);
    expect(isHealthy(HEALTHY, NOW)).toBe(true);
    expect(screen.getByText("Every message went out and no workflow failed.")).toBeInTheDocument();
  });

  it("lists what was not delivered, with the reason and no recipient", () => {
    const health = { ...HEALTHY, failed: [notice("n1")] };
    renderPanel(health);

    expect(isHealthy(health, NOW)).toBe(false);
    expect(screen.getByRole("heading", { name: "Not delivered 1" })).toBeInTheDocument();
    const item = screen.getByRole("listitem");
    expect(item).toHaveTextContent(
      "Cordless drill: Approval notice not delivered to the recipient, 2 minutes ago",
    );
    expect(item).toHaveTextContent("SMTP timeout");
  });

  it("lets the admin try a message again", async () => {
    const failed = notice("n1");
    const { onRetry } = renderPanel({ ...HEALTHY, failed: [failed] });

    await userEvent.click(
      screen.getByRole("button", {
        name: "Try again: Approval notice not delivered to the recipient for Cordless drill",
      }),
    );

    expect(onRetry).toHaveBeenCalledWith(failed);
  });

  it("blocks a second retry of the same message while one runs, and leaves the others free", () => {
    const failed = [notice("n1"), notice("n2", { toolName: "Tent", lastError: "Mailbox full" })];
    renderPanel({ ...HEALTHY, failed }, { isBusy: (id) => id === "n1" });

    expect(screen.getByRole("button", { name: /for Cordless drill$/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /for Tent$/ })).toBeEnabled();
  });

  it("offers no button for a failed reminder, which the next run tries again by itself", () => {
    const reminder = notice("n1", {
      kind: "overdue_reminder",
      template: "loan.overdue",
      reminderDate: TODAY,
    });
    renderPanel({ ...HEALTHY, failed: [reminder] });
    expect(screen.getByRole("listitem")).toHaveTextContent("Overdue reminder not delivered");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("drops a reminder of an earlier day, because today has its own", () => {
    const old = {
      kind: "overdue_reminder" as const,
      template: "loan.overdue" as const,
      reminderDate: "2026-06-09",
    };
    const health = {
      ...HEALTHY,
      failed: [notice("n1", old)],
      claimed: [notice("n2", { ...old, status: "claimed", updatedAt: NOW - 86_400_000 })],
    };

    expect(isHealthy(health, NOW)).toBe(true);
  });

  it("lets the admin release a reminder of today that stalled", () => {
    const stalled = notice("n1", {
      kind: "overdue_reminder",
      template: "loan.overdue",
      reminderDate: TODAY,
      status: "claimed",
      lastError: null,
      updatedAt: NOW - STALLED_AFTER_MS - 1,
    });
    renderPanel({ ...HEALTHY, claimed: [stalled] });

    expect(screen.getByRole("button", { name: /^Try again: Overdue reminder/ })).toBeEnabled();
  });

  it("states one shared cause once instead of on every line", () => {
    const cause = "N8N_WEBHOOK_URL is not set.";
    const undeliverable = ["a", "b", "c"].map((id) =>
      notice(id, { status: "undeliverable", template: "loan.requested", lastError: cause }),
    );
    renderPanel({ ...HEALTHY, undeliverable });

    expect(screen.getByText(`Cause of all 3: ${cause}`)).toBeInTheDocument();
    expect(screen.getAllByText(cause, { exact: false })).toHaveLength(1);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("keeps each reason when the reasons differ", () => {
    const failed = [notice("a", { lastError: "SMTP timeout" }), notice("b", { lastError: "Mailbox full" })];
    renderPanel({ ...HEALTHY, failed });

    expect(screen.queryByText(/Cause of all/)).not.toBeInTheDocument();
    expect(screen.getByText("SMTP timeout")).toBeInTheDocument();
    expect(screen.getByText("Mailbox full")).toBeInTheDocument();
  });

  it("ignores a message that is on its way and flags one that stalled", () => {
    const fresh = { updatedAt: NOW - 5_000, lastError: null };
    const old = { updatedAt: NOW - STALLED_AFTER_MS - 1, lastError: null };
    const inFlight = {
      ...HEALTHY,
      dispatched: [notice("a", { status: "dispatched", ...fresh })],
      claimed: [notice("b", { status: "claimed", ...fresh })],
    };
    expect(isHealthy(inFlight, NOW)).toBe(true);

    const stalled = {
      ...HEALTHY,
      dispatched: [notice("a", { status: "dispatched", ...old })],
      claimed: [notice("b", { status: "claimed", ...old }), notice("c", { status: "claimed", ...fresh })],
    };
    renderPanel(stalled);

    expect(screen.getByRole("heading", { name: "Started and not finished 2" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByText(/Cause of all/)).not.toBeInTheDocument();
    // A stalled reminder can be released for the next run.
    expect(attentionFrom(stalled, NOW).stalled.map((entry) => entry._id)).toEqual(["a", "b"]);
  });

  it("lists failed workflow runs with the node when n8n named one", () => {
    const errors: AutomationHealth["errors"] = [
      {
        _id: "e1" as Id<"automationErrors">,
        workflowName: "LendLoop: overdue reminders",
        nodeName: "Send reminder email",
        message: "ECONNREFUSED",
        reportedAt: NOW - 3_600_000,
      },
      {
        _id: "e2" as Id<"automationErrors">,
        workflowName: "LendLoop: loan notifications",
        nodeName: null,
        message: "Unknown",
        reportedAt: NOW,
      },
    ];
    renderPanel({ ...HEALTHY, errors });

    expect(screen.getByRole("heading", { name: "Failed workflow runs 2" })).toBeInTheDocument();
    const [first, second] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent("LendLoop: overdue reminders, node Send reminder email, 1 hour ago");
    expect(first).toHaveTextContent("ECONNREFUSED");
    expect(second).toHaveTextContent("LendLoop: loan notifications, just now");
  });
});

describe("LoansTable", () => {
  it("shows every loan with both names and its status", () => {
    render(<LoansTable loans={[adminLoan()]} today={TODAY} onMarkReturned={vi.fn()} />);
    const row = within(screen.getByRole("table", { name: "All loans" })).getByRole("row", {
      name: /Cordless drill/,
    });

    expect(row).toHaveTextContent("Mara Okafor");
    expect(row).toHaveTextContent("Sam Carter");
    expect(row).toHaveTextContent("Jun 12 – 14");
    expect(row).toHaveTextContent("Waiting for an answer");
    expect(within(row).queryByRole("button")).not.toBeInTheDocument();
  });

  it("makes only the button of a busy row wait", () => {
    const loans = [
      adminLoan({ status: "approved" }),
      adminLoan({ _id: "loan-2" as Id<"loans">, toolName: "Tent", status: "approved" }),
    ];
    render(
      <LoansTable loans={loans} today={TODAY} isBusy={(id) => id === "loan-2"} onMarkReturned={vi.fn()} />,
    );

    expect(screen.getByRole("button", { name: "Mark Cordless drill as returned" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Mark Tent as returned" })).toBeDisabled();
  });

  it("offers to mark an approved loan as returned", async () => {
    const onMarkReturned = vi.fn();
    const loan = adminLoan({ status: "approved", endDate: "2026-06-08", startDate: "2026-06-06" });
    render(<LoansTable loans={[loan]} today={TODAY} onMarkReturned={onMarkReturned} />);

    expect(screen.getByText("Overdue")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mark Cordless drill as returned" }));

    expect(onMarkReturned).toHaveBeenCalledWith(loan);
  });
});

describe("ListingsTable", () => {
  it("shows every listing and lets the admin remove one", async () => {
    const onRemove = vi.fn();
    const tool = toolView();
    render(
      <ListingsTable
        tools={[tool, toolView({ _id: "tool-2" as Id<"tools">, name: "Tent", isMine: true })]}
        onRemove={onRemove}
      />,
    );

    const rows = within(screen.getByRole("table", { name: "All listings" })).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("Cordless drillPower tools, good conditionMaraFree to borrow");
    expect(rows[2]).toHaveTextContent("You");

    await userEvent.click(screen.getByRole("button", { name: "Remove Cordless drill" }));
    expect(onRemove).toHaveBeenCalledWith(tool);
  });
});

describe("a busy row in the listings and members tables", () => {
  it("cannot be acted on a second time", () => {
    render(
      <>
        <ListingsTable tools={[toolView()]} isBusy={() => true} onRemove={vi.fn()} />
        <MembersTable members={[member()]} isBusy={() => true} onSetTrusted={vi.fn()} />
      </>,
    );
    expect(screen.getByRole("button", { name: "Remove Cordless drill" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mark Mara Okafor as a trusted lender" })).toBeDisabled();
  });
});

describe("MembersTable", () => {
  it("shows the role, the listing count, and the mark of each member", () => {
    render(
      <MembersTable
        members={[
          member(),
          member({
            _id: "user-2" as Id<"users">,
            name: "Avery Stone",
            role: "admin",
            trustedLender: true,
            listingCount: 0,
          }),
        ]}
        onSetTrusted={vi.fn()}
      />,
    );
    const rows = within(screen.getByRole("table", { name: "All members" })).getAllByRole("row");

    expect(rows[1]).toHaveTextContent("Mara OkaforMember4No");
    expect(rows[2]).toHaveTextContent("Avery StoneAdmin0Trusted lender");
  });

  it("gives and takes away the trusted mark", async () => {
    const onSetTrusted = vi.fn();
    const plain = member();
    const trusted = member({ _id: "user-2" as Id<"users">, name: "Priya Raman", trustedLender: true });
    render(<MembersTable members={[plain, trusted]} onSetTrusted={onSetTrusted} />);

    await userEvent.click(screen.getByRole("button", { name: "Mark Mara Okafor as a trusted lender" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove the trusted mark from Priya Raman" }));

    expect(onSetTrusted.mock.calls).toEqual([
      [plain, true],
      [trusted, false],
    ]);
  });
});
