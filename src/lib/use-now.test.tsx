import { act, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNow } from "./use-now";

const START = new Date("2026-06-10T12:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useNow", () => {
  it("gives the current time in the browser", () => {
    const { result } = renderHook(() => useNow());
    expect(result.current).toBe(START.getTime());
  });

  it("moves forward every minute while a page is open", () => {
    const { result } = renderHook(() => useNow());

    act(() => vi.advanceTimersByTime(60_000));
    expect(result.current).toBe(START.getTime() + 60_000);

    act(() => vi.advanceTimersByTime(120_000));
    expect(result.current).toBe(START.getTime() + 180_000);
  });

  it("stops its timer when the last reader leaves", () => {
    const { unmount } = renderHook(() => useNow());
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is null on the server, which does not know the reader's clock", () => {
    const Probe = () => <span>{String(useNow())}</span>;
    expect(renderToString(<Probe />)).toContain("null");
  });
});
