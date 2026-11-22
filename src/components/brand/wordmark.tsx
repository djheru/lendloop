import { cx } from "@/lib/cx";

interface WordmarkProps {
  /** `board` for the green pegboard, `paper` for a light background. */
  tone?: "board" | "paper";
  className?: string;
}

/**
 * The LendLoop mark: a yellow loop that closes on itself, and the name.
 * The loop is the peg colour, so the mark belongs to the board.
 */
export const Wordmark = ({ tone = "paper", className }: WordmarkProps) => (
  <span
    className={cx(
      "inline-flex items-center gap-2 font-display text-[1.75rem] leading-none font-extrabold tracking-tight uppercase",
      tone === "board" ? "text-chalk" : "text-ink",
      className,
    )}
  >
    <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0" aria-hidden="true">
      <path
        d="M16 5a11 11 0 1 0 10.4 7.4"
        fill="none"
        stroke="var(--color-signal)"
        strokeWidth="5"
        strokeLinecap="butt"
      />
      <path d="M19.5 9.6 29 6.4l-1.2 10z" fill="var(--color-signal)" />
    </svg>
    LendLoop
  </span>
);
