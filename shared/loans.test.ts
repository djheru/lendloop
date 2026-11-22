import { describe, expect, it } from "vitest";
import type { IsoDate } from "./dates";
import {
  checkLoanWindow,
  isOverdue,
  LOAN_WINDOW_FIELDS,
  LOAN_WINDOW_ISSUES,
  LOAN_WINDOW_MESSAGES,
  MAX_ADVANCE_DAYS,
  MAX_LOAN_DAYS,
} from "./loans";

const today = "2026-06-10" as IsoDate;

describe("checkLoanWindow", () => {
  it("accepts a normal request and counts both end days", () => {
    expect(checkLoanWindow({ startDate: "2026-06-12", endDate: "2026-06-14", today })).toEqual({
      ok: true,
      startDate: "2026-06-12",
      endDate: "2026-06-14",
      days: 3,
    });
  });

  it("accepts a loan of one day", () => {
    expect(checkLoanWindow({ startDate: "2026-06-10", endDate: "2026-06-10", today })).toMatchObject({
      ok: true,
      days: 1,
    });
  });

  it("accepts a start one day before the UTC date, for borrowers west of UTC", () => {
    expect(checkLoanWindow({ startDate: "2026-06-09", endDate: "2026-06-10", today })).toMatchObject({
      ok: true,
    });
  });

  it("accepts the longest loan and the farthest start", () => {
    expect(checkLoanWindow({ startDate: "2026-06-10", endDate: "2026-07-09", today })).toMatchObject({
      ok: true,
      days: MAX_LOAN_DAYS,
    });
    expect(checkLoanWindow({ startDate: "2026-09-08", endDate: "2026-09-08", today })).toMatchObject({
      ok: true,
    });
  });

  it.each([
    ["invalid_start_date", "not-a-date", "2026-06-14"],
    ["invalid_end_date", "2026-06-12", "2026-06-31"],
    ["end_before_start", "2026-06-14", "2026-06-12"],
    ["starts_in_past", "2026-06-08", "2026-06-12"],
    ["too_far_ahead", "2026-09-09", "2026-09-10"],
    ["too_long", "2026-06-10", "2026-07-10"],
  ] as const)("reports %s", (issue, startDate, endDate) => {
    expect(checkLoanWindow({ startDate, endDate, today })).toEqual({ ok: false, issue });
  });

  it("has a message and a form field for every issue", () => {
    for (const issue of LOAN_WINDOW_ISSUES) {
      expect(LOAN_WINDOW_MESSAGES[issue].length).toBeGreaterThan(0);
      expect(["startDate", "endDate"]).toContain(LOAN_WINDOW_FIELDS[issue]);
    }
    expect(LOAN_WINDOW_MESSAGES.too_far_ahead).toContain(String(MAX_ADVANCE_DAYS));
  });
});

describe("isOverdue", () => {
  it("is true only for an approved loan past its end date", () => {
    expect(isOverdue({ status: "approved", endDate: "2026-06-09" }, today)).toBe(true);
    expect(isOverdue({ status: "approved", endDate: "2026-06-10" }, today)).toBe(false);
    expect(isOverdue({ status: "returned", endDate: "2026-06-01" }, today)).toBe(false);
    expect(isOverdue({ status: "requested", endDate: "2026-06-01" }, today)).toBe(false);
  });
});
