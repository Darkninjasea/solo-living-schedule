/**
 * V2 phase 5: the schedule optimiser. Looks at one day and suggests a better one: what to move
 * when two things overlap (to the nearest free time of the same length), when to do the tasks due
 * that day, and when a day is simply too full. Rule-based and deterministic, so it works without
 * any AI; every suggestion is only applied when a person confirms it.
 */
import type { OccurrenceDTO, TaskDTO } from './api-types.js';
import {
  addDays,
  formatLocalTime12,
  toLocalDate,
  toLocalTime,
  zonedTimeToUtc,
  type LocalDate,
} from './local-date.js';
import { findFreeSlots, type BusyBlock } from './planner.js';

export type ScheduleSuggestionKind = 'move' | 'task-time' | 'overload' | 'break';

export interface ScheduleSuggestion {
  /** Stable key for the screen. */
  key: string;
  kind: ScheduleSuggestionKind;
  title: string;
  reason: string;
  /** move: the occurrence to move, and where to */
  move?: {
    scheduleId: string;
    originalStart: number;
    title: string;
    date: LocalDate;
    startTime: string;
    endTime: string;
  };
  /** task-time: the task, and the time to give it */
  task?: { id: string; title: string; date: LocalDate; time: string };
}

export interface DayOptimization {
  date: LocalDate;
  suggestions: ScheduleSuggestion[];
  summary: {
    scheduledMinutes: number;
    conflicts: number;
    openTasks: number;
    freeMinutes: number;
  };
  /** One sentence for the top of the panel. */
  headline: string;
}

/** Waking hours the optimiser plans within. */
const DAY_START = 7 * 60;
const DAY_END = 22 * 60;
/** More than this much timed activity makes a day "too full". */
const FULL_MINUTES = 10 * 60;
/** Back-to-back time without a break worth pointing out. */
const LONG_STRETCH = 4 * 60;
const TASK_BLOCK_MINUTES = 30;
const MAX_TASK_SUGGESTIONS = 3;

const PRIORITY_ORDER = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;

type Occ = Pick<
  OccurrenceDTO,
  'scheduleId' | 'originalStart' | 'startAt' | 'endAt' | 'allDay' | 'title' | 'status' | 'priority'
>;
type Task = Pick<
  TaskDTO,
  'id' | 'title' | 'dueDate' | 'dueTime' | 'priority' | 'completedAt' | 'overdue'
>;

const ms = (iso: string) => new Date(iso).getTime();

