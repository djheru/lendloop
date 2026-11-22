import { literals } from "convex-helpers/validators";
import { TOOL_AVAILABILITIES, TOOL_CATEGORIES, TOOL_CONDITIONS } from "../shared/catalog";
import { LOAN_STATUSES } from "../shared/loans";
import {
  NOTIFICATION_KINDS,
  NOTIFICATION_STATUSES,
  NOTIFICATION_TEMPLATES,
  REPORTABLE_STATUSES,
} from "../shared/notifications";

/**
 * Validators for the fixed vocabularies. They come from the `shared/` lists,
 * so the schema, the function arguments, and the UI cannot drift apart.
 */

export const USER_ROLES = ["user", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const userRoleValidator = literals(...USER_ROLES);
export const toolCategoryValidator = literals(...TOOL_CATEGORIES);
export const toolConditionValidator = literals(...TOOL_CONDITIONS);
export const toolAvailabilityValidator = literals(...TOOL_AVAILABILITIES);
export const loanStatusValidator = literals(...LOAN_STATUSES);
export const notificationKindValidator = literals(...NOTIFICATION_KINDS);
export const notificationTemplateValidator = literals(...NOTIFICATION_TEMPLATES);
export const notificationStatusValidator = literals(...NOTIFICATION_STATUSES);
export const reportableStatusValidator = literals(...REPORTABLE_STATUSES);
