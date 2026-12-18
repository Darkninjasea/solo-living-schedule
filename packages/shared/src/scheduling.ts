import { APP_TIMEZONE } from './app.js';
import { addDays, startOfLocalDay, toLocalDate, toLocalTime } from './local-date.js';
import type { RecurrenceRule } from './recurrence.js';

// ── Categories and priorities (specification §5) ────────────────────────────

export const TASK_CATEGORY_DEFINITIONS = [
  { slug: 'personal', name: 'Personal', color: '#65D9FF' },
  { slug: 'work', name: 'Work', color: '#7C9CFF' },
  { slug: 'study', name: 'Study', color: '#B79CFF' },
  { slug: 'exercise', name: 'Exercise', color: '#35D39A' },
  { slug: 'household', name: 'Household', color: '#FFBF69' },
  { slug: 'shopping', name: 'Shopping', color: '#FF9F6B' },
  { slug: 'rest', name: 'Rest', color: '#8FD3C8' },
  { slug: 'appointments', name: 'Appointments', color: '#FF7FA8' },
  { slug: 'other', name: 'Other', color: '#9CAFC4' },
] as const;

export type TaskCategorySlug = (typeof TASK_CATEGORY_DEFINITIONS)[number]['slug'];

export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  URGENT: 'Urgent',
};

export const PRIORITY_RANK: Record<TaskPriority, number> = {
  LOW: 0,
  MEDIUM: 1,
  HIGH: 2,
  URGENT: 3,
};

export const SCHEDULE_KINDS = ['EVENT', 'ROUTINE'] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];

export const ROUTINE_PERIODS = ['MORNING', 'EVENING'] as const;
export type RoutinePeriod = (typeof ROUTINE_PERIODS)[number];

/** Reminder choices offered by the clients, in minutes before the start. */
export const REMINDER_OPTIONS = [0, 5, 10, 15, 30, 60, 120, 1440] as const;

export function describeReminder(minutes: number | null): string {
  if (minutes === null) return 'No reminder';
  if (minutes === 0) return 'At start time';
  if (minutes < 60) return `${minutes} minutes before`;
  if (minutes % 1440 === 0)
    return minutes === 1440 ? '1 day before' : `${minutes / 1440} days before`;
  if (minutes % 60 === 0) return minutes === 60 ? '1 hour before' : `${minutes / 60} hours before`;
  return `${minutes} minutes before`;
}

// ── Overlaps (schedule conflict warnings) ───────────────────────────────────

export interface TimedItem {
  id: string;
  startAt: Date;
  endAt: Date;
  /** All-day items never count as conflicts: they mark a day rather than occupy time. */
  allDay?: boolean;
}

export function intervalsOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

/** Returns, for every item that overlaps another, the ids it overlaps (sweep line, O(n log n)). */
export function findOverlaps(items: TimedItem[]): Map<string, string[]> {
  const timed = items.filter((i) => !i.allDay && i.endAt.getTime() > i.startAt.getTime());
  timed.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const result = new Map<string, string[]>();
  const active: TimedItem[] = [];

  const link = (a: string, b: string) => {
    result.set(a, [...(result.get(a) ?? []), b]);
  };

  for (const item of timed) {
    for (let i = active.length - 1; i >= 0; i--) {
      if (active[i]!.endAt.getTime() <= item.startAt.getTime()) active.splice(i, 1);
    }
    for (const other of active) {
      link(item.id, other.id);
      link(other.id, item.id);
    }
    active.push(item);
  }
  return result;
}

/** Overlaps between a set of candidate items and existing items (candidates never conflict with each other). */
export function findConflictsBetween(
  candidates: TimedItem[],
  existing: TimedItem[],
): Array<{ candidate: TimedItem; existing: TimedItem }> {
  const pairs: Array<{ candidate: TimedItem; existing: TimedItem }> = [];
  const sortedExisting = existing
    .filter((e) => !e.allDay)
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  for (const candidate of candidates) {
    if (candidate.allDay) continue;
    for (const item of sortedExisting) {
      if (item.startAt.getTime() >= candidate.endAt.getTime()) break;
      if (intervalsOverlap(candidate.startAt, candidate.endAt, item.startAt, item.endAt)) {
        pairs.push({ candidate, existing: item });
      }
    }
  }
  return pairs;
}

// ── Tasks ────────────────────────────────────────────────────────────────────

/**
 * The moment a task becomes overdue: its due time, or for date-only tasks the end of the due
 * day in the owner's time zone. Date-only due dates are stored as the start of that local day.
 */
export function taskOverdueAt(
  dueAt: Date,
  dueHasTime: boolean,
  timeZone: string = APP_TIMEZONE,
): Date {
  if (dueHasTime) return dueAt;
  return startOfLocalDay(addDays(toLocalDate(dueAt, timeZone), 1), timeZone);
}

export function isTaskOverdue(
  task: { dueAt: Date | null; dueHasTime: boolean; completedAt: Date | null },
  now: Date = new Date(),
  timeZone: string = APP_TIMEZONE,
): boolean {
  if (!task.dueAt || task.completedAt) return false;
  return taskOverdueAt(task.dueAt, task.dueHasTime, timeZone).getTime() <= now.getTime();
}

// ── Duplicate recurring series ───────────────────────────────────────────────

export interface SignatureInput {
  title: string;
  kind: ScheduleKind;
  allDay: boolean;
  startAt: Date;
  endAt: Date;
  rule: RecurrenceRule | null;
  timeZone?: string;
}

/**
 * Identity of a recurring series apart from its dates: same title, kind, local start time,
 * duration and rule. Two series with the same signature and overlapping date ranges are duplicates.
 * Returns null for one-off events.
 */
export function recurrenceSignature(input: SignatureInput): string | null {
  if (!input.rule) return null;
  const tz = input.timeZone ?? APP_TIMEZONE;
  const days = [...new Set(input.rule.weekdays ?? [])].sort().join('');
  return [
    input.title.trim().toLowerCase().replace(/\s+/g, ' '),
    input.kind,
    input.allDay ? 'allday' : toLocalTime(input.startAt, tz),
    String(input.endAt.getTime() - input.startAt.getTime()),
    input.rule.frequency,
    String(input.rule.interval),
    input.rule.frequency === 'WEEKLY' ? days : '',
  ].join('|');
}

// ── Calendar layout ──────────────────────────────────────────────────────────

export interface LaneInput {
  id: string;
  start: number;
  end: number;
}

export interface LaneResult {
  id: string;
  lane: number;
  lanes: number;
}

/**
 * Places overlapping blocks side by side: each cluster of mutually overlapping blocks is split
 * into the minimum number of lanes (greedy interval colouring).
 */
export function layoutLanes(items: LaneInput[]): Map<string, LaneResult> {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const result = new Map<string, LaneResult>();
  let cluster: Array<{ id: string; lane: number }> = [];
  let laneEnds: number[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    const lanes = Math.max(1, laneEnds.length);
    for (const entry of cluster) result.set(entry.id, { id: entry.id, lane: entry.lane, lanes });
    cluster = [];
    laneEnds = [];
  };

  for (const item of sorted) {
    if (item.start >= clusterEnd) {
      flush();
      clusterEnd = -Infinity;
    }
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.end);
    } else {
      laneEnds[lane] = item.end;
    }
    cluster.push({ id: item.id, lane });
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  flush();
  return result;
}
