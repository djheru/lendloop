import { daysBetween, parseIsoDate } from "@shared/dates";
import type { IsoDate } from "@shared/dates";

/**
 * Date text for the UI. Loan dates are calendar dates without a time zone,
 * so they are formatted in UTC to show the same day everywhere.
 */

const LOCALE = "en-US";
const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const DAYS_BEFORE_ABSOLUTE = 30;

const dayFormat = new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric", timeZone: "UTC" });
const dayWithYearFormat = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const weekdayFormat = new Intl.DateTimeFormat(LOCALE, {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const instantFormat = new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric", year: "numeric" });
const relativeFormat = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });

const two = (value: number): string => String(value).padStart(2, "0");

const toDate = (date: string): Date => new Date(`${date}T00:00:00.000Z`);

/** The calendar date on the device of the person who uses the app. */
export const todayLocal = (now: Date = new Date()): IsoDate =>
  `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}` as IsoDate;

/**
 * A value that is not a calendar date is shown as it is. One bad row must
 * never take a whole page down.
 */
const formatWith = (format: Intl.DateTimeFormat, date: string): string =>
  parseIsoDate(date) === null ? date : format.format(toDate(date));

/** `Jun 12` */
export const formatDay = (date: string): string => formatWith(dayFormat, date);

/** `Fri, Jun 12` */
export const formatWeekday = (date: string): string => formatWith(weekdayFormat, date);

/** `Jun 12`, `Jun 12 – 14`, `Jun 28 – Jul 2`, or `Dec 30, 2026 – Jan 2, 2027`. */
export const formatRange = (startDate: string, endDate: string): string => {
  if (startDate === endDate) return formatDay(startDate);
  if (parseIsoDate(startDate) === null || parseIsoDate(endDate) === null) {
    return `${formatDay(startDate)} – ${formatDay(endDate)}`;
  }

  const [start, end] = [toDate(startDate), toDate(endDate)];
  if (start.getUTCFullYear() !== end.getUTCFullYear()) {
    return `${dayWithYearFormat.format(start)} – ${dayWithYearFormat.format(end)}`;
  }
  if (start.getUTCMonth() === end.getUTCMonth()) return `${dayFormat.format(start)} – ${end.getUTCDate()}`;
  return `${dayFormat.format(start)} – ${dayFormat.format(end)}`;
};

/** `1 day`, `3 days` */
export const countDays = (days: number): string => `${days} ${days === 1 ? "day" : "days"}`;

/** How long ago something happened: `just now`, `5 minutes ago`, `yesterday`, `Jun 2, 2026`. */
export const formatRelative = (at: number, now: number): string => {
  const minutes = Math.floor((now - at) / MS_PER_MINUTE);
  if (minutes < 1) return "just now";
  if (minutes < MINUTES_PER_HOUR) return relativeFormat.format(-minutes, "minute");

  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  if (hours < HOURS_PER_DAY) return relativeFormat.format(-hours, "hour");

  const days = Math.floor(hours / HOURS_PER_DAY);
  if (days < DAYS_BEFORE_ABSOLUTE) return relativeFormat.format(-days, "day");
  return instantFormat.format(new Date(at));
};

export type DueTone = "calm" | "soon" | "late";

export interface DueLabel {
  text: string;
  tone: DueTone;
}

/** When an approved loan is due back, in words: `Due in 3 days`, `Due today`, `2 days overdue`. */
export const describeDue = (endDate: string, today: string): DueLabel => {
  const [end, now] = [parseIsoDate(endDate), parseIsoDate(today)];
  if (end === null || now === null) return { text: `Due ${endDate}`, tone: "calm" };

  const daysLeft = daysBetween(now, end);
  if (daysLeft < 0) return { text: `${countDays(-daysLeft)} overdue`, tone: "late" };
  if (daysLeft === 0) return { text: "Due today", tone: "soon" };
  if (daysLeft === 1) return { text: "Due tomorrow", tone: "soon" };
  return { text: `Due in ${countDays(daysLeft)}`, tone: "calm" };
};
