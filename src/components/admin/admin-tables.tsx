import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";
import type { api } from "@convex/_generated/api";
import type { ToolView } from "@convex/model/tools";
import { describeAvailability, describeTool } from "@/components/tools/tool-summary";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { TrustedMark } from "@/components/ui/trusted-mark";
import { formatRange } from "@/lib/dates";
import { describeStatus } from "@/lib/loans";

export type AdminLoan = FunctionReturnType<typeof api.admin.listLoans>["page"][number];
export type AdminMember = FunctionReturnType<typeof api.admin.listMembers>[number];

const TH = "border-b-[1.5px] border-ink py-2 pr-6 text-left text-sm font-semibold whitespace-nowrap";
const TD = "border-b border-line py-3 pr-6 align-top";

interface TableProps {
  caption: string;
  columns: readonly string[];
  children: ReactNode;
}

/** A plain data table that scrolls sideways on a narrow screen. */
const Table = ({ caption, columns, children }: TableProps) => (
  <div className="overflow-x-auto">
    <table className="w-full min-w-[40rem] border-collapse text-[0.95rem]">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col" className={TH}>
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  </div>
);

/** True while an action on the row with this ID runs. Its button then waits. */
type IsBusy = (id: string) => boolean;

const neverBusy: IsBusy = () => false;

interface LoansTableProps {
  loans: readonly AdminLoan[];
  today: string;
  isBusy?: IsBusy;
  onMarkReturned: (loan: AdminLoan) => void;
}

export const LoansTable = ({ loans, today, isBusy = neverBusy, onMarkReturned }: LoansTableProps) => (
  <Table caption="All loans" columns={["Tool", "Lender", "Borrower", "Dates", "Status", "Action"]}>
    {loans.map((loan) => {
      const status = describeStatus(loan, today);
      return (
        <tr key={loan._id}>
          <th scope="row" className={`${TD} text-left font-semibold`}>
            {loan.toolName}
          </th>
          <td className={TD}>{loan.lenderName}</td>
          <td className={TD}>{loan.borrowerName}</td>
          <td className={`${TD} whitespace-nowrap tabular-nums`}>
            {formatRange(loan.startDate, loan.endDate)}
          </td>
          <td className={TD}>
            <Chip tone={status.tone}>{status.label}</Chip>
          </td>
          <td className={`${TD} pr-0`}>
            {loan.status === "approved" && (
              <Button
                variant="secondary"
                size="sm"
                pending={isBusy(loan._id)}
                onClick={() => onMarkReturned(loan)}
                aria-label={`Mark ${loan.toolName} as returned`}
              >
                Mark returned
              </Button>
            )}
          </td>
        </tr>
      );
    })}
  </Table>
);

interface ListingsTableProps {
  tools: readonly ToolView[];
  isBusy?: IsBusy;
  onRemove: (tool: ToolView) => void;
}

export const ListingsTable = ({ tools, isBusy = neverBusy, onRemove }: ListingsTableProps) => (
  <Table caption="All listings" columns={["Tool", "Details", "Lender", "Status", "Action"]}>
    {tools.map((tool) => (
      <tr key={tool._id}>
        <th scope="row" className={`${TD} text-left font-semibold`}>
          {tool.name}
        </th>
        <td className={TD}>{describeTool(tool)}</td>
        <td className={TD}>{tool.isMine ? "You" : tool.owner.firstName}</td>
        <td className={`${TD} whitespace-nowrap`}>{describeAvailability(tool)}</td>
        <td className={`${TD} pr-0`}>
          <Button
            variant="danger"
            size="sm"
            pending={isBusy(tool._id)}
            onClick={() => onRemove(tool)}
            aria-label={`Remove ${tool.name}`}
          >
            Remove
          </Button>
        </td>
      </tr>
    ))}
  </Table>
);

interface MembersTableProps {
  members: readonly AdminMember[];
  isBusy?: IsBusy;
  onSetTrusted: (member: AdminMember, trusted: boolean) => void;
}

export const MembersTable = ({ members, isBusy = neverBusy, onSetTrusted }: MembersTableProps) => (
  <Table caption="All members" columns={["Member", "Role", "Listings", "Trusted lender", "Action"]}>
    {members.map((member) => (
      <tr key={member._id}>
        <th scope="row" className={`${TD} text-left font-semibold`}>
          {member.name}
        </th>
        <td className={TD}>{member.role === "admin" ? "Admin" : "Member"}</td>
        <td className={`${TD} tabular-nums`}>{member.listingCount}</td>
        <td className={TD}>
          {member.trustedLender ? <TrustedMark /> : <span className="text-muted">No</span>}
        </td>
        <td className={`${TD} pr-0`}>
          <Button
            variant="secondary"
            size="sm"
            pending={isBusy(member._id)}
            onClick={() => onSetTrusted(member, !member.trustedLender)}
            aria-label={
              member.trustedLender
                ? `Remove the trusted mark from ${member.name}`
                : `Mark ${member.name} as a trusted lender`
            }
          >
            {member.trustedLender ? "Remove mark" : "Mark as trusted"}
          </Button>
        </td>
      </tr>
    ))}
  </Table>
);
