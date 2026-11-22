import { ConvexError } from "convex/values";
import type { AppErrorCode, AppErrorData } from "../../shared/errors";

/**
 * Builds the error for an expected failure. A `ConvexError` reaches the client
 * with its data. Any other error reaches the client as "Server Error" with no
 * detail, which is correct for a bug.
 */
export const appError = (code: AppErrorCode, message: string, field?: string): ConvexError<AppErrorData> =>
  new ConvexError<AppErrorData>(field === undefined ? { code, message } : { code, message, field });
