"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

export type ToastTone = "ok" | "problem";

interface Toast {
  id: number;
  tone: ToastTone;
  text: string;
}

interface ToastApi {
  /** Shows a short confirmation or a failure. It leaves after a few seconds. */
  notify: (text: string, tone?: ToastTone) => void;
}

/** A failure stays longer than a confirmation, so there is time to read it. */
export const TOAST_DURATION_MS = { ok: 4000, problem: 8000 } as const satisfies Record<ToastTone, number>;

const ToastContext = createContext<ToastApi | null>(null);

export const useToast = (): ToastApi => {
  const api = useContext(ToastContext);
  if (api === null) throw new Error("useToast must be used inside <ToastProvider>.");
  return api;
};

interface ToastProviderProps {
  children: ReactNode;
}

export const ToastProvider = ({ children }: ToastProviderProps) => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number): void => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback(
    (text: string, tone: ToastTone = "ok"): void => {
      nextId.current += 1;
      const id = nextId.current;
      setToasts((current) => [...current, { id, tone, text }]);
      setTimeout(() => dismiss(id), TOAST_DURATION_MS[tone]);
    },
    [dismiss],
  );

  const api = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* A live region that exists before the first message, so screen readers announce it. */}
      <div
        aria-live="polite"
        role="status"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            data-tone={toast.tone}
            className={cx(
              "pointer-events-auto flex max-w-md animate-rise items-center gap-3 rounded-[3px] px-4 py-3 text-[0.95rem] font-medium shadow-[0_12px_32px_-8px_rgb(8_24_19/0.45)]",
              toast.tone === "ok" ? "bg-ink text-surface" : "bg-alert text-surface",
            )}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              className="rounded-[2px] px-1 text-sm underline underline-offset-2"
            >
              Dismiss
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
