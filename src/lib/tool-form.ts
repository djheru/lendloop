import {
  looksLikeLink,
  TOOL_DESCRIPTION_MAX_LENGTH,
  TOOL_NAME_MAX_LENGTH,
  TOOL_NAME_MIN_LENGTH,
} from "@shared/catalog";
import type { ToolCategory, ToolCondition } from "@shared/catalog";

export interface ToolFormValues {
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}

export type ToolFormErrors = Partial<Record<keyof ToolFormValues, string>>;

export const EMPTY_TOOL: ToolFormValues = {
  name: "",
  category: "power-tools",
  condition: "good",
  description: "",
};

/**
 * Checks the listing form before it is sent, for an answer without a round
 * trip. The Convex mutation applies the same limits and has the last word.
 */
export const validateTool = (values: ToolFormValues): ToolFormErrors => {
  const errors: ToolFormErrors = {};
  const nameLength = values.name.trim().length;

  if (nameLength === 0) errors.name = "Give the tool a name.";
  else if (nameLength < TOOL_NAME_MIN_LENGTH) errors.name = `Use ${TOOL_NAME_MIN_LENGTH} characters or more.`;
  else if (nameLength > TOOL_NAME_MAX_LENGTH)
    errors.name = `Use ${TOOL_NAME_MAX_LENGTH} characters or fewer.`;
  else if (looksLikeLink(values.name)) errors.name = "A tool name cannot contain a link or an email address.";

  if (values.description.trim().length > TOOL_DESCRIPTION_MAX_LENGTH) {
    errors.description = `Use ${TOOL_DESCRIPTION_MAX_LENGTH} characters or fewer.`;
  }
  return errors;
};
