import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TOOL_CATEGORIES } from "@shared/catalog";
import { CategoryIcon } from "./category-icon";
import { Wordmark } from "./wordmark";

describe("Wordmark", () => {
  it("shows the name with a decorative mark", () => {
    const { container } = render(<Wordmark />);
    expect(screen.getByText("LendLoop")).toBeInTheDocument();
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("uses light lettering on the board and dark lettering on paper", () => {
    render(
      <>
        <Wordmark tone="board" className="extra" />
        <Wordmark />
      </>,
    );
    const [onBoard, onPaper] = screen.getAllByText("LendLoop");
    expect(onBoard).toHaveClass("text-chalk", "extra");
    expect(onPaper).toHaveClass("text-ink");
  });
});

describe("CategoryIcon", () => {
  it.each(TOOL_CATEGORIES)("draws a silhouette for %s", (category) => {
    const { container } = render(<CategoryIcon category={category} className="h-8" />);
    const icon = container.querySelector("svg");

    expect(icon).toHaveAttribute("data-category", category);
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon?.children.length).toBeGreaterThan(0);
  });

  it("draws a different shape for every category", () => {
    const shapes = TOOL_CATEGORIES.map(
      (category) => render(<CategoryIcon category={category} />).container.innerHTML,
    );
    expect(new Set(shapes.map((shape) => shape.replace(/data-category="[^"]+"/, ""))).size).toBe(
      TOOL_CATEGORIES.length,
    );
  });
});
