import type { LoanActivity } from "@convex/model/notifications";
import { cx } from "@/lib/cx";
import { formatRelative } from "@/lib/dates";
import { describeActivity } from "@/lib/loans";
import type { ActivityTone } from "@/lib/loans";

interface ActivityListProps {
  activity: readonly LoanActivity[];
  counterpartFirstName: string;
  now: number;
  /** How many entries to show, newest first. */
  limit?: number;
}

const DEFAULT_LIMIT = 3;

const TONE_DOT = {
  ok: "bg-board",
  pending: "bg-signal-deep",
  problem: "bg-alert",
} as const satisfies Record<ActivityTone, string>;

/** What the automation did for a loan, newest first: `Overdue reminder sent to Sam, 2 days ago`. */
export const ActivityList = ({
  activity,
  counterpartFirstName,
  now,
  limit = DEFAULT_LIMIT,
}: ActivityListProps) => {
  if (activity.length === 0) return null;

  return (
    <ul aria-label="Automation activity" className="flex flex-col gap-1 text-sm text-muted">
      {activity.slice(0, limit).map((entry) => {
        const line = describeActivity(entry, counterpartFirstName);
        return (
          <li
            key={`${entry.template}-${entry.at}`}
            data-tone={line.tone}
            className="flex items-baseline gap-2"
          >
            <span
              aria-hidden="true"
              className={cx("h-1.5 w-1.5 shrink-0 -translate-y-0.5 rounded-full", TONE_DOT[line.tone])}
            />
            <span className={cx(line.tone === "problem" && "font-medium text-ink")}>
              {line.text},{" "}
              <time dateTime={new Date(entry.at).toISOString()}>{formatRelative(entry.at, now)}</time>
            </span>
          </li>
        );
      })}
    </ul>
  );
};
