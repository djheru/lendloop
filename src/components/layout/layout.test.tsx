import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppHeader, PageHeading } from "./app-header";
import type { NavItem } from "./app-header";
import { ShellProblem, ShellSkeleton } from "./shell-states";

const ITEMS: NavItem[] = [
  { href: "/browse", label: "The board" },
  { href: "/incoming", label: "Incoming requests", count: 2 },
  { href: "/requests", label: "My requests", count: 0 },
];

describe("AppHeader", () => {
  it("links to every page and marks the one that is open", () => {
    render(
      <AppHeader items={ITEMS} currentPath="/browse" account={<button type="button">Account</button>} />,
    );
    const nav = screen.getByRole("navigation", { name: "Main" });

    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/browse", "/incoming", "/requests"]);
    expect(within(nav).getByRole("link", { name: "The board" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: /Incoming requests/ })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("button", { name: "Account" })).toBeInTheDocument();
  });

  it("marks a page as open for the paths below it, and not for a path that only starts the same", () => {
    const { rerender } = render(<AppHeader items={ITEMS} currentPath="/incoming/123" account={null} />);
    expect(screen.getByRole("link", { name: /Incoming requests/ })).toHaveAttribute("aria-current", "page");

    rerender(<AppHeader items={ITEMS} currentPath="/browse-all" account={null} />);
    expect(screen.getByRole("link", { name: "The board" })).not.toHaveAttribute("aria-current");
  });

  it("shows a count only when something waits, and says what the number means", () => {
    render(<AppHeader items={ITEMS} currentPath="/browse" account={null} />);
    expect(screen.getByRole("link", { name: "Incoming requests, 2 waiting" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "My requests" })).toBeInTheDocument();
  });

  it("links the name to the board", () => {
    render(<AppHeader items={ITEMS} currentPath="/browse" account={null} />);
    expect(screen.getByRole("link", { name: "LendLoop, the board" })).toHaveAttribute("href", "/browse");
  });
});

describe("PageHeading", () => {
  it("shows the title, one sentence, and the main action", () => {
    render(
      <PageHeading title="My listings" action={<button type="button">List a tool</button>}>
        The tools you lend.
      </PageHeading>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "My listings" })).toBeInTheDocument();
    expect(screen.getByText("The tools you lend.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "List a tool" })).toBeInTheDocument();
  });

  it("works with a title alone", () => {
    render(<PageHeading title="Admin" />);
    expect(screen.getByRole("heading", { level: 1, name: "Admin" })).toBeInTheDocument();
  });
});

describe("ShellSkeleton", () => {
  it("tells assistive technology that the page is loading", () => {
    render(<ShellSkeleton />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
  });
});

describe("ShellProblem", () => {
  it("names the problem, explains it, and offers the way out", () => {
    render(
      <ShellProblem title="This page did not load" action={<button type="button">Try again</button>}>
        Something went wrong on our side.
      </ShellProblem>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "This page did not load" })).toBeInTheDocument();
    expect(screen.getByText("Something went wrong on our side.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("works without an action", () => {
    render(<ShellProblem title="Stopped">Why.</ShellProblem>);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
