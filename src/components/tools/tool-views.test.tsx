import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { toolView } from "@/test/fixtures";
import { ListingRow } from "./listing-row";
import { describeAvailability, describeTool, ToolSummary } from "./tool-summary";

describe("describeTool", () => {
  it("joins the category and the condition", () => {
    expect(describeTool({ category: "power-tools", condition: "like-new" })).toBe(
      "Power tools, like new condition",
    );
  });
});

describe("describeAvailability", () => {
  it("says where the tool is", () => {
    expect(describeAvailability({ onLoan: null })).toBe("Free to borrow");
    expect(describeAvailability({ onLoan: { endDate: "2026-06-14", toViewer: false } })).toBe("Back Jun 14");
    expect(describeAvailability({ onLoan: { endDate: "2026-06-14", toViewer: true } })).toBe(
      "With you until Jun 14",
    );
  });
});

describe("ToolSummary", () => {
  it("shows the description, the lender's first name, and the status", () => {
    render(<ToolSummary tool={toolView()} />);

    expect(screen.getByText("18 V with two batteries.")).toBeInTheDocument();
    expect(screen.getByText("Mara")).toBeInTheDocument();
    expect(screen.getByText("Free to borrow")).toBeInTheDocument();
    expect(screen.queryByText("Trusted lender")).not.toBeInTheDocument();
    expect(screen.queryByText(/demo neighbor/i)).not.toBeInTheDocument();
  });

  it("shows the trusted mark of a trusted lender", () => {
    render(
      <ToolSummary tool={toolView({ owner: { firstName: "Mara", trustedLender: true, demo: false } })} />,
    );
    expect(screen.getByText("Trusted lender")).toBeInTheDocument();
  });

  it("says that a demo neighbor answers a request by itself", () => {
    render(
      <ToolSummary tool={toolView({ owner: { firstName: "Mara", trustedLender: false, demo: true } })} />,
    );
    expect(screen.getByText("Mara")).toBeInTheDocument();
    expect(screen.getByText(/demo neighbor\. Your request gets an answer/)).toBeInTheDocument();
  });

  it("says that a demo neighbor declines a request while the tool is out", () => {
    render(
      <ToolSummary
        tool={toolView({
          owner: { firstName: "Mara", trustedLender: false, demo: true },
          onLoan: { endDate: "2026-06-14", toViewer: false },
        })}
      />,
    );
    expect(
      screen.getByText(/demo neighbor\. It declines a request while the tool is out/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Your request gets an answer/)).not.toBeInTheDocument();
  });

  it("leaves out an empty description and names the reader as the lender of their own tool", () => {
    render(<ToolSummary tool={toolView({ description: "", isMine: true })} />);
    expect(screen.queryByText("About")).not.toBeInTheDocument();
    expect(screen.getByText("You")).toBeInTheDocument();
  });
});

describe("ListingRow", () => {
  it("shows the listing and where the tool is", () => {
    render(
      <ul>
        <ListingRow
          tool={toolView({
            isMine: true,
            onLoan: { endDate: "2026-06-14", toViewer: false },
          })}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
        />
      </ul>,
    );
    const row = screen.getByRole("listitem");

    expect(row).toHaveTextContent("Cordless drill");
    expect(row).toHaveTextContent("Power tools, good condition");
    expect(row).toHaveTextContent("Back Jun 14");
  });

  it("names the tool in each button, so a screen reader hears which one", async () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(
      <ul>
        <ListingRow tool={toolView()} onEdit={onEdit} onDelete={onDelete} />
      </ul>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Edit Cordless drill" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete Cordless drill" }));

    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
