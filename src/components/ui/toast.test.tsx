import { act, render, renderHook, screen } from "@testing-library/react";
import { ConvexError } from "convex/values";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FALLBACK_ERROR_MESSAGE } from "@/lib/errors";
import { TOAST_DURATION_MS, ToastProvider, useToast } from "./toast";
import { useRun } from "./use-run";

const wrapper = ({ children }: { children: ReactNode }) => <ToastProvider>{children}</ToastProvider>;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ToastProvider", () => {
  it("has a live region before the first message, so the first one is announced", () => {
    render(<ToastProvider>content</ToastProvider>);
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
  });

  it("shows a confirmation and removes it after a few seconds", () => {
    const { result } = renderHook(() => useToast(), { wrapper });

    act(() => result.current.notify("Request cancelled."));
    expect(screen.getByText("Request cancelled.").parentElement).toHaveAttribute("data-tone", "ok");

    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS.ok));
    expect(screen.queryByText("Request cancelled.")).not.toBeInTheDocument();
  });

  it("keeps a failure on screen longer than a confirmation", () => {
    const { result } = renderHook(() => useToast(), { wrapper });

    act(() => result.current.notify("That did not work.", "problem"));
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS.ok));
    expect(screen.getByText("That did not work.").parentElement).toHaveAttribute("data-tone", "problem");

    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS.problem));
    expect(screen.queryByText("That did not work.")).not.toBeInTheDocument();
  });

  it("stacks messages and lets the reader dismiss one", () => {
    const { result } = renderHook(() => useToast(), { wrapper });
    act(() => {
      result.current.notify("First");
      result.current.notify("Second");
    });

    act(() => screen.getAllByRole("button", { name: "Dismiss" })[0].click());

    expect(screen.queryByText("First")).not.toBeInTheDocument();
    expect(screen.getByText("Second")).toBeInTheDocument();
  });

  it("refuses to work outside the provider", () => {
    const silence = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderHook(() => useToast())).toThrow(/inside <ToastProvider>/);
    silence.mockRestore();
  });
});

describe("useRun", () => {
  it("confirms a successful action", async () => {
    const { result } = renderHook(() => useRun(), { wrapper });

    let outcome: boolean | undefined;
    await act(async () => {
      outcome = await result.current.run(() => Promise.resolve("done"), { success: "Approved." });
    });

    expect(outcome).toBe(true);
    expect(screen.getByText("Approved.")).toBeInTheDocument();
    expect(result.current.pending).toBe(false);
  });

  it("says nothing on success if no message is given", async () => {
    const { result } = renderHook(() => useRun(), { wrapper });
    await act(async () => {
      await result.current.run(() => Promise.resolve());
    });
    expect(screen.queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();
  });

  it("shows the server's message when an expected failure happens", async () => {
    const { result } = renderHook(() => useRun(), { wrapper });
    const failure = new ConvexError({ code: "CONFLICT", message: "This tool is on loan." });

    let outcome: boolean | undefined;
    await act(async () => {
      outcome = await result.current.run(() => Promise.reject(failure), { success: "Deleted." });
    });

    expect(outcome).toBe(false);
    expect(screen.getByText("This tool is on loan.").parentElement).toHaveAttribute("data-tone", "problem");
    expect(screen.queryByText("Deleted.")).not.toBeInTheDocument();
  });

  it("hides the detail of an unexpected failure", async () => {
    const { result } = renderHook(() => useRun(), { wrapper });
    await act(async () => {
      await result.current.run(() => Promise.reject(new Error("socket closed")));
    });
    expect(screen.getByText(FALLBACK_ERROR_MESSAGE)).toBeInTheDocument();
  });

  it("makes only the item of a running action wait", async () => {
    const { result } = renderHook(() => useRun(), { wrapper });
    const finish: Array<() => void> = [];
    const slow = () => new Promise<void>((resolve) => finish.push(resolve));

    let first: Promise<boolean> | undefined;
    let second: Promise<boolean> | undefined;
    act(() => {
      first = result.current.run(slow, { key: "loan-1" });
      second = result.current.run(slow, { key: "loan-2" });
    });
    expect([
      result.current.isPending("loan-1"),
      result.current.isPending("loan-2"),
      result.current.isPending("loan-3"),
    ]).toEqual([true, true, false]);

    await act(async () => {
      finish[0]();
      await first;
    });
    expect([
      result.current.isPending("loan-1"),
      result.current.isPending("loan-2"),
      result.current.pending,
    ]).toEqual([false, true, true]);

    await act(async () => {
      finish[1]();
      await second;
    });
    expect(result.current.pending).toBe(false);
  });

  it("keeps an item pending until every action on it finished", async () => {
    const { result } = renderHook(() => useRun(), { wrapper });
    const finish: Array<() => void> = [];
    const slow = () => new Promise<void>((resolve) => finish.push(resolve));

    let first: Promise<boolean> | undefined;
    let second: Promise<boolean> | undefined;
    act(() => {
      first = result.current.run(slow, { key: "loan-1" });
      second = result.current.run(slow, { key: "loan-1" });
    });
    await act(async () => {
      finish[0]();
      await first;
    });
    expect(result.current.isPending("loan-1")).toBe(true);

    await act(async () => {
      finish[1]();
      await second;
    });
    expect(result.current.isPending("loan-1")).toBe(false);
  });

  it("is pending while the action runs", async () => {
    const { result } = renderHook(() => useRun(), { wrapper });
    let finish: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      finish = resolve;
    });

    let running: Promise<boolean> | undefined;
    act(() => {
      running = result.current.run(() => slow);
    });
    expect(result.current.pending).toBe(true);

    await act(async () => {
      finish();
      await running;
    });
    expect(result.current.pending).toBe(false);
  });
});
