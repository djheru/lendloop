/**
 * The tool catalog vocabulary. The Convex schema, the Convex functions, and
 * the UI all read these lists, so a new category is a one-line change.
 */

export const TOOL_CATEGORIES = [
  "power-tools",
  "hand-tools",
  "garden",
  "kitchen",
  "camping",
  "ladders",
  "cleaning",
  "other",
] as const;

export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export const TOOL_CATEGORY_LABELS = {
  "power-tools": "Power tools",
  "hand-tools": "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  ladders: "Ladders",
  cleaning: "Cleaning",
  other: "Other",
} as const satisfies Record<ToolCategory, string>;

export const TOOL_CONDITIONS = ["like-new", "good", "well-used"] as const;

export type ToolCondition = (typeof TOOL_CONDITIONS)[number];

export const TOOL_CONDITION_LABELS = {
  "like-new": "Like new",
  good: "Good",
  "well-used": "Well used",
} as const satisfies Record<ToolCondition, string>;

export const TOOL_AVAILABILITIES = ["available", "on_loan"] as const;

export type ToolAvailability = (typeof TOOL_AVAILABILITIES)[number];

export const TOOL_NAME_MIN_LENGTH = 2;
export const TOOL_NAME_MAX_LENGTH = 60;
export const TOOL_DESCRIPTION_MAX_LENGTH = 280;

const includes = <T extends string>(list: readonly T[], value: string): value is T =>
  (list as readonly string[]).includes(value);

export const isToolCategory = (value: string): value is ToolCategory => includes(TOOL_CATEGORIES, value);

export const isToolCondition = (value: string): value is ToolCondition => includes(TOOL_CONDITIONS, value);
