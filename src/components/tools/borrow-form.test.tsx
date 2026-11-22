import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { describe, expect, it, vi } from "vitest";
import type { IsoDate } from "@shared/dates";
import { FALLBACK_ERROR_MESSAGE } from "@/lib/errors";
import { BorrowForm } from "./borrow-form";
import type { BorrowDates } from "./borrow-form";

const TODAY = "2026-06-10" as IsoDate;

const setup = (onLoanUntil: string | null = null) => {
  const onSubmit = vi.fn<(dates: BorrowDates) => Promise<unknown>>().mockResolvedValue(undefined);
  const onCancel = vi.fn();
  render(<BorrowForm today={TODAY} onLoanUntil={onLoanUntil} onSubmit={onSubmit} onCancel={onCancel} />);
  return { onSubmit, onCancel, user: userEvent.setup() };
};

const from = () => screen.getByLabelText("From");
const backBy = () => screen.getByLabelText("Back by");
const ask = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "Ask to borrow" }));

const setDate = async (user: ReturnType<typeof userEvent.setup>, input: HTMLElement, value: string) => {
  await user.clear(input);
  if (value) await user.type(input, value);
};

describe("BorrowForm", () => {
  it("starts with three days from today and says so in words", () => {
    setup();
    expect(from()).toHaveValue("2026-06-10");
    expect(backBy()).toHaveValue("2026-06-12");
    expect(screen.getByText("3 days, back by Fri, Jun 12.")).toBeInTheDocument();
  });

  it("starts after the current loan when the tool is out", () => {
    setup("2026-06-14");
    expect(from()).toHaveValue("2026-06-15");
    expect(from()).toHaveAttribute("min", "2026-06-15");
    expect(backBy()).toHaveValue("2026-06-17");
  });

  it("starts today when the current loan is already past its end date", () => {
    setup("2026-06-08");
    expect(from()).toHaveValue("2026-06-10");
  });

  it("sends the chosen dates", async () => {
    const { onSubmit, user } = setup();
    await setDate(user, from(), "2026-06-20");
    await setDate(user, backBy(), "2026-06-21");

    await ask(user);

    expect(onSubmit).toHaveBeenCalledWith({ startDate: "2026-06-20", endDate: "2026-06-21" });
  });

  it("explains a return date before the start date and sends nothing", async () => {
    const { onSubmit, user } = setup();
    await setDate(user, backBy(), "2026-06-09");

    // Before a submit, the summary line gives the real reason.
    const reason = "The return date must be on or after the start date.";
    expect(screen.getByText(reason)).not.toHaveAttribute("role");
    await ask(user);

    // After a submit, the reason is on the field, one time, and it is announced.
    expect(screen.getAllByText(reason)).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(reason);
    expect(backBy()).toHaveAttribute("aria-invalid", "true");
    expect(backBy()).toHaveAccessibleDescription(reason);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("explains a missing start date on that field", async () => {
    const { user } = setup();
    await setDate(user, from(), "");
    await ask(user);

    expect(screen.getByText("Choose a valid start date.")).toBeInTheDocument();
    expect(from()).toHaveAttribute("aria-invalid", "true");
    expect(backBy()).toHaveAttribute("min", "2026-06-10");
  });

  it.each([
    ["2026-07-20", "A loan can last 30 days at most."],
    ["", "Choose a valid return date."],
  ])("says what is wrong with the return date %j while the person types", async (value, reason) => {
    const { user } = setup();
    await setDate(user, backBy(), value);
    expect(screen.getByText(reason)).toBeInTheDocument();
  });

  it("clears the errors when a date changes", async () => {
    const { user } = setup();
    await setDate(user, backBy(), "2026-06-09");
    await ask(user);

    await setDate(user, backBy(), "2026-06-13");

    expect(screen.queryByText("The return date must be on or after the start date.")).not.toBeInTheDocument();
    expect(screen.getByText("4 days, back by Sat, Jun 13.")).toBeInTheDocument();
  });

  it("puts a date error from the server on its field", async () => {
    const { onSubmit, user } = setup();
    onSubmit.mockRejectedValue(
      new ConvexError({
        code: "CONFLICT",
        message: "This tool is on loan until 2026-06-14. Choose dates after that.",
        field: "startDate",
      }),
    );

    await ask(user);

    expect(await screen.findByText(/on loan until 2026-06-14/)).toBeInTheDocument();
    expect(from()).toHaveAttribute("aria-invalid", "true");
  });

  it("shows any other failure of the server above the buttons", async () => {
    const { onSubmit, user } = setup();
    onSubmit.mockRejectedValue(
      new ConvexError({ code: "CONFLICT", message: "You already have an open request for this tool." }),
    );

    await ask(user);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You already have an open request for this tool.",
    );
  });

  it("hides the detail of an unexpected failure", async () => {
    const { onSubmit, user } = setup();
    onSubmit.mockRejectedValue(new Error("socket closed"));
    await ask(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(FALLBACK_ERROR_MESSAGE);
  });

  it("cannot be sent twice while it saves", async () => {
    const { onSubmit, user } = setup();
    onSubmit.mockReturnValue(new Promise(() => undefined));
    await ask(user);
    expect(screen.getByRole("button", { name: "Ask to borrow" })).toBeDisabled();
  });

  it("can be cancelled", async () => {
    const { onCancel, user } = setup();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