export function optimizeDay(input: {
  date: LocalDate;
  occurrences: readonly Occ[];
  tasks: readonly Task[];
  timeZone: string;
  now: Date;
}): DayOptimization {
  const { date, timeZone: tz, now } = input;
  const dayStartMs = zonedTimeToUtc(date, '00:00', tz).getTime();
  const nextDayMs = zonedTimeToUtc(addDays(date, 1), '00:00', tz).getTime();
  const isToday = now.getTime() >= dayStartMs && now.getTime() < nextDayMs;
  const pastCut = isToday ? now.getTime() : dayStartMs;
  const clock = (t: number) => toLocalTime(new Date(t), tz);
  const pretty = (t: number) => formatLocalTime12(clock(t));

  const live = input.occurrences.filter(
    (o) =>
      !o.allDay &&
      o.status !== 'CANCELLED' &&
      ms(o.endAt) > dayStartMs &&
      ms(o.startAt) < nextDayMs,
  );
  const timed = [...live].sort(
    (a, b) => ms(a.startAt) - ms(b.startAt) || ms(a.endAt) - ms(b.endAt),
  );
  const busy: BusyBlock[] = timed.map((o) => ({
    startAt: o.startAt,
    endAt: o.endAt,
    allDay: false,
  }));
  const scheduledMinutes = timed.reduce(
    (a, o) =>
      a +
      Math.round((Math.min(ms(o.endAt), nextDayMs) - Math.max(ms(o.startAt), dayStartMs)) / 60_000),
    0,
  );

  const suggestions: ScheduleSuggestion[] = [];
  const planned: BusyBlock[] = [];
  // The first free stretch of `minutes` within waking hours, clipped to them.
  const fit = (slots: Array<{ startMs: number; endMs: number }>, minutes: number) => {
    const open = dayStartMs + DAY_START * 60_000;
    const close = dayStartMs + DAY_END * 60_000;
    for (const slot of slots) {
      const start = Math.max(slot.startMs, open);
      if (start + minutes * 60_000 <= Math.min(slot.endMs, close)) return { startMs: start };
    }
    return null;
  };
  const freeAfter = (minutes: number, extra: BusyBlock[], after: number) =>
    fit(
      findFreeSlots([...busy, ...extra], dayStartMs, 'day', minutes, Math.max(after, pastCut)),
      minutes,
    );

  // 1. Overlaps: the later (or shorter) of two items moves to the nearest free time.
  let conflicts = 0;
  const moved = new Set<string>();
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      const a = timed[i]!;
      const b = timed[j]!;
      if (ms(b.startAt) >= ms(a.endAt)) break;
      conflicts++;
      const key = `${b.scheduleId}.${b.originalStart}`;
      if (moved.has(key) || moved.has(`${a.scheduleId}.${a.originalStart}`)) continue;
      // Keep the more important one where it is.
      const keepB = PRIORITY_ORDER[b.priority] < PRIORITY_ORDER[a.priority];
      const mover = keepB ? a : b;
      const stays = keepB ? b : a;
      if (ms(mover.startAt) < pastCut) continue;
      const minutes = Math.round((ms(mover.endAt) - ms(mover.startAt)) / 60_000);
      // The mover's own block no longer counts as busy where it is.
      const others = busy.filter((x) => !(x.startAt === mover.startAt && x.endAt === mover.endAt));
      const slots = findFreeSlots(
        [...others, ...planned],
        dayStartMs,
        'day',
        minutes,
        Math.max(ms(stays.startAt), pastCut),
      );
      const slot = slots.find((s) => s.startMs + minutes * 60_000 <= dayStartMs + DAY_END * 60_000);
      if (!slot) continue;
      moved.add(`${mover.scheduleId}.${mover.originalStart}`);
      const endMs = slot.startMs + minutes * 60_000;
      planned.push({
        startAt: new Date(slot.startMs).toISOString(),
        endAt: new Date(endMs).toISOString(),
        allDay: false,
      });
      suggestions.push({
        key: `move:${mover.scheduleId}.${mover.originalStart}`,
        kind: 'move',
        title: `Move “${mover.title}” to ${pretty(slot.startMs)}`,
        reason: `It overlaps “${stays.title}” (${pretty(ms(stays.startAt))} to ${pretty(ms(stays.endAt))}); ${pretty(slot.startMs)} to ${pretty(endMs)} is free.`,
        move: {
          scheduleId: mover.scheduleId,
          originalStart: mover.originalStart,
          title: mover.title,
          date,
          startTime: clock(slot.startMs),
          endTime: clock(endMs),
        },
      });
    }
  }

  // 2. Tasks due that day (or overdue, on today) without a time: a free half hour for each.
  const due = input.tasks
    .filter(
      (t) =>
        !t.completedAt &&
        !t.dueTime &&
        (t.dueDate === date || (isToday && t.overdue && t.dueDate !== null && t.dueDate < date)),
    )
    .sort(
      (a, b) =>
        PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || a.title.localeCompare(b.title),
    );
  for (const t of due.slice(0, MAX_TASK_SUGGESTIONS)) {
    const slot = freeAfter(TASK_BLOCK_MINUTES, planned, dayStartMs);
    if (!slot) break;
    const endMs = slot.startMs + TASK_BLOCK_MINUTES * 60_000;
    planned.push({
      startAt: new Date(slot.startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      allDay: false,
    });
    suggestions.push({
      key: `task:${t.id}`,
      kind: 'task-time',
      title: `Do “${t.title}” at ${pretty(slot.startMs)}`,
      reason: `${t.overdue && t.dueDate !== date ? 'It’s overdue' : 'It’s due that day'} and has no time yet; you’re free for at least half an hour then.`,
      task: { id: t.id, title: t.title, date, time: clock(slot.startMs) },
    });
  }

  // 3. A day that's too full, or a long stretch without a break.
  if (scheduledMinutes > FULL_MINUTES) {
    const h = Math.floor(scheduledMinutes / 60);
    suggestions.push({
      key: 'overload',
      kind: 'overload',
      title: `About ${h} hours are scheduled`,
      reason: 'That’s a very full day. Consider moving something that can wait to tomorrow.',
    });
  }
  let stretchStart: number | null = null;
  let stretchEnd = 0;
  for (const o of timed) {
    const s = ms(o.startAt);
    const e = ms(o.endAt);
    if (stretchStart === null || s > stretchEnd + 10 * 60_000) {
      stretchStart = s;
      stretchEnd = e;
    } else {
      stretchEnd = Math.max(stretchEnd, e);
    }
    if (
      stretchEnd - stretchStart >= LONG_STRETCH * 60_000 &&
      !suggestions.some((x) => x.kind === 'break')
    ) {
      suggestions.push({
        key: 'break',
        kind: 'break',
        title: `No break from ${pretty(stretchStart)} to ${pretty(stretchEnd)}`,
        reason: 'Four hours or more back to back. A short break in between helps you keep going.',
      });
    }
  }

  const freeMinutes = findFreeSlots(busy, dayStartMs, 'day', 15, pastCut).reduce(
    (a, s) => a + Math.round((s.endMs - s.startMs) / 60_000),
    0,
  );
  const actionable = suggestions.filter((s) => s.kind === 'move' || s.kind === 'task-time').length;
  const headline =
    suggestions.length === 0
      ? timed.length === 0 && due.length === 0
        ? 'Nothing scheduled and no tasks due: a free day.'
        : 'This day already works: nothing overlaps and nothing is waiting for a time.'
      : conflicts > 0
        ? `${conflicts} overlap${conflicts === 1 ? '' : 's'} found. ${actionable} suggestion${actionable === 1 ? '' : 's'} to apply.`
        : `${actionable} suggestion${actionable === 1 ? '' : 's'} to fit your tasks into free time.`;
  return {
    date,
    suggestions,
    summary: { scheduledMinutes, conflicts, openTasks: due.length, freeMinutes },
    headline,
  };
}

