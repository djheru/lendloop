import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AvailableBoard } from "./available-board";
import { Pegboard, TagGrid } from "./pegboard";
import { ToolTag } from "./tool-tag";

describe("Pegboard", () => {
  it("is a plain surface by default and gets four screws as a framed panel", () => {
    const { container, rerender } = render(<Pegboard className="extra">tags</Pegboard>);
    expect(container.firstElementChild).toHaveClass("pegboard", "extra");
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(0);

    rerender(<Pegboard framed>tags</Pegboard>);
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(4);
  });
});

describe("TagGrid", () => {
  it("is a named list", () => {
    render(
      <TagGrid label="All tools">
        <li>one</li>
      </TagGrid>,
    );
    expect(screen.getByRole("list", { name: "All tools" })).toBeInTheDocument();
  });
});

describe("ToolTag", () => {
  const renderTag = (props: Partial<Parameters<typeof ToolTag>[0]> = {}) =>
    render(
      <ul>
        <ToolTag name="Cordless drill" category="power-tools" {...props} />
      </ul>,
    );

  it("shows the name and the category in words", () => {
    renderTag();
    const tag = screen.getByRole("listitem");

    expect(tag).toHaveTextContent("Cordless drill");
    expect(tag).toHaveTextContent("Power tools");
    expect(tag).toHaveAttribute("data-state", "hanging");
  });

  it("is not a control unless it has something to open", () => {
    renderTag();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("is a button with the whole tag as its name when it opens details", async () => {
    const onSelect = vi.fn();
    renderTag({ onSelect, children: <span>From Mara</span> });

    await userEvent.click(screen.getByRole("button", { name: /Cordless drill.*Power tools.*From Mara/ }));

    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("is an outline while the tool is on loan, and keeps its words", () => {
    renderTag({ state: "away", children: <span>Back Jun 14</span> });
    const tag = screen.getByRole("listitem");

    expect(tag).toHaveAttribute("data-state", "away");
    expect(tag).toHaveTextContent("Back Jun 14");
    expect(tag.querySelector(".tag-shadow")).not.toBeNull();
    expect(tag.querySelector(".tag-lift")).toBeNull();
  });

  it("keeps the same tilt for the same name", () => {
    const first = renderTag().container.querySelector("li > div") as HTMLElement;
    const second = renderTag().container.querySelector("li > div") as HTMLElement;
    expect(first.style.getPropertyValue("--tilt")).toMatch(/^-?\d+(\.\d+)?deg$/);
    expect(first.style.getPropertyValue("--tilt")).toBe(second.style.getPropertyValue("--tilt"));
  });

  it("swings in with a delay that grows with its position and then stops growing", () => {
    const delayAt = (enterIndex: number | undefined): string =>
      (renderTag({ enterIndex }).container.querySelector("li > div") as HTMLElement).style.animationDelay;

    expect(delayAt(undefined)).toBe("");
    expect(delayAt(0)).toBe("0ms");
    expect(delayAt(3)).toBe("135ms");
    expect(delayAt(200)).toBe(delayAt(16));
  });
});

describe("AvailableBoard", () => {
  it("shows placeholders while the list loads", () => {
    const { container } = render(<AvailableBoard tools={undefined} />);
    expect(screen.getByText("Checking the board")).toBeInTheDocument();
    expect(container.querySelectorAll('ul[aria-hidden="true"] li')).toHaveLength(6);
  });

  it("invites the first listing when the board is empty", () => {
    render(<AvailableBoard tools={[]} />);
    expect(screen.getByText("Nothing is hanging yet")).toBeInTheDocument();
    expect(screen.getByText(/Sign in and hang up the first tool/)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("lists every tool by name and category and counts them", () => {
    render(
      <AvailableBoard
        tools={[
          { name: "Cordless drill", category: "power-tools" },
          { name: "Tent", category: "camping" },
        ]}
      />,
    );
    const items = within(screen.getByRole("list", { name: "Tools that are free to borrow" })).getAllByRole(
      "listitem",
    );

    expect(items.map((item) => item.textContent)).toEqual(["Cordless drillPower tools", "TentCamping"]);
    expect(screen.getByText("2 tools are free to borrow")).toBeInTheDocument();
  });

  it("uses the singular for one tool and keeps two tools with the same name apart", () => {
    const { rerender } = render(<AvailableBoard tools={[{ name: "Tent", category: "camping" }]} />);
    expect(screen.getByText("1 tool is free to borrow")).toBeInTheDocument();

    rerender(
      <AvailableBoard
        tools={[
          { name: "Tent", category: "camping" },
          { name: "Tent", category: "camping" },
        ]}
      />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});
