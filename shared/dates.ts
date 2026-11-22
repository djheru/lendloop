/**
 * Calendar dates without a time zone, written as `YYYY-MM-DD`.
 *
 * A loan runs from one calendar day to another, so the app stores dates, not
 * instants. Two ISO dates compare correctly as plain strings.
 */

/** A string that `parseIsoDate` has validated. */
export type IsoDate = string & { readonly __brand: "IsoDate" };

export interface DateRange {
  startDate: string;
  endDate: string;
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

const toUtcMs = (date: IsoDate): number => Date.parse(`${date}T00:00:00.000Z`);

/** The UTC calendar date of an instant. */
export const toIsoDate = (epochMs: number): IsoDate =>
  new Date(epochMs).toISOString().slice(0, 10) as IsoDate;

/** Returns the date if `value` is a real calendar date, otherwise `null`. */
export const parseIsoDate = (value: string): IsoDate | null => {
  if (!ISO_DATE_PATTERN.test(value)) return null;
  const epochMs = Date.parse(`${value}T00:00:00.000Z`);
  if (Number.isNaN(epochMs)) return null;
  // Some engines roll 2026-02-31 over to March. The round trip rejects it.
  return toIsoDate(epochMs) === value ? (value as IsoDate) : null;
};

export const addDays = (date: IsoDate, days: number): IsoDate => toIsoDate(toUtcMs(date) + days * MS_PER_DAY);

/** Whole days from `from` to `to`. Negative if `to` is before `from`. */
export const daysBetween = (from: IsoDate, to: IsoDate): number =>
  Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);

/** True if the two inclusive ranges share one day or more. */
export const rangesOverlap = (a: DateRange, b: DateRange): boolean =>
  a.startDate <= b.endDate && b.startDate <= a.endDate;
