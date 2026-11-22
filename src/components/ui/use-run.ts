"use client";

import { useCallback, useState } from "react";
import { messageFromError } from "@/lib/errors";
import { useToast } from "./toast";

interface RunOptions {
  /** Shown when the action succeeds. Leave it out for an action that shows its own result. */
  success?: string;
}

interface Runner {
  /** Runs an action. Resolves to `true` if it succeeded. */
  run: (action: () => Promise<unknown>, options?: RunOptions) => Promise<boolean>;
  pending: boolean;
}

/**
 * Runs a mutation from a button: one pending flag, a confirmation on success,
 * and the server's message on failure. An action never fails silently.
 */
export const useRun = (): Runner => {
  const { notify } = useToast();
  const [pending, setPending] = useState(false);

  const run = useCallback(
    async (action: () => Promise<unknown>, options: RunOptions = {}): Promise<boolean> => {
      setPending(true);
      try {
        await action();
        if (options.success) notify(options.success);
        return true;
      } catch (error) {
        notify(messageFromError(error), "problem");
        return false;
      } finally {
        setPending(false);
      }
    },
    [notify],
  );

  return { run, pending };
};
