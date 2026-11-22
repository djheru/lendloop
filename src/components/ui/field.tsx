import type { ComponentProps, ReactNode } from "react";
import { cx } from "@/lib/cx";

export const CONTROL_CLASS =
  "w-full rounded-[3px] border-[1.5px] border-line bg-white px-3.5 py-2.5 text-ink placeholder:text-muted " +
  "hover:border-muted focus:border-ink aria-invalid:border-alert";

interface FieldProps {
  /** The `id` of the control inside. */
  id: string;
  label: string;
  /** Help text under the label. */
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}

export const hintId = (id: string): string => `${id}-hint`;
export const errorId = (id: string): string => `${id}-error`;

/** The `aria` attributes that connect a control to its hint and its error. */
export const describedBy = (
  id: string,
  hint?: string,
  error?: string,
): Pick<ComponentProps<"input">, "aria-describedby" | "aria-invalid"> => ({
  "aria-describedby": cx(hint && hintId(id), error && errorId(id)) || undefined,
  "aria-invalid": error ? true : undefined,
});

/** A label, an optional hint, a control, and the error of that control. */
export const Field = ({ id, label, hint, error, children, className }: FieldProps) => (
  <div className={cx("flex flex-col gap-1.5", className)}>
    <label htmlFor={id} className="text-sm font-semibold">
      {label}
    </label>
    {hint && (
      <p id={hintId(id)} className="-mt-1 text-sm text-muted">
        {hint}
      </p>
    )}
    {children}
    {/* role="alert" announces the error when it appears. Focus can stay where it is. */}
    {error && (
      <p id={errorId(id)} role="alert" className="text-sm font-medium text-alert">
        {error}
      </p>
    )}
  </div>
);
