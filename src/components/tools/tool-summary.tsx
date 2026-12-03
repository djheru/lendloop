import { TOOL_CATEGORY_LABELS, TOOL_CONDITION_LABELS } from "@shared/catalog";
import type { ToolView } from "@convex/model/tools";
import { TrustedMark } from "@/components/ui/trusted-mark";
import { formatDay } from "@/lib/dates";

interface ToolSummaryProps {
  tool: ToolView;
}

/** One line for the dialog title area: `Power tools, good condition`. */
export const describeTool = (tool: Pick<ToolView, "category" | "condition">): string =>
  `${TOOL_CATEGORY_LABELS[tool.category]}, ${TOOL_CONDITION_LABELS[tool.condition].toLowerCase()} condition`;

/** Where a tool is right now, in a short sentence. */
export const describeAvailability = (tool: Pick<ToolView, "onLoan">): string => {
  if (tool.onLoan === null) return "Free to borrow";
  return tool.onLoan.toViewer
    ? `With you until ${formatDay(tool.onLoan.endDate)}`
    : `Back ${formatDay(tool.onLoan.endDate)}`;
};

/** The details of a listing: what the owner wrote, who lends it, and where it is. */
export const ToolSummary = ({ tool }: ToolSummaryProps) => (
  <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-[1.0625rem]">
    {tool.description && (
      <>
        <dt className="text-muted">About</dt>
        <dd>{tool.description}</dd>
      </>
    )}
    <dt className="text-muted">Lender</dt>
    <dd className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {tool.isMine ? "You" : tool.owner.firstName}
      {tool.owner.trustedLender && <TrustedMark className="text-sm" />}
      {/* The seed adds demo neighbors. No person reads their requests, so the page says what happens. */}
      {tool.owner.demo && (
        <span className="basis-full text-sm text-muted">
          {tool.onLoan === null
            ? "A demo neighbor. Your request gets an answer in less than a minute, and the loan ends by itself some minutes later."
            : "A demo neighbor. It declines a request while the tool is out. Ask again in some minutes."}
        </span>
      )}
    </dd>
    <dt className="text-muted">Status</dt>
    <dd>{describeAvailability(tool)}</dd>
  </dl>
);
