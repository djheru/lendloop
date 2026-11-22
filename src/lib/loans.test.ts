import { describe, expect, it } from "vitest";
import { NOTIFICATION_STATUSES, NOTIFICATION_TEMPLATES } from "@shared/notifications";
import { describeActivity, describeStatus, groupLoans } from "./loans";
import type { LoanLike } from "./loans";

const loan = (overrides: Partial<LoanLike> & { id?: string } = {}): LoanLike & { id: string } => ({
  id: "loan",
  status: "requested",
  startDate: "2026-06-12",
  endDate: "2026-06-14",
  closedReason: null,
  requestedAt: 0,
  ...overrides,
});

describe("groupLoans", () => {
  it("sorts loans into open, active, and closed", () => {
    const groups = groupLoans([
      loan({ id: "newer-request", requestedAt: 20 }),
      loan({ id: "returned", status: "returned", requestedAt: 5 }),
      loan({ id: "due-later", status: "approved", endDate: "2026-06-20" }),
      loan({ id: "older-request", requestedAt: 10 }),
      loan({ id: "due-first", status: "approved", endDate: "2026-06-11" }),
      loan({ id: "declined", status: "declined", requestedAt: 30 }),
      loan({ id: "cancelled", status: "cancelled", requestedAt: 15 }),
    ]);

    expect(groups.open.map((item) => item.id)).toEqual(["older-request", "newer-request"]);
    expect(groups.active.map((item) => item.id)).toEqual(["due-first", "due-later"]);
    expect(groups.closed.map((item) => item.id)).toEqual(["declined", "cancelled", "returned"]);
  });

  it("returns empty sections for no loans", () => {
    expect(groupLoans([])).toEqual({ open: [], active: [], closed: [] });
  });
});

describe("describeStatus", () => {
  const today = "2026-06-13";

  it.each([
    [loan(), { label: "Waiting for an answer", tone: "waiting" }],
    [loan({ status: "approved" }), { label: "On loan", tone: "active" }],
    [
      loan({ status: "approved", startDate: "2026-06-20", endDate: "2026-06-22" }),
      { label: "Approved", tone: "active" },
    ],
    [loan({ status: "approved", endDate: "2026-06-12" }), { label: "Overdue", tone: "late" }],
    [loan({ status: "returned" }), { label: "Returned", tone: "done" }],
    [loan({ status: "declined" }), { label: "Declined", tone: "stopped" }],
    [
      loan({ status: "declined", closedReason: "listing_removed" }),
      { label: "Listing removed", tone: "stopped" },
    ],
    [loan({ status: "cancelled" }), { label: "Cancelled", tone: "stopped" }],
    [
      loan({ status: "cancelled", closedReason: "listing_removed" }),
      { label: "Listing removed", tone: "stopped" },
    ],
  ])("describes %j", (input, chip) => {
    expect(describeStatus(input, today)).toEqual(chip);
  });

  it("does not call a loan overdue on its last day", () => {
    expect(describeStatus(loan({ status: "approved", endDate: today }), today).label).toBe("On loan");
  });
});

describe("describeActivity", () => {
  it("names the message, the outcome, and the recipient", () => {
    expect(describeActivity({ template: "loan.overdue", status: "sent", toViewer: false }, "Sam")).toEqual({
      text: "Overdue reminder sent to Sam",
      tone: "ok",
    });
    expect(describeActivity({ template: "loan.approved", status: "sent", toViewer: true }, "Ada")).toEqual({
      text: "Approval notice sent to you",
      tone: "ok",
    });
  });

  it("marks a message that did not arrive as a problem", () => {
    expect(describeActivity({ template: "loan.overdue", status: "failed", toViewer: false }, "Sam")).toEqual({
      text: "Overdue reminder not delivered to Sam",
      tone: "problem",
    });
    expect(
      describeActivity({ template: "loan.requested", status: "undeliverable", toViewer: true }, "Sam").tone,
    ).toBe("problem");
  });

  it("marks a message that is still in progress as pending", () => {
    for (const status of ["queued", "dispatched", "claimed"] as const) {
      expect(describeActivity({ template: "loan.requested", status, toViewer: false }, "Ada")).toEqual({
        text: "Request notice on its way to Ada",
        tone: "pending",
      });
    }
  });

  it("has words for every template and every status", () => {
    for (const template of NOTIFICATION_TEMPLATES) {
      for (const status of NOTIFICATION_STATUSES) {
        expect(describeActivity({ template, status, toViewer: true }, "Ada").text).toMatch(
          /^[A-Z][a-z]+ \w+ .+ you$/,
        );
      }
    }
  });
});
