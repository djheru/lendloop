import { describe, expect, it } from "vitest";
import {
  countDays,
  describeDue,
  formatDay,
  formatRange,
  formatRelative,
  formatWeekday,
  todayLocal,
} from "./dates";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("todayLocal", () => {
  it("returns the calendar date of the device, with leading zeros", () => {
    expect(todayLocal(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
    expect(todayLocal(new Date(2026, 10, 22, 0, 5))).toBe("2026-11-22");
  });

  it("uses the current time by default", () => {
    expect(todayLocal()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("formatDay and formatWeekday", () => {
  it("show the same day in every time zone", () => {
    expect(formatDay("2026-06-12")).toBe("Jun 12");
    expect(formatWeekday("2026-06-12")).toBe("Fri, Jun 12");
  });
});

describe("formatRange", () => {
  it.each([
    ["2026-06-12", "2026-06-12", "Jun 12"],
    ["2026-06-12", "2026-06-14", "Jun 12 – 14"],
    ["2026-06-28", "2026-07-02", "Jun 28 – Jul 2"],
    ["2026-12-30", "2027-01-02", "Dec 30, 2026 – Jan 2, 2027"],
  ])("formats %s to %s as %s", (start, end, text) => {
    expect(formatRange(start, end)).toBe(text);
  });
});

describe("a value that is not a calendar date", () => {
  it("is shown as it is and never throws", () => {
    expect(formatDay("soon")).toBe("soon");
    expect(formatWeekday("2026-02-31")).toBe("2026-02-31");
    expect(formatRange("2026-06-12", "later")).toBe("Jun 12 – later");
    expect(formatRange("whenever", "2026-06-14")).toBe("whenever – Jun 14");
  });
});

describe("countDays", () => {
  it("uses the singular for one day", () => {
    expect([countDays(1), countDays(3), countDays(0)]).toEqual(["1 day", "3 days", "0 days"]);
  });
});

describe("formatRelative", () => {
  const now = Date.UTC(2026, 5, 10, 12, 0, 0);

  it.each([
    [0, "just now"],
    [59_000, "just now"],
    [5 * MINUTE, "5 minutes ago"],
    [HOUR, "1 hour ago"],
    [23 * HOUR, "23 hours ago"],
    [DAY, "yesterday"],
    [2 * DAY, "2 days ago"],
    [29 * DAY, "29 days ago"],
  ])("describes %d ms ago as %s", (elapsed, text) => {
    expect(formatRelative(now - elapsed, now)).toBe(text);
  });

  it("shows the date for anything older than a month", () => {
    expect(formatRelative(Date.UTC(2026, 3, 2, 12), now)).toBe("Apr 2, 2026");
  });
});

describe("describeDue", () => {
  const today = "2026-06-10";

  it.each([
    ["2026-06-14", { text: "Due in 4 days", tone: "calm" }],
    ["2026-06-11", { text: "Due tomorrow", tone: "soon" }],
    ["2026-06-10", { text: "Due today", tone: "soon" }],
    ["2026-06-09", { text: "1 day overdue", tone: "late" }],
    ["2026-06-07", { text: "3 days overdue", tone: "late" }],
  ])("describes a loan due %s", (endDate, label) => {
    expect(describeDue(endDate, today)).toEqual(label);
  });

  it("falls back to the raw date if a date is not valid", () => {
    expect(describeDue("soon", today)).toEqual({ text: "Due soon", tone: "calm" });
    expect(describeDue("2026-06-14", "now")).toEqual({ text: "Due 2026-06-14", tone: "calm" });
  });
});
