"use client";

import { useEffect, useId, useRef } from "react";
import type { MouseEvent, ReactNode } from "react";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** One line under the title. */
  description?: ReactNode;
  children: ReactNode;
}

/**
 * A modal on the native `<dialog>` element. The browser supplies the focus
 * trap, the Escape key, and the inert page behind it.
 */
export const Dialog = ({ open, onClose, title, description, children }: DialogProps) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    /* v8 ignore next -- React sets the ref before it runs an effect, so this guard is for the type only. */
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // A click on the backdrop lands on the dialog element itself.
  const closeOnBackdrop = (event: MouseEvent<HTMLDialogElement>): void => {
    if (event.target === ref.current) onClose();
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={closeOnBackdrop}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-[4px] bg-surface p-0 text-ink shadow-[0_24px_60px_-12px_rgb(8_24_19/0.5)] backdrop:bg-board-deep/70 open:animate-rise"
    >
      {open && (
        <div className="p-6 sm:p-8">
          <div className="mb-6 flex items-start justify-between gap-6">
            <div>
              <h2 id={titleId} className="font-display text-4xl leading-none font-extrabold uppercase">
                {title}
              </h2>
              {description && (
                <p id={descriptionId} className="mt-2 text-muted">
                  {description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mt-1 -mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-[3px] text-muted hover:bg-paper hover:text-ink"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
                <path
                  d="M5 5l14 14M19 5 5 19"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
};
