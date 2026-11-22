import type { ToolCategory } from "@shared/catalog";
import { TAG_GRID_CLASS, TagGrid } from "./pegboard";
import { ToolTag } from "./tool-tag";

export interface AvailableTool {
  name: string;
  category: ToolCategory;
}

interface AvailableBoardProps {
  /** `undefined` while the list loads. */
  tools: readonly AvailableTool[] | undefined;
}

const SKELETON_TAGS = 6;

const countLabel = (count: number): string =>
  count === 1 ? "1 tool is free to borrow" : `${count} tools are free to borrow`;

/**
 * The public list of available tools: the name and the category of each one.
 * The query behind it returns nothing else.
 */
export const AvailableBoard = ({ tools }: AvailableBoardProps) => (
  <section aria-labelledby="board-heading">
    <div className="mb-10 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
      <h2 id="board-heading" className="font-display text-5xl leading-none font-extrabold uppercase">
        On the board today
      </h2>
      <p className="text-chalk/85" aria-live="polite">
        {tools === undefined
          ? "Checking the board"
          : tools.length === 0
            ? "Nothing is hanging yet"
            : countLabel(tools.length)}
      </p>
    </div>

    {tools === undefined && (
      <ul aria-hidden="true" className={TAG_GRID_CLASS}>
        {Array.from({ length: SKELETON_TAGS }, (_, index) => (
          <li key={index} className="tag-shape tag-shadow relative min-h-[12.25rem] opacity-60" />
        ))}
      </ul>
    )}

    {tools?.length === 0 && (
      <p className="max-w-prose text-lg text-chalk/85">
        The board is empty. Sign in and hang up the first tool your neighbors can borrow.
      </p>
    )}

    {tools !== undefined && tools.length > 0 && (
      <TagGrid label="Tools that are free to borrow">
        {tools.map((tool, index) => (
          <ToolTag
            key={`${tool.name}-${index}`}
            name={tool.name}
            category={tool.category}
            enterIndex={index}
          />
        ))}
      </TagGrid>
    )}
  </section>
);
