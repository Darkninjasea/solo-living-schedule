import { APP_TIMEZONE } from './app.js';
import { getZonedParts } from './time.js';

/**
 * Wall-clock helpers. A "local date" is a calendar date string `YYYY-MM-DD` and a
 * "local time" is `HH:mm`, both in the owner's time zone (Asia/Manila). Conversions to and
 * from UTC instants go through Intl, so they stay correct for zones with daylight saving too.
 */

export type LocalDate = string;
export type LocalTime = string;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface DateParts {
  year: number;
  month: number;
  day: number;
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

export function isLocalDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function isLocalTime(value: string): boolean {
  return TIME_RE.test(value);
}

export function parseLocalDate(value: LocalDate): DateParts {
  const m = DATE_RE.exec(value);
  if (!m || !isLocalDate(value)) throw new Error(`Invalid local date: ${value}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function parseLocalTime(value: LocalTime): { hour: number; minute: number } {
  const m = TIME_RE.exec(value);
  if (!m) throw new Error(`Invalid local time: ${value}`);
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

export function formatLocalDate({ year, month, day }: DateParts): LocalDate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Pure calendar arithmetic, independent of any time zone. */
export function addDays(date: LocalDate, days: number): LocalDate {
  const { year, month, day } = parseLocalDate(date);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return formatLocalDate({
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  });
}

export function addMonths(date: LocalDate, months: number): DateParts {
  const { year, month, day } = parseLocalDate(date);
  const total = year * 12 + (month - 1) + months;
  return { year: Math.floor(total / 12), month: (total % 12) + 1, day };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 0 = Sunday … 6 = Saturday */
export function weekdayOf(date: LocalDate): number {
  const { year, month, day } = parseLocalDate(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Whole days from `a` to `b` (positive when b is later). */
export function diffDays(a: LocalDate, b: LocalDate): number {
  const pa = parseLocalDate(a);
  const pb = parseLocalDate(b);
  return Math.round(
    (Date.UTC(pb.year, pb.month - 1, pb.day) - Date.UTC(pa.year, pa.month - 1, pa.day)) /
      86_400_000,
  );
}

export function compareLocalDates(a: LocalDate, b: LocalDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** First day of the week containing `date`. `weekStartsOn`: 0 = Sunday, 1 = Monday. */
export function startOfWeek(date: LocalDate, weekStartsOn: 0 | 1 = 1): LocalDate {
  const offset = (weekdayOf(date) - weekStartsOn + 7) % 7;
  return addDays(date, -offset);
}

export function startOfMonth(date: LocalDate): LocalDate {
  const { year, month } = parseLocalDate(date);
  return formatLocalDate({ year, month, day: 1 });
}

/** Offset of `timeZone` from UTC at the given instant, in milliseconds. */
export function timeZoneOffsetMs(instant: Date, timeZone: string = APP_TIMEZONE): number {
  const p = getZonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - (instant.getTime() - instant.getUTCMilliseconds());
}

/** Converts a wall-clock date and time in `timeZone` to the UTC instant. */
export function zonedTimeToUtc(
  date: LocalDate,
  time: LocalTime = '00:00',
  timeZone: string = APP_TIMEZONE,
): Date {
  const { year, month, day } = parseLocalDate(date);
  const { hour, minute } = parseLocalTime(time);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const firstOffset = timeZoneOffsetMs(new Date(guess), timeZone);
  let result = guess - firstOffset;
  const secondOffset = timeZoneOffsetMs(new Date(result), timeZone);
  if (secondOffset !== firstOffset) result = guess - secondOffset;
  return new Date(result);
}

/** UTC instant at which the local day begins. */
export function startOfLocalDay(date: LocalDate, timeZone: string = APP_TIMEZONE): Date {
  return zonedTimeToUtc(date, '00:00', timeZone);
}

export function toLocalDate(instant: Date, timeZone: string = APP_TIMEZONE): LocalDate {
  const p = getZonedParts(instant, timeZone);
  return formatLocalDate(p);
}

export function toLocalTime(instant: Date, timeZone: string = APP_TIMEZONE): LocalTime {
  const p = getZonedParts(instant, timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** Minutes since local midnight for an instant. */
export function minutesIntoLocalDay(instant: Date, timeZone: string = APP_TIMEZONE): number {
  const p = getZonedParts(instant, timeZone);
  return p.hour * 60 + p.minute;
}

export function todayLocal(now: Date = new Date(), timeZone: string = APP_TIMEZONE): LocalDate {
  return toLocalDate(now, timeZone);
}

/** "HH:mm" → "h:mm AM/PM" */
export function formatLocalTime12(time: LocalTime): string {
  const { hour, minute } = parseLocalTime(time);
  const suffix = hour < 12 ? 'AM' : 'PM';
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}:${pad(minute)} ${suffix}`;
}
