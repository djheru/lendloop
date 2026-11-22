import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { loanView, NOW, TODAY } from "@/test/fixtures";
import { ActivityList } from "./activity-list";
import { LoanRow } from "./loan-row";
import { LoanSection } from "./loan-section";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const renderRow = (props: Partial<Parameters<typeof LoanRow>[0]> = {}) =>
  render(
    <ul>
      <LoanRow loan={loanView()} side="borrower" today={TODAY} now={NOW} {...props} />
    </ul>,
  );

describe("ActivityList", () => {
  it("renders nothing when the automation did nothing yet", () => {
    const { container } = render(<ActivityList activity={[]} counterpartFirstName="Sam" now={NOW} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says what was sent, to whom, and how long ago", () => {
    render(
      <ActivityList
        activity={[{ template: "loan.overdue", status: "sent", toViewer: false, at: NOW - 2 * DAY }]}
        counterpartFirstName="Sam"
        now={NOW}
      />,
    );
    const item = within(screen.getByRole("list", { name: "Automation activity" })).getByRole("listitem");

    expect(item).toHaveTextContent("Overdue reminder sent to Sam, 2 days ago");
    expect(item).toHaveAttribute("data-tone", "ok");
    expect(within(item).getByText("2 days ago")).toHaveAttribute(
      "datetime",
      new Date(NOW - 2 * DAY).toISOString(),
    );
  });

  it("marks a message that did not arrive", () => {
    render(
      <ActivityList
        activity={[{ template: "loan.approved", status: "failed", toViewer: true, at: NOW - MINUTE }]}
        counterpartFirstName="Ada"
        now={NOW}
      />,
    );
    expect(screen.getByRole("listitem")).toHaveAttribute("data-tone", "problem");
    expect(screen.getByRole("listitem")).toHaveTextContent(
      "Approval notice not delivered to you, 1 minute ago",
    );
  });

  it("shows the newest entries up to the limit", () => {
    const activity = [1, 2, 3, 4, 5].map((age) => ({
      template: "loan.overdue" as const,
      status: "sent" as const,
      toViewer: true,
      at: NOW - age * DAY,
    }));

    const { rerender } = render(<ActivityList activity={activity} counterpartFirstName="Ada" now={NOW} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);

    rerender(<ActivityList activity={activity} counterpartFirstName="Ada" now={NOW} limit={1} />);
    expect(screen.getByRole("listitem")).toHaveTextContent("yesterday");
  });
});

describe("LoanRow", () => {
  it("shows a request from the borrower's side", () => {
    renderRow();
    const row = screen.getByRole("article");

    expect(within(row).getByRole("heading", { name: "Cordless drill" })).toBeInTheDocument();
    expect(row).toHaveTextContent("Waiting for an answer");
    expect(row).toHaveTextContent("Lender: Mara");
    expect(row).toHaveTextContent("Jun 12 – 14");
    expect(row).toHaveTextContent("3 days");
  });

  it("names the borrower on the lender's side and never shows the trusted mark there", () => {
    renderRow({ side: "lender", loan: loanView({ counterpart: { firstName: "Sam", trustedLender: true } }) });
    expect(screen.getByRole("article")).toHaveTextContent("Borrower: Sam");
    expect(screen.queryByText("Trusted lender")).not.toBeInTheDocument();
  });

  it("shows the trusted mark of the lender to the borrower", () => {
    renderRow({ loan: loanView({ counterpart: { firstName: "Mara", trustedLender: true } }) });
    expect(screen.getByText("Trusted lender")).toBeInTheDocument();
  });

  it("says when an approved loan is due", () => {
    renderRow({ loan: loanView({ status: "approved", startDate: "2026-06-09", endDate: "2026-06-12" }) });
    const row = screen.getByRole("article");
    expect(row).toHaveTextContent("On loan");
    expect(row).toHaveTextContent("Due in 2 days");
  });

  it("flags an overdue loan in words", () => {
    renderRow({ loan: loanView({ status: "approved", startDate: "2026-06-05", endDate: "2026-06-07" }) });
    const row = screen.getByRole("article");
    expect(row).toHaveTextContent("Overdue");
    expect(row).toHaveTextContent("3 days overdue");
  });

  it("shows the buttons it is given and the status of the loan on the row", () => {
    renderRow({ loan: loanView({ status: "returned" }), actions: <button type="button">Approve</button> });
    expect(screen.getByRole("button", { name: "Approve" })).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveAttribute("data-status", "returned");
  });

  it("shows the automation activity of the loan", () => {
    renderRow({
      loan: loanView({
        activity: [{ template: "loan.requested", status: "sent", toViewer: false, at: NOW - 5 * MINUTE }],
      }),
    });
    expect(screen.getByRole("list", { name: "Automation activity" })).toHaveTextContent(
      "Request notice sent to Mara, 5 minutes ago",
    );
  });

  it("shows no length for dates it cannot read", () => {
    renderRow({ loan: loanView({ endDate: "not-a-date" }) });
    expect(screen.getByRole("article")).not.toHaveTextContent(/\d+ days?$/);
  });
});

describe("LoanSection", () => {
  it("shows the rows with their count", () => {
    render(
      <LoanSection title="Needs your answer" count={2} empty="No one is waiting.">
        <li>one</li>
        <li>two</li>
      </LoanSection>,
    );
    expect(screen.getByRole("heading", { name: "Needs your answer, 2 in total" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("says in one line that it is empty", () => {
    render(
      <LoanSection title="Out on loan" count={0} empty="All your tools are home.">
        {null}
      </LoanSection>,
    );
    expect(screen.getByRole("heading", { name: "Out on loan" })).toBeInTheDocument();
    expect(screen.getByText("All your tools are home.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});
