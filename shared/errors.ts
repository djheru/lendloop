/**
 * The error shape that every Convex function throws for an expected failure.
 * The UI reads `code` to decide what to do and shows `message` to the person.
 */

export const APP_ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "INVALID_ARGUMENT",
  "LIMIT_REACHED",
  "RATE_LIMITED",
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

/**
 * A type alias, not an interface: Convex requires error data to be assignable
 * to its `Value` type, and only a type alias has the implicit index signature.
 */
export type AppErrorData = {
  code: AppErrorCode;
  message: string;
  /** The argument that failed validation, if the error belongs to one field. */
  field?: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export const isAppErrorData = (value: unknown): value is AppErrorData =>
  isRecord(value) &&
  typeof value.code === "string" &&
  (APP_ERROR_CODES as readonly string[]).includes(value.code) &&
  typeof value.message === "string";
