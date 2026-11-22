import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Id } from "@convex/_generated/dataModel";
import { NOW, TODAY, toolView } from "@/test/fixtures";
import { ListingsTable, LoansTable, MembersTable } from "./admin-tables";
import type { AdminLoan, AdminMember } from "./admin-tables";
import { HealthPanel, isHealthy } from "./health-panel";
import type { AutomationHealth } from "./health-panel";

const HEALTHY: AutomationHealth = { failed: [], undeliverable: [], claimed: [], errors: [] };

const notice = (
  id: string,
  overrides: Partial<AutomationHealth["failed"][number]> = {},
): AutomationHealth["failed"][number] => ({
  _id: id as Id<"notifications">,
  template: "loan.overdue",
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
  joinedAt: NOW,
  ...overrides,
});

describe("HealthPanel", () => {
  it("says so when everything went out", () => {
    render(<HealthPanel health={HEALTHY} now={NOW} />);
    expect(isHealthy(HEALTHY)).toBe(true);
    expect(screen.getByText("Every message went out and no workflow failed.")).toBeInTheDocument();
  });

  it("lists what was not delivered, with the reason and no recipient", () => {
    const health = { ...HEALTHY, failed: [notice("n1")] };
    render(<HealthPanel health={health} now={NOW} />);

    expect(isHealthy(health)).toBe(false);
    expect(screen.getByRole("heading", { name: "Not delivered 1" })).toBeInTheDocument();
    const item = screen.getByRole("listitem");
    expect(item).toHaveTextContent(
      "Cordless drill: Overdue reminder not delivered to the recipient, 2 minutes ago",
    );
    expect(item).toHaveTextContent("SMTP timeout");
  });

  it("states one shared cause once instead of on every line", () => {
    const cause = "N8N_WEBHOOK_URL is not set.";
    const undeliverable = ["a", "b", "c"].map((id) =>
      notice(id, { status: "undeliverable", template: "loan.requested", lastError: cause }),
    );
    render(<HealthPanel health={{ ...HEALTHY, undeliverable }} now={NOW} />);

    expect(screen.getByText(`Cause of all 3: ${cause}`)).toBeInTheDocument();
    expect(screen.getAllByText(cause, { exact: false })).toHaveLength(1);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("keeps each reason when the reasons differ", () => {
    const failed = [notice("a", { lastError: "SMTP timeout" }), notice("b", { lastError: "Mailbox full" })];
    render(<HealthPanel health={{ ...HEALTHY, failed }} now={NOW} />);

    expect(screen.queryByText(/Cause of all/)).not.toBeInTheDocument();
    expect(screen.getByText("SMTP timeout")).toBeInTheDocument();
    expect(screen.getByText("Mailbox full")).toBeInTheDocument();
  });

  it("lists messages that n8n started and did not confirm, which have no error", () => {
    const claimed = [
      notice("a", { status: "claimed", lastError: null }),
      notice("b", { status: "claimed", lastError: null }),
    ];
    render(<HealthPanel health={{ ...HEALTHY, claimed }} now={NOW} />);

    expect(screen.getByRole("heading", { name: "Started and not confirmed 2" })).toBeInTheDocument();
    expect(screen.queryByText(/Cause of all/)).not.toBeInTheDocument();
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
    render(<HealthPanel health={{ ...HEALTHY, errors }} now={NOW} />);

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
