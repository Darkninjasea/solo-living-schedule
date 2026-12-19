/**
 * Habits and goals (Phase 4): schedules, streaks and progress, shared by the server, the web
 * client and the Claude edition. Streaks measure consistency only; the app never presents them
 * as evidence that someone's health has improved.
 */
import { addDays, diffDays, startOfWeek, weekdayOf, type LocalDate } from './local-date.js';

export const HABIT_AREAS = [
  { slug: 'sleep', name: 'Sleep' },
  { slug: 'nutrition', name: 'Nutrition' },
  { slug: 'exercise', name: 'Exercise' },
  { slug: 'productivity', name: 'Productivity' },
  // V2: trackers for reading, study and learning
  { slug: 'reading', name: 'Reading' },
  { slug: 'study', name: 'Study' },
  { slug: 'learning', name: 'Learning' },
  { slug: 'mind', name: 'Mind and mood' },
  { slug: 'home', name: 'Home' },
  { slug: 'other', name: 'Other' },
] as const;
export type HabitArea = (typeof HABIT_AREAS)[number]['slug'];
export const HABIT_AREA_SLUGS = HABIT_AREAS.map((a) => a.slug) as [HabitArea, ...HabitArea[]];
export const habitAreaName = (slug: string): string =>
  HABIT_AREAS.find((a) => a.slug === slug)?.name ?? 'Other';

/** DAILY: every day except its rest weekdays. WEEKLY: a number of times per week, any days. */
export const HABIT_TARGETS = ['DAILY', 'WEEKLY'] as const;
export type HabitTarget = (typeof HABIT_TARGETS)[number];

/** DONE counts. REST is a day off that neither counts nor breaks a streak. */
export const CHECKIN_STATUSES = ['DONE', 'REST'] as const;
/** V2: PARTIAL is some of a measured habit's daily amount: it neither counts nor breaks. */
export type CheckinStatus = (typeof CHECKIN_STATUSES)[number] | 'PARTIAL';

export interface HabitRule {
  target: HabitTarget;
  /** WEEKLY: times per week (1–7). */
  timesPerWeek: number;
  /** DAILY: planned rest weekdays, 0 = Sunday … 6 = Saturday. */
  restWeekdays: number[];
  startDate: LocalDate;
}

export type DayState = 'DONE' | 'REST' | 'MISSED' | 'OPEN' | 'NOT_STARTED' | 'FUTURE';

/**
 * What a day looks like for a habit. OPEN: today, not done yet (it can't break a streak).
 * MISSED: a past scheduled day with nothing recorded.
 */
export function habitDayState(
  rule: HabitRule,
  date: LocalDate,
  today: LocalDate,
  checkin: CheckinStatus | undefined,
): DayState {
  if (date < rule.startDate) return 'NOT_STARTED';
  if (checkin === 'DONE') return 'DONE';
  if (checkin === 'REST') return 'REST';
  if (date > today) return 'FUTURE';
  if (rule.target === 'DAILY' && rule.restWeekdays.includes(weekdayOf(date))) return 'REST';
  if (date === today) return 'OPEN';
  return rule.target === 'DAILY' ? 'MISSED' : 'OPEN';
}

export interface StreakResult {
  current: number;
  best: number;
  /** "day" for daily habits, "week" for weekly ones. */
  unit: 'day' | 'week';
}

const MAX_DAYS = 3 * 366;

/**
 * Daily: consecutive DONE days; rest days are skipped, and today being still open doesn't
 * break it. Weekly: consecutive weeks that reached the target (a week with a REST day is a rest
 * week and skipped); the current week counts once it reaches the target.
 */
export function habitStreaks(
  rule: HabitRule,
  checkins: Map<LocalDate, CheckinStatus>,
  today: LocalDate,
  weekStartsOn: 0 | 1 = 1,
): StreakResult {
  if (rule.target === 'DAILY') {
    let current = 0;
    let best = 0;
    let run = 0;
    const first =
      rule.startDate > addDays(today, -MAX_DAYS) ? rule.startDate : addDays(today, -MAX_DAYS);
    // Walk backwards from today for the current streak, forwards for the best.
    for (let d = today; d >= first; d = addDays(d, -1)) {
      const state = habitDayState(rule, d, today, checkins.get(d));
      if (state === 'DONE') current++;
      else if (state === 'MISSED') break;
    }
    for (let d = first; d <= today; d = addDays(d, 1)) {
      const state = habitDayState(rule, d, today, checkins.get(d));
      if (state === 'DONE') best = Math.max(best, ++run);
      else if (state === 'MISSED') run = 0;
    }
    return { current, best: Math.max(best, current), unit: 'day' };
  }

  const firstWeek = startOfWeek(
    rule.startDate > addDays(today, -MAX_DAYS) ? rule.startDate : addDays(today, -MAX_DAYS),
    weekStartsOn,
  );
  const thisWeek = startOfWeek(today, weekStartsOn);
  const weekState = (start: LocalDate): 'MET' | 'REST' | 'MISSED' | 'OPEN' => {
    let done = 0;
    let rest = false;
    for (let i = 0; i < 7; i++) {
      const s = checkins.get(addDays(start, i));
      if (s === 'DONE') done++;
      if (s === 'REST') rest = true;
    }
    if (done >= rule.timesPerWeek) return 'MET';
    if (rest) return 'REST';
    return start === thisWeek ? 'OPEN' : 'MISSED';
  };
  let current = 0;
  for (let w = thisWeek; w >= firstWeek; w = addDays(w, -7)) {
    const s = weekState(w);
    if (s === 'MET') current++;
    else if (s === 'MISSED') break;
  }
  let best = 0;
  let run = 0;
  for (let w = firstWeek; w <= thisWeek; w = addDays(w, 7)) {
    const s = weekState(w);
    if (s === 'MET') best = Math.max(best, ++run);
    else if (s === 'MISSED') run = 0;
  }
  return { current, best: Math.max(best, current), unit: 'week' };
}

