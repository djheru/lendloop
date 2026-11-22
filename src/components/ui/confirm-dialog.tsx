"use client";

import type { ReactNode } from "react";
import { Button } from "./button";
import { Dialog } from "./dialog";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** What happens if the person confirms. */
  children: ReactNode;
  /** The label says what the button does, for example "Delete listing". */
  confirmLabel: string;
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks one time before an action that cannot be undone. */
export const ConfirmDialog = ({
  open,
  title,
  children,
  confirmLabel,
  pending = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) => (
  <Dialog open={open} onClose={onCancel} title={title}>
    <div className="max-w-prose text-[1.0625rem]">{children}</div>
    <div className="mt-8 flex flex-wrap justify-end gap-3">
      <Button variant="secondary" onClick={onCancel}>
        Keep it
      </Button>
      <Button variant="danger" onClick={onConfirm} pending={pending}>
        {confirmLabel}
      </Button>
    </div>
  </Dialog>
);
