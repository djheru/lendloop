import type { FunctionReturnType } from "convex/server";
import type { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { formatRelative } from "@/lib/dates";
import { describeActivity } from "@/lib/loans";
import { toIsoDate } from "@shared/dates";
import { STALLED_AFTER_MS } from "@shared/notifications";

export type AutomationHealth = FunctionReturnType<typeof api.admin.automationHealth>;
export type HealthNotice = AutomationHealth["failed"][number];

interface Attention {
  failed: HealthNotice[];
  undeliverable: HealthNotice[];
  stalled: HealthNotice[];
  errors: AutomationHealth["errors"];
}

/**
 * A reminder belongs to one day. After that day it needs nobody: the next
 * day has its own reminder. The reminder day is a UTC date, like on the server.
 */
const isCurrent = (notice: HealthNotice, now: number): boolean =>
  notice.reminderDate === null || notice.reminderDate === toIsoDate(now);

/** The part of the health data that needs a person, at the time `now`. */
export const attentionFrom = (health: AutomationHealth, now: number): Attention => ({
  failed: health.failed.filter((notice) => isCurrent(notice, now)),
  undeliverable: health.undeliverable,
  stalled: [...health.dispatched, ...health.claimed].filter(
    (notice) => isCurrent(notice, now) && now - notice.updatedAt > STALLED_AFTER_MS,
  ),
  errors: health.errors,
});

export const isHealthy = (health: AutomationHealth, now: number): boolean => {
  const attention = attentionFrom(health, now);
  return (
    attention.failed.length +
      attention.undeliverable.length +
      attention.stalled.length +
      attention.errors.length ===
    0
  );
};

/**
 * A failed reminder needs no button: the next reminder run tries it again by
 * itself. Everything else waits for an admin.
 */
const canRetry = (notice: HealthNotice): boolean =>
  !(notice.kind === "overdue_reminder" && notice.status === "failed");

const describeNotice = (notice: HealthNotice): string =>
  describeActivity({ ...notice, toViewer: false }, "the recipient").text;

/** The one cause behind every notice of a group, if they all share it. */
const sharedCause = (notices: readonly HealthNotice[]): string | null => {
  const [first] = notices;
  const isShared =
    notices.length > 1 &&
    first.lastError !== null &&
    notices.every((notice) => notice.lastError === first.lastError);
  return isShared ? first.lastError : null;
};

interface NoticeGroupProps {
  title: string;
  /** What this group means and what to do about it. */
  help: string;
  notices: readonly HealthNotice[];
  now: number;
  isBusy: (id: string) => boolean;
  onRetry: (notice: HealthNotice) => void;
}

const NoticeGroup = ({ title, help, notices, now, isBusy, onRetry }: NoticeGroupProps) => {
  if (notices.length === 0) return null;
  const cause = sharedCause(notices);

  return (
    <div>
      <h3 className="font-semibold">
        {title} <span className="text-muted">{notices.length}</span>
      </h3>
      <p className="text-sm text-muted">{help}</p>
      {cause && (
        <p className="mt-1 text-sm font-medium text-alert">
          Cause of all {notices.length}: {cause}
        </p>
      )}
      <ul className="mt-2 flex flex-col">
        {notices.map((notice) => (
          <li
            key={notice._id}
            className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line py-2.5 text-[0.95rem]"
          >
            <span>
              <span className="font-medium">{notice.toolName}:</span> {describeNotice(notice)},{" "}
              {formatRelative(notice.updatedAt, now)}
              {notice.lastError && cause === null && (
                <span className="block text-sm text-alert">{notice.lastError}</span>
              )}
            </span>
            {canRetry(notice) && (
              <Button
                variant="secondary"
                size="sm"
                pending={isBusy(notice._id)}
                onClick={() => onRetry(notice)}
                aria-label={`Try again: ${describeNotice(notice)} for ${notice.toolName}`}
              >
                Try again
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

interface HealthPanelProps {
  health: AutomationHealth;
  now: number;
  /** True while a retry of the notice with this ID runs. */
  isBusy?: (id: string) => boolean;
  onRetry: (notice: HealthNotice) => void;
}

/** What the automation needs from an admin. Recipients are never shown. */
const neverBusy = (): boolean => false;

export const HealthPanel = ({ health, now, isBusy = neverBusy, onRetry }: HealthPanelProps) => {
  if (isHealthy(health, now)) {
    return <p className="py-5 text-muted">Every message went out and no workflow failed.</p>;
  }

  const attention = attentionFrom(health, now);
  const group = { now, isBusy, onRetry };

  return (
    <div className="flex flex-col gap-8 py-5">
      <NoticeGroup
        title="Not delivered"
        help="n8n tried to send these and failed. A reminder is tried again on the next reminder run."
        notices={attention.failed}
        {...group}
      />
      <NoticeGroup
        title="Never reached n8n"
        help="Convex could not deliver these events. Check that n8n is running and the webhook URL is right, then try again."
        notices={attention.undeliverable}
        {...group}
      />
      <NoticeGroup
        title="Started and not finished"
        help="n8n accepted these more than 10 minutes ago and reported no result. A second try can reach the person twice."
        notices={attention.stalled}
        {...group}
      />
      {attention.errors.length > 0 && (
        <div>
          <h3 className="font-semibold">
            Failed workflow runs <span className="text-muted">{attention.errors.length}</span>
          </h3>
          <p className="text-sm text-muted">
            Reported by the n8n error workflow. Open the execution in n8n for the details.
          </p>
          <ul className="mt-2 flex flex-col">
            {attention.errors.map((error) => (
              <li key={error._id} className="border-b border-line py-2.5 text-[0.95rem]">
                <span className="font-medium">{error.workflowName}</span>
                {error.nodeName && <span>, node {error.nodeName}</span>},{" "}
                {formatRelative(error.reportedAt, now)}
                <span className="block text-sm text-alert">{error.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
