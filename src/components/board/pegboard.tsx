import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

interface PegboardProps {
  children: ReactNode;
  /** A board that hangs on the page as a panel gets a screw in each corner. */
  framed?: boolean;
  className?: string;
}

const SCREW_POSITIONS = ["top-3 left-3", "top-3 right-3", "bottom-3 left-3", "bottom-3 right-3"] as const;

/** The painted pegboard that tool tags hang on. */
export const Pegboard = ({ children, framed = false, className }: PegboardProps) => (
  <div
    className={cx(
      "pegboard on-board relative text-chalk",
      framed && "rounded-[4px] px-5 py-10 sm:px-10",
      className,
    )}
  >
    {framed &&
      SCREW_POSITIONS.map((position) => (
        <span
          key={position}
          aria-hidden="true"
          className={cx("absolute h-2.5 w-2.5 rounded-full bg-board-deep ring-1 ring-chalk/25", position)}
        />
      ))}
    {children}
  </div>
);

/**
 * Two tags side by side on a phone. From tablet width up, as many as fit,
 * each wide enough for an eleven-letter word in the tag lettering.
 */
export const TAG_GRID_CLASS =
  "grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] sm:gap-x-5 sm:gap-y-9";

interface TagGridProps {
  children: ReactNode;
  /** Names the list for screen readers. */
  label: string;
}

/** The grid that tags hang in. Rows are far enough apart for the pegs to read. */
export const TagGrid = ({ children, label }: TagGridProps) => (
  <ul aria-label={label} className={TAG_GRID_CLASS}>
    {children}
  </ul>
);
