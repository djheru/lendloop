import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Dialog } from "./dialog";

const renderDialog = (open: boolean, onClose = vi.fn()) => {
  const view = render(
    <Dialog open={open} onClose={onClose} title="List a tool" description="Hang it on the board.">
      <button type="button">Inside</button>
    </Dialog>,
  );
  return { ...view, onClose };
};

describe("Dialog", () => {
  it("opens as a modal with a name and a description", () => {
    renderDialog(true);
    const dialog = screen.getByRole("dialog", { name: "List a tool" });

    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveAccessibleDescription("Hang it on the board.");
    expect(screen.getByRole("button", { name: "Inside" })).toBeInTheDocument();
  });

  it("renders nothing inside while it is closed", () => {
    renderDialog(false);
    expect(screen.queryByRole("button", { name: "Inside" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the native dialog when it is told to close", () => {
    const { rerender, onClose } = renderDialog(true);

    rerender(
      <Dialog open={false} onClose={onClose} title="List a tool">
        <button type="button">Inside</button>
      </Dialog>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // The native close event reports back, as it does for the Escape key.
    expect(onClose).toHaveBeenCalled();
  });

  it("asks to close from the close button and from a click on the backdrop", async () => {
    const { onClose } = renderDialog(true);

    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("dialog"));

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("stays open for a click inside it", async () => {
    const { onClose } = renderDialog(true);
    await userEvent.click(screen.getByRole("button", { name: "Inside" }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("has no description when none is given", () => {
    render(
      <Dialog open onClose={vi.fn()} title="Plain">
        Body
      </Dialog>,
    );
    expect(screen.getByRole("dialog")).not.toHaveAttribute("aria-describedby");
  });
});
