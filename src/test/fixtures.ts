import type { Id } from "@convex/_generated/dataModel";
import type { LoanView } from "@convex/model/loans";
import type { ToolView } from "@convex/model/tools";

/** Builders for the data that components receive, with sensible defaults. */

export const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);
export const TODAY = "2026-06-10";

export const toolView = (overrides: Partial<ToolView> = {}): ToolView => ({
  _id: "tool-1" as Id<"tools">,
  name: "Cordless drill",
  category: "power-tools",
  condition: "good",
  description: "18 V with two batteries.",
  availability: "available",
  onLoan: null,
  owner: { firstName: "Mara", trustedLender: false },
  isMine: false,
  ...overrides,
});

export const loanView = (overrides: Partial<LoanView> = {}): LoanView => ({
  _id: "loan-1" as Id<"loans">,
  toolName: "Cordless drill",
  startDate: "2026-06-12",
  endDate: "2026-06-14",
  status: "requested",
  closedReason: null,
  requestedAt: NOW - 3_600_000,
  decidedAt: null,
  returnedAt: null,
  counterpart: { firstName: "Mara", trustedLender: false },
  activity: [],
  ...overrides,
});
