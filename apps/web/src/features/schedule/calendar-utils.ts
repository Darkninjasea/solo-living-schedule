import type { CSSProperties } from 'react';
import {
  APP_TIMEZONE,
  addDays,
  addMonths,
  diffDays,
  formatLocalDate,
  minutesIntoLocalDay,
  parseLocalDate,
  startOfLocalDay,
  startOfMonth,
  startOfWeek,
  toLocalDate,
  toLocalTime,
  zonedTimeToUtc,
  type OccurrenceDTO,
} from '@sls/shared';

export type CalendarView = 'day' | 'week' | 'month' | 'agenda';

/** V2: the agenda lists this many days from the chosen date. */
export const AGENDA_DAYS = 14;

export interface ViewRange {
  start: string;
  /** Exclusive */
  end: string;
  days: string[];
}

export function viewRange(view: CalendarView, date: string, weekStartsOn: 0 | 1): ViewRange {
  let start: string;
  let length: number;
  if (view === 'day') {
    start = date;
    length = 1;
  } else if (view === 'agenda') {
    start = date;
    length = AGENDA_DAYS;
  } else if (view === 'week') {
    start = startOfWeek(date, weekStartsOn);
    length = 7;
  } else {
    start = startOfWeek(startOfMonth(date), weekStartsOn);
    length = 42;
  }
  const days = Array.from({ length }, (_, i) => addDays(start, i));
  return { start, end: addDays(start, length), days };
}

export function shiftDate(view: CalendarView, date: string, direction: 1 | -1): string {
  if (view === 'day') return addDays(date, direction);
  if (view === 'week') return addDays(date, 7 * direction);
  if (view === 'agenda') return addDays(date, AGENDA_DAYS * direction);
  const { year, month } = addMonths(date, direction);
  return formatLocalDate({ year, month, day: 1 });
}

/** Formats a calendar date (no time zone involved). */
export function formatDateLabel(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-PH', { ...options, timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

export function viewTitle(view: CalendarView, date: string, range: ViewRange): string {
  if (view === 'day')
    return formatDateLabel(date, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  if (view === 'month') return formatDateLabel(date, { month: 'long', year: 'numeric' });
  const first = range.days[0]!;
  const last = range.days[range.days.length - 1]!;
  const a = parseLocalDate(first);
  const b = parseLocalDate(last);
  if (a.month === b.month) {
    return `${formatDateLabel(first, { month: 'long' })} ${a.day} – ${b.day}, ${b.year}`;
  }
  const sameYear = a.year === b.year;
  return `${formatDateLabel(first, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })} – ${formatDateLabel(last, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

export function formatTimeRange(
  occ: Pick<OccurrenceDTO, 'startAt' | 'endAt' | 'allDay'>,
  timeZone = APP_TIMEZONE,
): string {
  if (occ.allDay) return 'All day';
  const fmt = new Intl.DateTimeFormat('en-PH', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${fmt.format(new Date(occ.startAt))} – ${fmt.format(new Date(occ.endAt))}`;
}

/** The part of an occurrence that falls on a local day, in minutes from midnight. */
export function segmentOnDay(
  occ: Pick<OccurrenceDTO, 'startAt' | 'endAt'>,
  day: string,
  timeZone = APP_TIMEZONE,
): { start: number; end: number } | null {
  const dayStart = startOfLocalDay(day, timeZone).getTime();
  const dayEnd = startOfLocalDay(addDays(day, 1), timeZone).getTime();
  const s = new Date(occ.startAt).getTime();
  const e = new Date(occ.endAt).getTime();
  if (s >= dayEnd || e <= dayStart) return null;
  const start = s <= dayStart ? 0 : minutesIntoLocalDay(new Date(s), timeZone);
  const end = e >= dayEnd ? 1440 : minutesIntoLocalDay(new Date(e), timeZone);
  return { start, end: Math.max(end, start + 15) };
}

export interface MoveTarget {
  startDate: string;
  startTime: string | null;
  endDate: string;
  endTime: string | null;
}

/** New wall-clock times after dragging by whole days and/or minutes, keeping the duration. */
export function moveTarget(
  occ: Pick<OccurrenceDTO, 'startAt' | 'endAt' | 'allDay'>,
  dayShift: number,
  minuteShift: number,
  timeZone = APP_TIMEZONE,
): MoveTarget {
  const start = new Date(occ.startAt);
  const duration = new Date(occ.endAt).getTime() - start.getTime();
  const shiftedDay = zonedTimeToUtc(
    addDays(toLocalDate(start, timeZone), dayShift),
    toLocalTime(start, timeZone),
    timeZone,
  );
  const newStart = new Date(shiftedDay.getTime() + minuteShift * 60_000);
  const newEnd = new Date(newStart.getTime() + duration);
  if (occ.allDay) {
    const startDate = toLocalDate(newStart, timeZone);
    const lastDay = addDays(toLocalDate(newEnd, timeZone), -1);
    return {
      startDate,
      startTime: null,
      endDate: lastDay < startDate ? startDate : lastDay,
      endTime: null,
    };
  }
  return {
    startDate: toLocalDate(newStart, timeZone),
    startTime: toLocalTime(newStart, timeZone),
    endDate: toLocalDate(newEnd, timeZone),
    endTime: toLocalTime(newEnd, timeZone),
  };
}

export function daysBetween(a: string, b: string): number {
  return diffDays(a, b);
}

/** CSS variable carrying the event's category colour. */
export function eventColorStyle(occ: Pick<OccurrenceDTO, 'category'>): CSSProperties {
  return { '--event': occ.category?.color ?? '#65D9FF' } as CSSProperties;
}

export function isValidView(value: string | null): value is CalendarView {
  return value === 'day' || value === 'week' || value === 'month' || value === 'agenda';
}
