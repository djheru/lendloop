import type { ComponentProps } from "react";
import { cx } from "@/lib/cx";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";
export type ButtonSize = "md" | "sm";

const BASE =
  "inline-flex items-center justify-center gap-2 rounded-[3px] font-semibold whitespace-nowrap select-none " +
  "transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-55";

const VARIANTS = {
  primary: "bg-signal text-ink hover:bg-signal-deep",
  secondary: "border-[1.5px] border-ink text-ink hover:bg-ink hover:text-surface",
  quiet: "text-ink underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink",
  danger: "border-[1.5px] border-alert text-alert hover:bg-alert hover:text-surface",
} as const satisfies Record<ButtonVariant, string>;

const SIZES = {
  md: "min-h-11 px-5 text-[0.95rem]",
  sm: "min-h-9 px-3.5 text-sm",
} as const satisfies Record<ButtonSize, string>;

/** The class names of a button, for a link that must look like one. */
export const buttonClass = (
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  className?: string,
): string => cx(BASE, VARIANTS[variant], variant === "quiet" ? "min-h-9 text-sm" : SIZES[size], className);

interface ButtonProps extends ComponentProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** True while the action of the button runs. The button cannot be pressed again. */
  pending?: boolean;
}

export const Button = ({
  variant = "primary",
  size = "md",
  pending = false,
  type = "button",
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) => (
  <button
    type={type}
    className={buttonClass(variant, size, className)}
    disabled={disabled || pending}
    aria-busy={pending || undefined}
    {...rest}
  >
    {children}
  </button>
);
