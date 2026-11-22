import type { CSSProperties, ReactNode } from "react";
import { TOOL_CATEGORY_LABELS } from "@shared/catalog";
import type { ToolCategory } from "@shared/catalog";
import { CategoryIcon } from "@/components/brand/category-icon";
import { cx } from "@/lib/cx";
import { tiltFor } from "@/lib/tilt";

/** The delay between two tags of the entrance, and the last tag that still waits. */
const ENTER_STEP_MS = 45;
const ENTER_MAX_STEPS = 16;

interface ToolTagProps {
  name: string;
  category: ToolCategory;
  /**
   * `hanging`: the tool is on the board, a paper tag.
   * `away`: the tool is on loan, and only its painted outline is left.
   */
  state?: "hanging" | "away";
  /** More lines under the category, such as the owner or the return date. */
  children?: ReactNode;
  /** Makes the tag a button. */
  onSelect?: () => void;
  /** The position in the list. When set, the tag swings onto its peg as the page loads. */
  enterIndex?: number;
}

type TagStyle = CSSProperties & { "--tilt": string };

/** One tool on the pegboard. */
export const ToolTag = ({
  name,
  category,
  state = "hanging",
  children,
  onSelect,
  enterIndex,
}: ToolTagProps) => {
  const isHanging = state === "hanging";
  const style: TagStyle = {
    "--tilt": `${tiltFor(name)}deg`,
    rotate: "var(--tilt)",
    animationDelay:
      enterIndex === undefined ? undefined : `${Math.min(enterIndex, ENTER_MAX_STEPS) * ENTER_STEP_MS}ms`,
  };
  const frameClass = cx(
    "group relative block h-full w-full origin-top text-left",
    isHanging && "tag-lift",
    enterIndex !== undefined && "animate-hang",
    onSelect && "cursor-pointer transition-[translate] duration-150 hover:-translate-y-0.5",
  );

  const body = (
    <>
      <span aria-hidden="true" className="peg absolute top-2.5 left-1/2 z-10 -translate-x-1/2" />
      <span
        className={cx(
          "tag-shape relative flex h-full min-h-[11.5rem] flex-col px-3.5 pt-10 pb-4 sm:min-h-[12.25rem] sm:px-4",
          isHanging ? "bg-surface text-ink" : "tag-shadow text-chalk",
        )}
      >
        <span className="relative flex grow flex-col">
          <CategoryIcon
            category={category}
            className={cx("h-13 w-13", isHanging ? "text-board" : "text-chalk/55")}
          />
          <span className="mt-3 line-clamp-3 font-display text-[1.4rem] leading-[0.95] font-bold wrap-anywhere hyphens-auto uppercase sm:text-[1.6rem]">
            {name}
          </span>
          <span className={cx("mt-1.5 text-[0.8125rem]", isHanging ? "text-muted" : "text-chalk/75")}>
            {TOOL_CATEGORY_LABELS[category]}
          </span>
          {children && (
            <span className="mt-auto flex flex-col gap-0.5 pt-3 text-[0.8125rem]">{children}</span>
          )}
        </span>
      </span>
    </>
  );

  return (
    <li data-state={state} className="h-full">
      {onSelect ? (
        <button type="button" onClick={onSelect} className={frameClass} style={style}>
          {body}
        </button>
      ) : (
        <div className={frameClass} style={style}>
          {body}
        </div>
      )}
    </li>
  );
};
