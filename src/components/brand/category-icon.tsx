import type { ReactNode } from "react";
import type { ToolCategory } from "@shared/catalog";

/**
 * One silhouette for each tool category, drawn on a 48 by 48 grid in a
 * single chunky style, like the painted shapes on a shadow board.
 * Every shape uses `currentColor`.
 */
const SILHOUETTES = {
  "power-tools": (
    <>
      <rect x="5" y="12" width="26" height="13" rx="3.5" />
      <rect x="31" y="14.5" width="6" height="8" rx="1" />
      <rect x="37" y="17.25" width="8" height="2.5" rx="1.25" />
      <path d="M11 24h10l-2.2 13H9.2z" />
      <rect x="6.5" y="36" width="16" height="6" rx="2" />
    </>
  ),
  "hand-tools": (
    <g transform="rotate(40 24 24)">
      {/* An open-end wrench: a ring with a gap for the jaw, and the handle. */}
      <circle
        cx="24"
        cy="11.5"
        r="6.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="6.5"
        strokeDasharray="32.4 10"
        strokeDashoffset="-36.8"
      />
      <rect x="20" y="16" width="8" height="29" rx="4" />
    </g>
  ),
  garden: (
    <>
      <rect x="16" y="4" width="16" height="5" rx="2.5" />
      <rect x="22" y="7" width="4" height="18" />
      <path d="M13 24h22v6c0 8-5 12.5-11 14.5C18 42.5 13 38 13 30z" />
    </>
  ),
  kitchen: (
    <>
      <rect x="20.5" y="6" width="7" height="6" rx="2.5" />
      <rect x="8" y="11" width="32" height="5.5" rx="2.5" />
      <path d="M10.5 19h27v16a6 6 0 0 1-6 6h-15a6 6 0 0 1-6-6z" />
      <rect x="3" y="22" width="6.5" height="5" rx="2" />
      <rect x="38.5" y="22" width="6.5" height="5" rx="2" />
    </>
  ),
  camping: <path fillRule="evenodd" d="M24 6 45 41H3zm0 17-7 18h14z" />,
  ladders: (
    <>
      <rect x="11" y="4" width="5" height="40" rx="2.5" />
      <rect x="32" y="4" width="5" height="40" rx="2.5" />
      <rect x="14" y="10" width="20" height="4" />
      <rect x="14" y="19.5" width="20" height="4" />
      <rect x="14" y="29" width="20" height="4" />
      <rect x="14" y="38.5" width="20" height="4" />
    </>
  ),
  cleaning: (
    <>
      <path
        d="M12.5 19.5C14 8 34 8 35.5 19.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path d="M8.5 18.5h31L36 41.5a3 3 0 0 1-3 2.5H15a3 3 0 0 1-3-2.5z" />
    </>
  ),
  other: (
    <>
      <path
        d="M17.5 17v-5a3.5 3.5 0 0 1 3.5-3.5h6a3.5 3.5 0 0 1 3.5 3.5v5"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
      />
      <path
        fillRule="evenodd"
        d="M8 16h32a3 3 0 0 1 3 3v19a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V19a3 3 0 0 1 3-3zm12.5 8.5v5h7v-5z"
      />
    </>
  ),
} as const satisfies Record<ToolCategory, ReactNode>;

interface CategoryIconProps {
  category: ToolCategory;
  className?: string;
}

/** Decorative: the category is always written next to the icon. */
export const CategoryIcon = ({ category, className }: CategoryIconProps) => (
  <svg
    viewBox="0 0 48 48"
    fill="currentColor"
    className={className}
    aria-hidden="true"
    data-category={category}
  >
    {SILHOUETTES[category]}
  </svg>
);
