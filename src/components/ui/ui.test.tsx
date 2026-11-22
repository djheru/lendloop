import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button, buttonClass } from "./button";
import { CategoryFilter } from "./category-filter";
import { Chip } from "./chip";
import { ConfirmDialog } from "./confirm-dialog";
import { EmptyState } from "./empty-state";
import { describedBy, errorId, Field, hintId } from "./field";
import { TrustedMark } from "./trusted-mark";

describe("Button", () => {
  it("is a plain button by default, so it never submits a form by accident", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("type", "button");
  });

  it("cannot be pressed while its action runs", async () => {
    const onClick = vi.fn();
    render(
      <Button pending onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });

    await userEvent.click(button);

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(onClick).not.toHaveBeenCalled();
  });

  it("can be disabled without being busy", () => {
    render(<Button disabled>Save</Button>);
    expect(screen.getByRole("button")).toBeDisabled();
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-busy");
  });

  it("has a style for each variant and size", () => {
    expect(buttonClass()).toContain("bg-signal");
    expect(buttonClass("secondary", "sm")).toContain("min-h-9");
    expect(buttonClass("danger")).toContain("text-alert");
    expect(buttonClass("quiet", "md", "extra")).toMatch(/underline.*extra/);
  });

  it("passes a submit type through", () => {
    render(<Button type="submit">Send</Button>);
    expect(screen.getByRole("button")).toHaveAttribute("type", "submit");
  });
});

describe("Field", () => {
  it("connects the label, the hint, and the error to the control", () => {
    render(
      <Field
        id="name"
        label="Name"
        hint="What a neighbor would call it."
        error="Give the tool a name."
        className="extra"
      >
        <input id="name" {...describedBy("name", "hint", "error")} />
      </Field>,
    );
    const input = screen.getByLabelText("Name");

    expect(input).toHaveAccessibleDescription("What a neighbor would call it. Give the tool a name.");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Give the tool a name.")).toHaveAttribute("id", errorId("name"));
    // A screen reader hears the error when it appears, without a move of focus.
    expect(screen.getByRole("alert")).toHaveTextContent("Give the tool a name.");
    expect(screen.getByText("What a neighbor would call it.")).toHaveAttribute("id", hintId("name"));
  });

  it("adds no description when there is no hint and no error", () => {
    render(
      <Field id="plain" label="Plain">
        <input id="plain" {...describedBy("plain")} />
      </Field>,
    );
    const input = screen.getByLabelText("Plain");
    expect(input).not.toHaveAttribute("aria-describedby");
    expect(input).not.toHaveAttribute("aria-invalid");
  });
});

describe("Chip", () => {
  it("says the status in words and marks its tone", () => {
    render(<Chip tone="late">Overdue</Chip>);
    expect(screen.getByText("Overdue")).toHaveAttribute("data-tone", "late");
  });
});

describe("EmptyState", () => {
  it("says what belongs here and offers the next step", () => {
    render(
      <EmptyState title="Nothing listed yet" action={<button type="button">List a tool</button>}>
        List a tool you can spare.
      </EmptyState>,
    );
    expect(screen.getByRole("heading", { name: "Nothing listed yet" })).toBeInTheDocument();
    expect(screen.getByText("List a tool you can spare.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "List a tool" })).toBeInTheDocument();
  });

  it("works without an action", () => {
    render(<EmptyState title="Empty">Nothing here.</EmptyState>);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("TrustedMark", () => {
  it("always writes the words next to the mark", () => {
    render(<TrustedMark className="extra" />);
    expect(screen.getByText("Trusted lender")).toHaveClass("extra");
  });
});

describe("CategoryFilter", () => {
  it("offers every category and marks the chosen one", () => {
    render(<CategoryFilter value="garden" onChange={vi.fn()} />);
    const group = screen.getByRole("group", { name: "Filter by category" });

    expect(group.querySelectorAll("button")).toHaveLength(9);
    expect(screen.getByRole("button", { name: "Garden" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "All tools" })).toHaveAttribute("aria-pressed", "false");
  });

  it("reports the category that was chosen, and null for all tools", async () => {
    const onChange = vi.fn();
    render(<CategoryFilter value={null} onChange={onChange} />);

    await userEvent.click(screen.getByRole("button", { name: "Camping" }));
    await userEvent.click(screen.getByRole("button", { name: "All tools" }));

    expect(onChange.mock.calls).toEqual([["camping"], [null]]);
  });
});

describe("ConfirmDialog", () => {
  const setup = (pending = false) => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Delete this listing?"
        confirmLabel="Delete listing"
        pending={pending}
        onConfirm={onConfirm}
        onCancel={onCancel}
      >
        The drill comes off the board.
      </ConfirmDialog>,
    );
    return { onConfirm, onCancel };
  };

  it("explains the consequence and names both choices", async () => {
    const { onConfirm, onCancel } = setup();
    expect(screen.getByRole("dialog", { name: "Delete this listing?" })).toHaveTextContent(
      "The drill comes off the board.",
    );

    await userEvent.click(screen.getByRole("button", { name: "Delete listing" }));
    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("blocks a second confirmation while the first one runs", () => {
    setup(true);
    expect(screen.getByRole("button", { name: "Delete listing" })).toBeDisabled();
  });
});
