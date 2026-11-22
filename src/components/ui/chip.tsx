import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

export type ChipTone = "waiting" | "active" | "late" | "done" | "stopped";

const TONES = {
  waiting: "bg-signal/25 text-ink",
  active: "bg-board text-chalk",
  late: "bg-alert text-surface",
  done: "bg-line/60 text-ink",
  stopped: "bg-transparent text-muted ring-1 ring-line ring-inset",
} as const satisfies Record<ChipTone, string>;

interface ChipProps {
  tone: ChipTone;
  children: ReactNode;
}

/** The state of a loan in one or two words. The words carry the meaning, not the colour. */
export const Chip = ({ tone, children }: ChipProps) => (
  <span
    data-tone={tone}
    className={cx(
      "inline-flex h-6 items-center rounded-[3px] px-2 text-[0.8125rem] font-semibold whitespace-nowrap",
      TONES[tone],
    )}
  >
    {children}
  </span>
);
