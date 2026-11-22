"use client";

import { useCallback, useState } from "react";
import { messageFromError } from "@/lib/errors";
import { useToast } from "./toast";

interface RunOptions {
  /** Shown when the action succeeds. Leave it out for an action that shows its own result. */
  success?: string;
  /**
   * What the action works on, for example the ID of a loan. Only the buttons
   * of that item wait. Without a key, the action counts as one screen-wide action.
   */
  key?: string;
}

interface Runner {
  /** Runs an action. Resolves to `true` if it succeeded. */
  run: (action: () => Promise<unknown>, options?: RunOptions) => Promise<boolean>;
  /** True while any action runs. */
  pending: boolean;
  /** True while an action with this key runs. */
  isPending: (key: string) => boolean;
}

const SCREEN_KEY = "screen";

const withoutOne = (keys: readonly string[], key: string): string[] => {
  const index = keys.indexOf(key);
  return keys.filter((_, position) => position !== index);
};

/**
 * Runs a mutation from a button: a pending flag for the item it works on, a
 * confirmation on success, and the server's message on failure. An action
 * never fails silently, and a second click on the same item cannot start it
 * again while it runs.
 */
export const useRun = (): Runner => {
  const { notify } = useToast();
  const [pendingKeys, setPendingKeys] = useState<readonly string[]>([]);

  const run = useCallback(
    async (action: () => Promise<unknown>, options: RunOptions = {}): Promise<boolean> => {
      const key = options.key ?? SCREEN_KEY;
      setPendingKeys((keys) => [...keys, key]);
      try {
        await action();
        if (options.success) notify(options.success);
        return true;
      } catch (error) {
        notify(messageFromError(error), "problem");
        return false;
      } finally {
        setPendingKeys((keys) => withoutOne(keys, key));
      }
    },
    [notify],
  );

  const isPending = useCallback((key: string): boolean => pendingKeys.includes(key), [pendingKeys]);

  return { run, pending: pendingKeys.length > 0, isPending };
};
