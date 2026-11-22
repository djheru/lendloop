import { describe, expect, it } from "vitest";
import { applyReport, firstReport, NOTIFICATION_STATUSES, REPORTABLE_STATUSES } from "./notifications";
import type { NotificationStatus, ReportableStatus } from "./notifications";

/** The table in docs/automation-contract.md, row by row. */
const ACCEPTED: ReadonlyArray<[NotificationStatus, ReportableStatus, NotificationStatus]> = [
  ["queued", "claimed", "claimed"],
  ["dispatched", "claimed", "claimed"],
  ["failed", "claimed", "claimed"],
  ["claimed", "sent", "sent"],
  ["claimed", "failed", "failed"],
];

const isAcceptedCase = (current: NotificationStatus, report: ReportableStatus): boolean =>
  ACCEPTED.some(([from, by]) => from === current && by === report);

describe("applyReport", () => {
  it.each(ACCEPTED)("accepts %j + %s and moves to %s", (current, report, next) => {
    expect(applyReport(current, report)).toEqual({ status: next, accepted: true });
  });

  it("rejects every other report and leaves the state as it is", () => {
    for (const current of NOTIFICATION_STATUSES) {
      for (const report of REPORTABLE_STATUSES) {
        if (isAcceptedCase(current, report)) continue;
        expect(applyReport(current, report), `${current} + ${report}`).toEqual({
          status: current,
          accepted: false,
        });
      }
    }
  });

  it("accepts only one claim before a result, so a message is sent at most once", () => {
    const first = applyReport("dispatched", "claimed");
    expect(first).toEqual({ status: "claimed", accepted: true });
    expect(applyReport("claimed", "claimed")).toEqual({ status: "claimed", accepted: false });
  });

  it("never changes a sent or an undeliverable notification", () => {
    for (const report of REPORTABLE_STATUSES) {
      expect(applyReport("sent", report)).toEqual({ status: "sent", accepted: false });
      expect(applyReport("undeliverable", report)).toEqual({ status: "undeliverable", accepted: false });
    }
  });
});

describe("firstReport", () => {
  it("starts a notification with a claim", () => {
    expect(firstReport("claimed")).toEqual({ status: "claimed", accepted: true });
  });

  it("knows nothing about a result for a key that has no row", () => {
    expect(firstReport("sent")).toBeNull();
    expect(firstReport("failed")).toBeNull();
  });
});
