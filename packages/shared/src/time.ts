import { APP_LOCALE, APP_TIMEZONE } from './app.js';

/**
 * Time helpers. Timestamps are stored and transported in UTC (ISO 8601) and
 * presented in the owner's timezone (Asia/Manila by specification).
 * They rely only on Intl, so the device's own timezone never leaks into results.
 */

export interface ZonedParts {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number; // 0–23
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday … 6 = Saturday
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = partsFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
    });
    partsFormatterCache.set(timeZone, fmt);
  }
  return fmt;
}

export function getZonedParts(date: Date, timeZone: string = APP_TIMEZONE): ZonedParts {
  const parts = partsFormatter(timeZone).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: WEEKDAYS.indexOf(get('weekday')),
  };
}

export type DayPeriod = 'morning' | 'afternoon' | 'evening' | 'night';

/** 05:00–11:59 morning, 12:00–17:59 afternoon, 18:00–21:59 evening, otherwise night. */
export function getDayPeriod(date: Date, timeZone: string = APP_TIMEZONE): DayPeriod {
  const { hour } = getZonedParts(date, timeZone);
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 22) return 'evening';
  return 'night';
}

export function getGreeting(date: Date, timeZone: string = APP_TIMEZONE): string {
  const period = getDayPeriod(date, timeZone);
  switch (period) {
    case 'morning':
      return 'Good morning';
    case 'afternoon':
      return 'Good afternoon';
    case 'evening':
      return 'Good evening';
    case 'night':
      return 'Good night';
  }
}

/** e.g. "Monday, 14 December 2026" */
export function formatLongDate(
  date: Date,
  timeZone: string = APP_TIMEZONE,
  locale: string = APP_LOCALE,
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/** e.g. "1:44 PM" (or "1:44:05 PM" with seconds) */
export function formatTime(
  date: Date,
  options: { timeZone?: string; locale?: string; seconds?: boolean } = {},
): string {
  const { timeZone = APP_TIMEZONE, locale = APP_LOCALE, seconds = false } = options;
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    hour12: true,
  }).format(date);
}

/** e.g. "14 Dec 2026, 1:44 PM" */
export function formatDateTime(
  date: Date,
  timeZone: string = APP_TIMEZONE,
  locale: string = APP_LOCALE,
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

/** Short human description of how long ago a timestamp was, e.g. "5 min ago". */
export function formatRelative(date: Date, now: Date = new Date()): string {
  const diffMs = now.getTime() - date.getTime();
  const abs = Math.abs(diffMs);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const suffix = diffMs >= 0 ? 'ago' : 'from now';
  if (abs < minute) return diffMs >= 0 ? 'just now' : 'in a moment';
  if (abs < hour) return `${Math.floor(abs / minute)} min ${suffix}`;
  if (abs < day) {
    const h = Math.floor(abs / hour);
    return `${h} hr${h === 1 ? '' : 's'} ${suffix}`;
  }
  const d = Math.floor(abs / day);
  return `${d} day${d === 1 ? '' : 's'} ${suffix}`;
}

/** Returns true if the string is a valid IANA timezone identifier. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}
