import { TOOL_CATEGORIES, TOOL_CATEGORY_LABELS } from "@shared/catalog";
import type { ToolCategory } from "@shared/catalog";
import { cx } from "@/lib/cx";

interface CategoryFilterProps {
  /** `null` shows every category. */
  value: ToolCategory | null;
  onChange: (value: ToolCategory | null) => void;
}

const OPTIONS: ReadonlyArray<{ value: ToolCategory | null; label: string }> = [
  { value: null, label: "All tools" },
  ...TOOL_CATEGORIES.map((category) => ({ value: category, label: TOOL_CATEGORY_LABELS[category] })),
];

/** One choice out of the categories, as a row of toggle buttons. */
export const CategoryFilter = ({ value, onChange }: CategoryFilterProps) => (
  <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
    {OPTIONS.map((option) => {
      const isSelected = option.value === value;
      return (
        <button
          key={option.label}
          type="button"
          aria-pressed={isSelected}
          onClick={() => onChange(option.value)}
          className={cx(
            "min-h-9 rounded-[3px] border-[1.5px] px-3 text-sm font-semibold transition-colors",
            isSelected ? "border-ink bg-ink text-surface" : "border-line text-ink hover:border-ink",
          )}
        >
          {option.label}
        </button>
      );
    })}
  </div>
);