/** This week's progress: done against what's scheduled (daily) or the weekly target. */
export function habitWeekProgress(
  rule: HabitRule,
  checkins: Map<LocalDate, CheckinStatus>,
  today: LocalDate,
  weekStartsOn: 0 | 1 = 1,
): { done: number; target: number } {
  const start = startOfWeek(today, weekStartsOn);
  let done = 0;
  let scheduled = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i);
    const c = checkins.get(d);
    if (c === 'DONE') done++;
    if (
      rule.target === 'DAILY' &&
      d >= rule.startDate &&
      c !== 'REST' &&
      !rule.restWeekdays.includes(weekdayOf(d))
    ) {
      scheduled++;
    }
  }
  return { done, target: rule.target === 'DAILY' ? scheduled : rule.timesPerWeek };
}

/** V2: what a measured habit counts in. */
export const HABIT_UNITS = ['minutes', 'pages', 'sessions', 'km', 'glasses', 'times'] as const;
export type HabitUnit = (typeof HABIT_UNITS)[number];

/**
 * V2: completion over the last `days` days (today excluded unless done): done days against the
 * days the habit was due. Daily habits only count scheduled days; weekly habits count each
 * week's target. 0–100, or null before there's anything to measure.
 */
export function habitCompletionPercent(
  rule: HabitRule,
  checkins: Map<LocalDate, CheckinStatus>,
  today: LocalDate,
  days = 30,
): number | null {
  let due = 0;
  let done = 0;
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    const state = habitDayState(rule, date, today, checkins.get(date));
    if (state === 'DONE') {
      done++;
      due++;
    } else if (state === 'MISSED') due++;
  }
  if (rule.target === 'WEEKLY') {
    // Weekly habits: done check-ins against the weekly target, over whole weeks so far.
    const started =
      rule.startDate > addDays(today, -(days - 1)) ? rule.startDate : addDays(today, -(days - 1));
    const weeks = Math.max(1, Math.ceil((diffDays(started, today) + 1) / 7));
    const target = weeks * rule.timesPerWeek;
    return target > 0 ? Math.min(100, Math.round((done * 100) / target)) : null;
  }
  return due > 0 ? Math.round((done * 100) / due) : null;
}

export function describeHabitRule(rule: HabitRule): string {
  if (rule.target === 'WEEKLY') {
    return rule.timesPerWeek === 7
      ? 'Every day of the week'
      : `${rule.timesPerWeek} ${rule.timesPerWeek === 1 ? 'time' : 'times'} a week`;
  }
  if (rule.restWeekdays.length === 0) return 'Every day';
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const rest = [...rule.restWeekdays]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((d) => names[d]);
  return `Every day, rest on ${rest.join(', ')}`;
}

// ── Goals ───────────────────────────────────────────────────────────────────

/** TOTAL: reach the target overall (by a deadline, if any). DAILY / WEEKLY: each day or week. */
export const GOAL_PERIODS = ['TOTAL', 'DAILY', 'WEEKLY'] as const;
export type GoalPeriod = (typeof GOAL_PERIODS)[number];

/** The dates a goal's current period covers. */
export function goalPeriodRange(
  period: GoalPeriod,
  startDate: LocalDate,
  today: LocalDate,
  weekStartsOn: 0 | 1 = 1,
): { from: LocalDate; to: LocalDate } {
  if (period === 'DAILY') return { from: today, to: today };
  if (period === 'WEEKLY') {
    const from = startOfWeek(today, weekStartsOn);
    return { from, to: addDays(from, 6) };
  }
  return { from: startDate, to: today };
}

/** Whole days until a deadline; negative once it has passed. */
export const daysUntil = (today: LocalDate, deadline: LocalDate) => diffDays(today, deadline);
