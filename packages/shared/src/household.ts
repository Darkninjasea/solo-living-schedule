/**
 * Household chores (Phase 4): categories, recurring schedules and their due dates, shared by
 * the server, the web client and the Claude edition.
 */
import {
  addDays,
  addMonths,
  daysInMonth,
  diffDays,
  formatLocalDate,
  parseLocalDate,
  startOfWeek,
  weekdayOf,
  type LocalDate,
} from './local-date.js';

export const CHORE_CATEGORIES = [
  { slug: 'cleaning', name: 'Cleaning' },
  { slug: 'laundry', name: 'Laundry' },
  { slug: 'kitchen', name: 'Kitchen' },
  { slug: 'maintenance', name: 'Maintenance' },
  { slug: 'utilities', name: 'Utilities' },
  { slug: 'shopping', name: 'Shopping' },
  { slug: 'other', name: 'Other' },
] as const;
export type ChoreCategory = (typeof CHORE_CATEGORIES)[number]['slug'];
export const CHORE_CATEGORY_SLUGS = CHORE_CATEGORIES.map((c) => c.slug) as [
  ChoreCategory,
  ...ChoreCategory[],
];
export const choreCategoryName = (slug: string): string =>
  CHORE_CATEGORIES.find((c) => c.slug === slug)?.name ?? 'Other';

export const CHORE_FREQUENCIES = ['ONCE', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;
export type ChoreFrequency = (typeof CHORE_FREQUENCIES)[number];

export interface ChoreSchedule {
  frequency: ChoreFrequency;
  /** Every N days, weeks or months (1–12). */
  every: number;
  /** WEEKLY: 0 = Sunday … 6 = Saturday. */
  weekdays: number[];
  /** MONTHLY: 1–31; months that are shorter use their last day. */
  dayOfMonth: number | null;
  /** First day it can be due. ONCE: the day it's due. */
  startDate: LocalDate;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Due dates of a chore between `from` and `to`, inclusive, in order. */
export function choreDueDates(s: ChoreSchedule, from: LocalDate, to: LocalDate): LocalDate[] {
  const start = from > s.startDate ? from : s.startDate;
  if (start > to) return [];
  const every = Math.max(1, Math.floor(s.every || 1));
  const result: LocalDate[] = [];
  switch (s.frequency) {
    case 'ONCE':
      return s.startDate >= from && s.startDate <= to ? [s.startDate] : [];
    case 'DAILY': {
      const offset = diffDays(s.startDate, start);
      let d = addDays(start, (every - (offset % every)) % every);
      while (d <= to) {
        result.push(d);
        d = addDays(d, every);
      }
      return result;
    }
    case 'WEEKLY': {
      const days = s.weekdays.length > 0 ? s.weekdays : [weekdayOf(s.startDate)];
      const anchor = startOfWeek(s.startDate, 1);
      for (let d = start; d <= to; d = addDays(d, 1)) {
        const week = Math.floor(diffDays(anchor, d) / 7);
        if (week % every === 0 && days.includes(weekdayOf(d))) result.push(d);
      }
      return result;
    }
    case 'MONTHLY': {
      const day = s.dayOfMonth ?? parseLocalDate(s.startDate).day;
      const first = parseLocalDate(s.startDate);
      for (let k = 0; ; k += every) {
        const { year, month } = addMonths(formatLocalDate({ ...first, day: 1 }), k);
        const due = formatLocalDate({ year, month, day: Math.min(day, daysInMonth(year, month)) });
        if (due > to) return result;
        if (due >= start) result.push(due);
      }
    }
  }
}

/** The next due date on or after `date`, looking up to a year ahead. */
export function nextChoreDue(s: ChoreSchedule, date: LocalDate): LocalDate | null {
  return choreDueDates(s, date, addDays(date, 366))[0] ?? null;
}

/** The most recent due date before `date`, looking up to a year back. */
export function previousChoreDue(s: ChoreSchedule, date: LocalDate): LocalDate | null {
  return choreDueDates(s, addDays(date, -366), addDays(date, -1)).at(-1) ?? null;
}

const ordinal = (n: number) => {
  const r = n % 100;
  if (r >= 11 && r <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};

export function describeChoreSchedule(s: ChoreSchedule): string {
  const n = Math.max(1, s.every);
  switch (s.frequency) {
    case 'ONCE':
      return 'Once';
    case 'DAILY':
      return n === 1 ? 'Every day' : `Every ${n} days`;
    case 'WEEKLY': {
      const days = [...(s.weekdays.length ? s.weekdays : [weekdayOf(s.startDate)])].sort(
        (a, b) => ((a + 6) % 7) - ((b + 6) % 7),
      );
      if (n === 1 && days.length === 7) return 'Every day';
      const names = days.map((d) => DAY_NAMES[d]);
      const list =
        names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
      return `${n === 1 ? 'Every' : `Every ${n} weeks on`} ${list}`;
    }
    case 'MONTHLY': {
      const day = s.dayOfMonth ?? parseLocalDate(s.startDate).day;
      return `${n === 1 ? 'Monthly' : `Every ${n} months`} on the ${ordinal(day)}`;
    }
  }
}

/**
 * The most recent past due date that wasn't done, or null. Daily chores are never overdue:
 * a missed day is simply missed, so they don't pile up.
 */
export function choreOverdueSince(
  s: ChoreSchedule,
  today: LocalDate,
  isDone: (date: LocalDate) => boolean,
): LocalDate | null {
  if (s.frequency === 'DAILY') return null;
  const previous = previousChoreDue(s, today);
  return previous && !isDone(previous) ? previous : null;
}

/** How far ahead a due date can be ticked off early (a chore done the day before it's due). */
export const CHORE_EARLY_DAYS = 6;

// ── V2: the shared household checklist ──────────────────────────────────────

/** Who does a chore: either person, one of them, or taking turns (owner first). */
export const CHORE_ASSIGNMENTS = ['ANYONE', 'OWNER', 'PARTNER', 'TAKE_TURNS'] as const;
export type ChoreAssignment = (typeof CHORE_ASSIGNMENTS)[number];
/** Whose it is on one due date. */
export type ChoreTurn = 'ANYONE' | 'OWNER' | 'PARTNER';

/** Taking turns goes by due date: the first is the owner's, the next the partner's, and so on. */
export function choreTurn(
  assignment: ChoreAssignment,
  schedule: ChoreSchedule,
  date: LocalDate,
): ChoreTurn {
  if (assignment !== 'TAKE_TURNS') return assignment;
  const index = choreDueDates(schedule, schedule.startDate, date).length - 1;
  return index % 2 === 0 ? 'OWNER' : 'PARTNER';
}

/** The specification's shared household checklist, as ready-made chores. */
export const HOUSEHOLD_CHECKLIST: ReadonlyArray<{
  title: string;
  category: ChoreCategory;
  frequency: ChoreFrequency;
  weekdays?: number[];
  dayOfMonth?: number;
}> = [
  { title: 'Clean bedroom', category: 'cleaning', frequency: 'WEEKLY', weekdays: [6] },
  { title: 'Wash dishes', category: 'kitchen', frequency: 'DAILY' },
  { title: 'Purchase groceries', category: 'shopping', frequency: 'WEEKLY', weekdays: [0] },
  { title: 'Prepare dinner', category: 'kitchen', frequency: 'DAILY' },
  { title: 'Pay electricity bill', category: 'utilities', frequency: 'MONTHLY', dayOfMonth: 10 },
  { title: 'Organize study materials', category: 'other', frequency: 'WEEKLY', weekdays: [0] },
];
