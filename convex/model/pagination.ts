import type { PaginationOptions, PaginationResult } from "convex/server";
import { appError } from "./errors";

/** The largest page that a caller can ask for. The app asks for 25 or fewer. */
export const MAX_PAGE_SIZE = 100;

/**
 * The most rows that one response can hold. It is more than `MAX_PAGE_SIZE`
 * for a reason: a page that a person keeps open grows when rows arrive, and
 * the Convex client splits it only after it doubled.
 */
export const MAX_PAGE_ROWS = 2 * MAX_PAGE_SIZE;

/**
 * The page size is an argument, so a caller chooses it. Without this check, a
 * program with a valid session could ask for one page of 10,000 rows.
 */
export const requireBoundedPage = ({ numItems }: PaginationOptions): void => {
  if (!Number.isInteger(numItems) || numItems < 1 || numItems > MAX_PAGE_SIZE) {
    throw appError(
      "INVALID_ARGUMENT",
      `Ask for 1 to ${MAX_PAGE_SIZE} rows on a page.`,
      "paginationOpts.numItems",
    );
  }
};

/**
 * `numItems` is not the only way to choose a page size. A caller can also
 * name the end of a page with `endCursor`, and Convex then reads up to that
 * point, whatever `numItems` says. The Convex client needs `endCursor` to
 * split a page, so the server cannot refuse it. This check refuses the
 * result when it is larger than any page that the client makes.
 *
 * The read has happened by then. Convex's own limit on what one query reads
 * is the bound on that work.
 */
export const requireBoundedResult = <Row>(result: PaginationResult<Row>): PaginationResult<Row> => {
  if (result.page.length > MAX_PAGE_ROWS) {
    throw appError("LIMIT_REACHED", "This page holds too many rows. Open the list again.");
  }
  return result;
};
