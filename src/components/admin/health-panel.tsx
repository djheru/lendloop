import type { FunctionReturnType } from "convex/server";
import type { api } from "@convex/_generated/api";
import { formatRelative } from "@/lib/dates";
import { describeActivity } from "@/lib/loans";

export type AutomationHealth = FunctionReturnType<typeof api.admin.automationHealth>;
type HealthNotification = AutomationHealth["failed"][number];

interface HealthPanelProps {
  health: AutomationHealth;
  now: number;
}

interface NoticeGroupProps {
  title: string;
  /** What this group means and what to do about it. */
  help: string;
  notices: readonly HealthNotification[];
  now: number;
}

/** The one cause behind every notice of a group, if they all share it. */
const sharedCause = (notices: readonly HealthNotification[]): string | null => {
  const [first] = notices;
  const isShared =
    notices.length > 1 &&
    first.lastError !== null &&
    notices.every((notice) => notice.lastError === first.lastError);
  return isShared ? first.lastError : null;
};

const NoticeGroup = ({ title, help, notices, now }: NoticeGroupProps) => {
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
      <ul className="mt-2 flex flex-col gap-1.5">
        {notices.map((notice) => (
          <li key={notice._id} className="text-[0.95rem]">
            <span className="font-medium">{notice.toolName}:</span>{" "}
            {describeActivity({ ...notice, toViewer: false }, "the recipient").text},{" "}
            {formatRelative(notice.updatedAt, now)}
            {notice.lastError && cause === null && (
              <span className="block text-sm text-alert">{notice.lastError}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

export const isHealthy = (health: AutomationHealth): boolean =>
  health.failed.length + health.undeliverable.length + health.claimed.length + health.errors.length === 0;

/** What the automation needs from an admin. Recipients are never shown. */
export const HealthPanel = ({ health, now }: HealthPanelProps) => {
  if (isHealthy(health)) {
    return <p className="py-5 text-muted">Every message went out and no workflow failed.</p>;
  }

  return (
    <div className="flex flex-col gap-7 py-5">
      <NoticeGroup
        title="Not delivered"
        help="n8n tried to send these and failed. A reminder is tried again on the next run."
        notices={health.failed}
        now={now}
      />
      <NoticeGroup
        title="Never reached n8n"
        help="Convex could not deliver these events after all retries. Check that n8n is running and the webhook URL is right."
        notices={health.undeliverable}
        now={now}
      />
      <NoticeGroup
        title="Started and not confirmed"
        help="n8n began to send these and did not report a result. An entry that stays here means a run stopped halfway."
        notices={health.claimed}
        now={now}
      />
      {health.errors.length > 0 && (
        <div>
          <h3 className="font-semibold">
            Failed workflow runs <span className="text-muted">{health.errors.length}</span>
          </h3>
          <p className="text-sm text-muted">
            Reported by the n8n error workflow. Open the execution in n8n for the details.
          </p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {health.errors.map((error) => (
              <li key={error._id} className="text-[0.95rem]">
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
