import { ConvexError } from "convex/values";
import { isAppErrorData } from "@shared/errors";
import type { AppErrorData } from "@shared/errors";

export const FALLBACK_ERROR_MESSAGE = "That did not work. Check your connection and try again.";

/** The expected failure inside an error from a Convex call, if there is one. */
export const appErrorFrom = (error: unknown): AppErrorData | null =>
  error instanceof ConvexError && isAppErrorData(error.data) ? error.data : null;

/**
 * The text to show a person. An expected failure carries its own message.
 * Anything else is a bug or an outage, and its detail stays out of the UI.
 */
export const messageFromError = (error: unknown): string =>
  appErrorFrom(error)?.message ?? FALLBACK_ERROR_MESSAGE;
