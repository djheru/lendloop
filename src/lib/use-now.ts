"use client";

import { useSyncExternalStore } from "react";

const TICK_MS = 60_000;

let current = Date.now();

const subscribe = (onChange: () => void): (() => void) => {
  const refresh = (): void => {
    current = Date.now();
    onChange();
  };
  refresh();
  const timer = setInterval(refresh, TICK_MS);
  return () => clearInterval(timer);
};

const getSnapshot = (): number => current;
const getServerSnapshot = (): null => null;

/**
 * The current time, refreshed every minute, so "2 minutes ago" and "Due
 * today" stay true while a page is open. It is `null` on the server and
 * during hydration: the server does not know the reader's clock or time zone.
 */
export const useNow = (): number | null => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