/**
 * The day in one or two sentences, as on the dashboard and in "What should I do today?":
 * "You have 5 activities scheduled today. You have completed 1 task, and your next activity
 * starts at 10:00 AM."
 */
export function daySummaryText(input: {
  occurrences: readonly Pick<OccurrenceDTO, 'startAt' | 'endAt' | 'allDay' | 'title' | 'status'>[];
  tasks: readonly Pick<TaskDTO, 'completedAt' | 'dueDate' | 'overdue'>[];
  today: LocalDate;
  now: Date;
  timeZone: string;
}): string {
  const { today, now, timeZone: tz } = input;
  const occ = input.occurrences.filter((o) => o.status !== 'CANCELLED');
  const doneToday = input.tasks.filter(
    (t) => t.completedAt && toLocalDate(new Date(t.completedAt), tz) === today,
  ).length;
  const open = input.tasks.filter(
    (t) => !t.completedAt && (t.dueDate === today || t.overdue),
  ).length;
  const next = occ
    .filter((o) => !o.allDay && ms(o.startAt) > now.getTime())
    .sort((a, b) => ms(a.startAt) - ms(b.startAt))[0];
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const parts: string[] = [];
  parts.push(
    occ.length === 0
      ? 'Nothing is scheduled today.'
      : `You have ${plural(occ.length, 'activity', 'activities')} scheduled today.`,
  );
  const second: string[] = [];
  if (doneToday > 0) second.push(`you have completed ${plural(doneToday, 'task')}`);
  if (open > 0) second.push(`${plural(open, 'task')} ${open === 1 ? 'is' : 'are'} still due`);
  if (next)
    second.push(
      `your next activity, “${next.title}”, starts at ${formatLocalTime12(toLocalTime(new Date(next.startAt), tz))}`,
    );
  if (second.length) {
    const text =
      second.length === 1 ? second[0]! : `${second.slice(0, -1).join(', ')}, and ${second.at(-1)}`;
    parts.push(`${text[0]!.toUpperCase()}${text.slice(1)}.`);
  } else if (occ.length > 0) {
    parts.push('Everything for today is behind you.');
  }
  return parts.join(' ');
}
