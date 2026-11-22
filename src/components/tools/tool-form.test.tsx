import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { describe, expect, it, vi } from "vitest";
import { FALLBACK_ERROR_MESSAGE } from "@/lib/errors";
import type { ToolFormValues } from "@/lib/tool-form";
import { ToolForm } from "./tool-form";

const setup = (props: Partial<Parameters<typeof ToolForm>[0]> = {}) => {
  const onSubmit = vi.fn<(values: ToolFormValues) => Promise<unknown>>().mockResolvedValue(undefined);
  const onCancel = vi.fn();
  const view = render(
    <ToolForm submitLabel="Hang it on the board" onSubmit={onSubmit} onCancel={onCancel} {...props} />,
  );
  return { ...view, onSubmit, onCancel, user: userEvent.setup() };
};

const submit = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "Hang it on the board" }));

describe("ToolForm", () => {
  it("sends the details that were entered, trimmed", async () => {
    const { onSubmit, user } = setup();

    await user.type(screen.getByLabelText("Name"), "  Cordless drill ");
    await user.selectOptions(screen.getByLabelText("Category"), "Garden");
    await user.click(screen.getByLabelText("Like new"));
    await user.type(screen.getByLabelText("Description"), " 18 V. ");
    await submit(user);

    expect(onSubmit).toHaveBeenCalledWith({
      name: "Cordless drill",
      category: "garden",
      condition: "like-new",
      description: "18 V.",
    });
  });

  it("starts from good condition and the first category", () => {
    setup();
    expect(screen.getByLabelText("Good")).toBeChecked();
    expect(screen.getByLabelText("Category")).toHaveValue("power-tools");
  });

  it("shows what is wrong next to the field and sends nothing", async () => {
    const { onSubmit, user } = setup();

    await submit(user);

    const name = screen.getByLabelText("Name");
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAccessibleDescription(/Give the tool a name\./);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("clears the error of a field when the field changes", async () => {
    const { user } = setup();
    await submit(user);

    await user.type(screen.getByLabelText("Name"), "T");

    expect(screen.queryByText("Give the tool a name.")).not.toBeInTheDocument();
  });

  it("counts the characters of the description", async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText("Description"), "Sharp");
    expect(screen.getByLabelText("Description")).toHaveAccessibleDescription(/5 of 280 characters/);
  });

  it("opens with the current details when it edits a listing", () => {
    setup({
      initial: {
        name: "Step ladder",
        category: "ladders",
        condition: "well-used",
        description: "Three steps.",
      },
    });

    expect(screen.getByLabelText("Name")).toHaveValue("Step ladder");
    expect(screen.getByLabelText("Category")).toHaveValue("ladders");
    expect(screen.getByLabelText("Well used")).toBeChecked();
    expect(screen.getByLabelText("Description")).toHaveValue("Three steps.");
  });

  it("puts a field error from the server next to that field", async () => {
    const { onSubmit, user } = setup();
    onSubmit.mockRejectedValue(
      new ConvexError({ code: "INVALID_ARGUMENT", message: "That name is not allowed.", field: "name" }),
    );

    await user.type(screen.getByLabelText("Name"), "Drill");
    await submit(user);

    // The error is announced, and it is the only alert: no second copy above the buttons.
    expect(await screen.findByRole("alert")).toHaveTextContent("That name is not allowed.");
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Name")).toHaveAccessibleDescription(/That name is not allowed\./);
  });

  it("shows any other failure of the server above the buttons", async () => {
    const { onSubmit, user } = setup();
    onSubmit.mockRejectedValue(
      new ConvexError({ code: "LIMIT_REACHED", message: "You can list 50 tools at most." }),
    );

    await user.type(screen.getByLabelText("Name"), "Drill");
    await submit(user);

    expect(await screen.findByRole("alert")).toHaveTextContent("You can list 50 tools at most.");
  });

  it("hides the detail of an unexpected failure and lets the person try again", async () => {
    const { onSubmit, user } = setup();
    onSubmit.mockRejectedValueOnce(new Error("socket closed"));

    await user.type(screen.getByLabelText("Name"), "Drill");
    await submit(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(FALLBACK_ERROR_MESSAGE);

    await submit(user);
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("cannot be sent twice while it saves", async () => {
    const { onSubmit, user } = setup();
    onSubmit.mockReturnValue(new Promise(() => undefined));

    await user.type(screen.getByLabelText("Name"), "Drill");
    await submit(user);

    expect(screen.getByRole("button", { name: "Hang it on the board" })).toBeDisabled();
  });

  it("previews the tag as the person types", async () => {
    const { container, user } = setup();
    const preview = container.querySelector('[aria-hidden="true"] li') as HTMLElement;
    expect(preview).toHaveTextContent("Your tool");

    await user.type(screen.getByLabelText("Name"), "Tent");
    await user.selectOptions(screen.getByLabelText("Category"), "Camping");

    expect(preview).toHaveTextContent("TentCamping");
  });

  it("can be cancelled", async () => {
    const { onCancel, user } = setup();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
