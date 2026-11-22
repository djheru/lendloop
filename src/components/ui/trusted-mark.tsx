import { cx } from "@/lib/cx";

interface TrustedMarkProps {
  className?: string;
}

/** The mark that an admin gives to a lender. It always comes with its words. */
export const TrustedMark = ({ className }: TrustedMarkProps) => (
  <span className={cx("inline-flex items-center gap-1 font-semibold whitespace-nowrap", className)}>
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
      <circle cx="8" cy="8" r="8" fill="var(--color-signal)" />
      <path
        d="m4.4 8.3 2.4 2.4 4.8-5"
        fill="none"
        stroke="var(--color-ink)"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
    Trusted lender
  </span>
);
