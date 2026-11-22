import { describe, expect, it } from "vitest";
import { addDays, daysBetween, parseIsoDate, rangesOverlap, toIsoDate } from "./dates";
import type { IsoDate } from "./dates";

const date = (value: string): IsoDate => value as IsoDate;

describe("parseIsoDate", () => {
  it("accepts a real calendar date", () => {
    expect(parseIsoDate("2026-12-01")).toBe("2026-12-01");
    expect(parseIsoDate("2028-02-29")).toBe("2028-02-29");
  });

  it.each(["", "2026-1-1", "01/12/2026", "2026-12-01T00:00:00Z", "tomorrow", " 2026-12-01"])(
    "rejects the wrong format %j",
    (value) => {
      expect(parseIsoDate(value)).toBeNull();
    },
  );

  it.each(["2026-02-30", "2026-02-31", "2027-02-29", "2026-13-01", "2026-00-10", "2026-04-31"])(
    "rejects %s, which is not on the calendar",
    (value) => {
      expect(parseIsoDate(value)).toBeNull();
    },
  );
});

describe("toIsoDate", () => {
  it("returns the UTC date of an instant", () => {
    expect(toIsoDate(Date.UTC(2026, 10, 22, 23, 59, 59))).toBe("2026-11-22");
    expect(toIsoDate(Date.UTC(2026, 10, 23, 0, 0, 0))).toBe("2026-11-23");
  });
});

describe("addDays", () => {
  it("moves forward and backward across month and year ends", () => {
    expect(addDays(date("2026-12-31"), 1)).toBe("2027-01-01");
    expect(addDays(date("2026-03-01"), -1)).toBe("2026-02-28");
    expect(addDays(date("2026-06-10"), 0)).toBe("2026-06-10");
  });
});

describe("daysBetween", () => {
  it("counts whole days and keeps the sign", () => {
    expect(daysBetween(date("2026-06-10"), date("2026-06-13"))).toBe(3);
    expect(daysBetween(date("2026-06-13"), date("2026-06-10"))).toBe(-3);
    expect(daysBetween(date("2026-06-10"), date("2026-06-10"))).toBe(0);
  });
});

describe("rangesOverlap", () => {
  const june10to12 = { startDate: "2026-06-10", endDate: "2026-06-12" };

  it("is true when the ranges share a day", () => {
    expect(rangesOverlap(june10to12, { startDate: "2026-06-12", endDate: "2026-06-15" })).toBe(true);
    expect(rangesOverlap(june10to12, { startDate: "2026-06-01", endDate: "2026-06-10" })).toBe(true);
    expect(rangesOverlap(june10to12, { startDate: "2026-06-11", endDate: "2026-06-11" })).toBe(true);
    expect(rangesOverlap(june10to12, { startDate: "2026-06-01", endDate: "2026-06-30" })).toBe(true);
  });

  it("is false when one range ends before the other starts", () => {
    expect(rangesOverlap(june10to12, { startDate: "2026-06-13", endDate: "2026-06-15" })).toBe(false);
    expect(rangesOverlap(june10to12, { startDate: "2026-06-01", endDate: "2026-06-09" })).toBe(false);
  });
});
