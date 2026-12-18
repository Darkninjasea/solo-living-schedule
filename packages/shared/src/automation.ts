/**
 * The automation engine's rules, schedule arithmetic and message builders. Deterministic and
 * AI-free: every message is built from the owner's records.
 *
 * Time-based automations run at a set local time on chosen weekdays. Each run has a key
 * (`kind:date`), so a run that succeeded never repeats; a failed run is retried a few times with
 * a growing delay; and runs missed while the app was down are still made if they are recent,
 * marked as late.
 *
 * Condition- and event-based reminders (schedules, tasks, bills, budgets, stock, chores, sleep,
 * health) already run every minute; their rules here let the owner switch each family off.
 */
import type { NotificationType } from './api-types.js';
import {
  addDays,
  formatLocalTime12,
  todayLocal,
  toLocalTime,
  weekdayOf,
  zonedTimeToUtc,
  isLocalTime,
  type LocalDate,
  type LocalTime,
} from './local-date.js';
import { formatPeso, parseMoney } from './money.js';
import { buildRecommendations } from './recommendations.js';
import { buildReport, type IntelligenceSource, type ReportDTO } from './reports.js';
import { formatSleepMinutes } from './sleep.js';

export const AUTOMATION_KINDS = [
  'morning-briefing',
  'evening-review',
  'habit-reminder',
  'meal-prep',
  'weekly-sleep-summary',
  'weekly-report',
  'schedule-reminders',
  'task-reminders',
  'overdue-tasks',
  'bill-reminders',
  'budget-alerts',
  'inventory-alerts',
  'chore-reminders',
  'sleep-routines',
  'health-reminders',
] as const;
export type AutomationKind = (typeof AUTOMATION_KINDS)[number];

export type AutomationTrigger = 'time' | 'condition' | 'event';

export interface AutomationDefinition {
  kind: AutomationKind;
  label: string;
  description: string;
  trigger: AutomationTrigger;
  defaultEnabled: boolean;
  /** Time-based only */
  defaultTime?: LocalTime;
  defaultWeekdays?: number[];
  /** Condition and event rules: the notifications they gate. */
  notificationTypes?: NotificationType[];
}

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

export const AUTOMATIONS: readonly AutomationDefinition[] = [
  {
    kind: 'morning-briefing',
    label: 'Morning briefing',
    description: 'Today’s events, tasks due, bills, money left for today and last night’s sleep.',
    trigger: 'time',
    defaultEnabled: true,
    defaultTime: '07:00',
    defaultWeekdays: EVERY_DAY,
  },
  {
    kind: 'evening-review',
    label: 'Evening review',
    description: 'What got done today, what is still open, today’s spending and tomorrow’s start.',
    trigger: 'time',
    defaultEnabled: true,
    defaultTime: '21:00',
    defaultWeekdays: EVERY_DAY,
  },
  {
    kind: 'habit-reminder',
    label: 'Habit reminder',
    description: 'Daily habits not yet checked today. Nothing is sent when all are done.',
    trigger: 'time',
    defaultEnabled: true,
    defaultTime: '19:00',
    defaultWeekdays: EVERY_DAY,
  },
  {
    kind: 'meal-prep',
    label: 'Meal-prep reminder',
    description: 'Meals planned for the coming week, days still without a plan, and items to buy.',
    trigger: 'time',
    defaultEnabled: true,
    defaultTime: '16:00',
    defaultWeekdays: [0],
  },
  {
    kind: 'weekly-sleep-summary',
    label: 'Weekly sleep summary',
    description: 'Nights logged, average sleep and bedtime consistency over the last 7 days.',
    trigger: 'time',
    defaultEnabled: true,
    defaultTime: '08:00',
    defaultWeekdays: [1],
  },
  {
    kind: 'weekly-report',
    label: 'Weekly report',
    description: 'Saves last week’s report and sends its key figures.',
    trigger: 'time',
    defaultEnabled: true,
    defaultTime: '07:30',
    defaultWeekdays: [1],
  },
  {
    kind: 'schedule-reminders',
    label: 'Event and routine reminders',
    description: 'Before events and routines that have a reminder set.',
    trigger: 'condition',
    defaultEnabled: true,
    notificationTypes: ['EVENT_REMINDER', 'ROUTINE_REMINDER'],
  },
  {
    kind: 'task-reminders',
    label: 'Task reminders',
    description: 'At the reminder time set on a task, and 24 hours before a deadline.',
    trigger: 'condition',
    defaultEnabled: true,
    notificationTypes: ['TASK_REMINDER', 'DEADLINE_SOON'],
  },
  {
    kind: 'overdue-tasks',
    label: 'Overdue tasks',
    description: 'When a task passes its due time without being completed.',
    trigger: 'event',
    defaultEnabled: true,
    notificationTypes: ['TASK_OVERDUE'],
  },
  {
    kind: 'bill-reminders',
    label: 'Bill reminders',
    description: 'Before a bill is due, and when a bill becomes overdue.',
    trigger: 'condition',
    defaultEnabled: true,
    notificationTypes: ['BILL_REMINDER', 'BILL_OVERDUE'],
  },
  {
    kind: 'budget-alerts',
    label: 'Budget alerts',
    description: 'When spending reaches the alert levels set on your budget.',
    trigger: 'condition',
    defaultEnabled: true,
    notificationTypes: ['BUDGET_ALERT'],
  },
  {
    kind: 'inventory-alerts',
    label: 'Low-stock and expiry alerts',
    description: 'When stock runs low or food is close to its expiry date.',
    trigger: 'condition',
    defaultEnabled: true,
    notificationTypes: ['INVENTORY_ALERT'],
  },
  {
    kind: 'chore-reminders',
    label: 'Chore reminders',
    description: 'On the day a chore is due.',
    trigger: 'condition',
    defaultEnabled: true,
    notificationTypes: ['CHORE_REMINDER'],
  },
  {
    kind: 'sleep-routines',
    label: 'Bedtime and wake-up reminders',
    description: 'The wind-down, bedtime and wake-up reminders set in Sleep.',
    trigger: 'condition',
    defaultEnabled: true,
    notificationTypes: ['SLEEP_REMINDER'],
  },
  {
    kind: 'health-reminders',
    label: 'Health reminders',
    description: 'Medication and appointment reminders set in Health.',
    trigger: 'condition',
    defaultEnabled: true,
    notificationTypes: ['HEALTH_REMINDER'],
  },
];

export const isAutomationKind = (value: unknown): value is AutomationKind =>
  typeof value === 'string' && (AUTOMATION_KINDS as readonly string[]).includes(value);

export function automationDefinition(kind: AutomationKind): AutomationDefinition {
  return AUTOMATIONS.find((a) => a.kind === kind)!;
}

/** The rule kind that gates a notification type, if any. */
export function automationForNotification(type: NotificationType): AutomationKind | null {
  return AUTOMATIONS.find((a) => a.notificationTypes?.includes(type))?.kind ?? null;
}

export interface AutomationRuleSettings {
  kind: AutomationKind;
  enabled: boolean;
  time: LocalTime | null;
  weekdays: number[] | null;
}

/** Stored rows merged over the defaults: a kind with no row uses its defaults. */
export function resolveAutomationRules(
  stored: Array<{ kind: string; enabled: boolean; time: string | null; weekdays: unknown }>,
): AutomationRuleSettings[] {
  const byKind = new Map(stored.filter((s) => isAutomationKind(s.kind)).map((s) => [s.kind, s]));
  return AUTOMATIONS.map((def) => {
    const row = byKind.get(def.kind);
    const timeBased = def.trigger === 'time';
    const weekdays =
      row && Array.isArray(row.weekdays) && row.weekdays.every((d) => Number.isInteger(d))
        ? [...new Set(row.weekdays as number[])].filter((d) => d >= 0 && d <= 6).sort()
        : null;
    return {
      kind: def.kind,
      enabled: row ? row.enabled : def.defaultEnabled,
      time: timeBased ? (row?.time && isLocalTime(row.time) ? row.time : def.defaultTime!) : null,
      weekdays: timeBased ? (weekdays ?? def.defaultWeekdays!) : null,
    };
  });
}

export type AutomationRunStatus = 'SUCCEEDED' | 'SKIPPED' | 'FAILED';

export interface AutomationLogDTO {
  id: string;
  kind: AutomationKind;
  label: string;
  runKey: string;
  status: AutomationRunStatus;
  attempts: number;
  manual: boolean;
  late: boolean;
  scheduledFor: string | null;
  finishedAt: string;
  message: string | null;
  error: string | null;
}

export interface AutomationRuleDTO extends AutomationRuleSettings {
  label: string;
  description: string;
  trigger: AutomationTrigger;
  nextRunAt: string | null;
  lastRun: AutomationLogDTO | null;
}

export interface AutomationsResponse {
  rules: AutomationRuleDTO[];
  recent: AutomationLogDTO[];
}

/** Runs missed within this window (downtime, a closed tab) still happen, marked late. */
export const AUTOMATION_CATCH_UP_MS = 6 * 60 * 60_000;
export const AUTOMATION_LATE_AFTER_MS = 15 * 60_000;
export const AUTOMATION_MAX_ATTEMPTS = 3;
export const AUTOMATION_LOG_DAYS = 60;
const RETRY_BASE_MS = 5 * 60_000;

export interface AutomationRunState {
  status: AutomationRunStatus;
  attempts: number;
  finishedAt: Date;
}

export interface DueAutomationRun {
  kind: AutomationKind;
  runKey: string;
  date: LocalDate;
  scheduledFor: Date;
  late: boolean;
}

export const automationRunKey = (kind: AutomationKind, date: LocalDate) => `${kind}:${date}`;

/**
 * Time-based runs due now that have not succeeded yet and are not waiting to retry.
 * `notBefore` (when the owner started using the app) stops a new owner from getting the
 * morning's briefing "late": catch-up is for runs that were missed, not ones from before.
 */
export function dueAutomationRuns(
  rules: AutomationRuleSettings[],
  state: Map<string, AutomationRunState>,
  now: Date,
  timeZone: string,
  notBefore?: Date,
): DueAutomationRun[] {
  const today = todayLocal(now, timeZone);
  const out: DueAutomationRun[] = [];
  for (const rule of rules) {
    if (!rule.enabled || !rule.time || !rule.weekdays) continue;
    for (const date of [addDays(today, -1), today]) {
      if (!rule.weekdays.includes(weekdayOf(date))) continue;
      const scheduledFor = zonedTimeToUtc(date, rule.time, timeZone);
      const age = now.getTime() - scheduledFor.getTime();
      if (age < 0 || age > AUTOMATION_CATCH_UP_MS) continue;
      if (notBefore && scheduledFor.getTime() < notBefore.getTime()) continue;
      const runKey = automationRunKey(rule.kind, date);
      const previous = state.get(runKey);
      if (previous) {
        if (previous.status !== 'FAILED') continue;
        if (previous.attempts >= AUTOMATION_MAX_ATTEMPTS) continue;
        const wait = RETRY_BASE_MS * 2 ** (previous.attempts - 1);
        if (now.getTime() - previous.finishedAt.getTime() < wait) continue;
      }
      out.push({
        kind: rule.kind,
        runKey,
        date,
        scheduledFor,
        late: age > AUTOMATION_LATE_AFTER_MS,
      });
    }
  }
  return out;
}

export function nextAutomationRun(
  rule: AutomationRuleSettings,
  now: Date,
  timeZone: string,
): Date | null {
  if (!rule.enabled || !rule.time || !rule.weekdays || rule.weekdays.length === 0) return null;
  const today = todayLocal(now, timeZone);
  for (let i = 0; i <= 7; i++) {
    const date = addDays(today, i);
    if (!rule.weekdays.includes(weekdayOf(date))) continue;
    const at = zonedTimeToUtc(date, rule.time, timeZone);
    if (at.getTime() > now.getTime()) return at;
  }
  return null;
}

// ── What each time-based automation sends ───────────────────────────────────

export interface AutomationOutcome {
  status: 'SUCCEEDED' | 'SKIPPED';
  /** Shown in the run history. */
  message: string;
  notification?: { title: string; body: string; link: string };
  /** The weekly report saved by the weekly-report automation. */
  report?: ReportDTO;
}

const BODY_LIMIT = 500;
const clip = (parts: string[]) => {
  let body = '';
  for (const p of parts) {
    const next = body ? `${body} ${p}` : p;
    if (next.length > BODY_LIMIT) break;
    body = next;
  }
  return body;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const time12 = (iso: string, tz: string) => formatLocalTime12(toLocalTime(new Date(iso), tz));

async function morningBriefing(src: IntelligenceSource, now: Date): Promise<AutomationOutcome> {
  const tz = src.timeZone;
  const today = todayLocal(now, tz);
  const [occ, tasks, bills, budget, sleep, recs] = await Promise.all([
    src.occurrences(today, today),
    src.tasks(),
    src.bills(),
    src.budget(today.slice(0, 7)),
    src.sleepLogs(today, today),
    buildRecommendations(src, now),
  ]);
  const parts: string[] = [];
  const timed = occ.filter((o) => !o.allDay).sort((a, b) => a.startAt.localeCompare(b.startAt));
  if (occ.length === 0) parts.push('Nothing on the schedule today.');
  else
    parts.push(
      `${plural(occ.length, 'item')} on the schedule` +
        (timed[0] ? `, starting with ${timed[0].title} at ${time12(timed[0].startAt, tz)}.` : '.'),
    );
  const dueToday = tasks.filter((t) => !t.completedAt && t.dueDate === today && !t.overdue);
  const overdue = tasks.filter((t) => !t.completedAt && t.overdue);
  if (dueToday.length || overdue.length)
    parts.push(
      [
        dueToday.length ? `${plural(dueToday.length, 'task')} due today` : '',
        overdue.length ? `${overdue.length} overdue` : '',
      ]
        .filter(Boolean)
        .join(', ') + '.',
    );
  const billsToday = bills.filter((b) => b.nextDue?.date === today && b.nextDue.status !== 'paid');
  if (billsToday.length) parts.push(`Due today: ${billsToday.map((b) => b.name).join(', ')}.`);
  if (budget.configured && budget.status.leftToday !== null)
    parts.push(`${formatPeso(parseMoney(budget.status.leftToday))} left to spend today.`);
  const night = sleep[0];
  if (night) parts.push(`You logged ${formatSleepMinutes(night.sleepMinutes)} of sleep.`);
  const top = recs.find((r) => r.priority <= 2 && r.area !== 'bills');
  if (top) parts.push(`Suggestion: ${top.title}.`);
  const body = clip(parts);
  return {
    status: 'SUCCEEDED',
    message: body,
    notification: { title: 'Your morning briefing', body, link: '/' },
  };
}

async function eveningReview(src: IntelligenceSource, now: Date): Promise<AutomationOutcome> {
  const tz = src.timeZone;
  const today = todayLocal(now, tz);
  const tomorrow = addDays(today, 1);
  const [report, nextDay] = await Promise.all([
    buildReport(src, 'daily', today, now),
    src.occurrences(tomorrow, tomorrow),
  ]);
  const p = report.productivity;
  const parts: string[] = [];
  parts.push(`Done today: ${plural(p.tasksCompleted, 'task')}.`);
  const stillOpen = p.tasksDue - p.tasksDueDoneOnTime;
  if (stillOpen > 0) parts.push(`${plural(stillOpen, 'task')} due today still open.`);
  const spent = parseMoney(report.finance.expenses);
  parts.push(spent > 0 ? `Spent ${formatPeso(spent)} today.` : 'No spending recorded today.');
  if (report.habits.expected > 0)
    parts.push(`Habits: ${report.habits.done} of ${report.habits.expected} done.`);
  const first = nextDay
    .filter((o) => !o.allDay)
    .sort((a, b) => a.startAt.localeCompare(b.startAt))[0];
  if (first) parts.push(`Tomorrow starts with ${first.title} at ${time12(first.startAt, tz)}.`);
  const body = clip(parts);
  return {
    status: 'SUCCEEDED',
    message: body,
    notification: { title: 'Your evening review', body, link: '/reports?kind=daily' },
  };
}

async function habitReminder(src: IntelligenceSource): Promise<AutomationOutcome> {
  const habits = await src.habits();
  const open = habits.filter((h) => h.target === 'DAILY' && h.today === 'OPEN');
  if (open.length === 0) {
    return {
      status: 'SKIPPED',
      message: habits.length ? 'All daily habits were already done.' : 'No daily habits set up.',
    };
  }
  const body = clip([
    `Still open today: ${open.map((h) => h.name).join(', ')}.`,
    ...open
      .filter((h) => h.streak.current >= 2)
      .slice(0, 2)
      .map((h) => `${h.name} is on a ${h.streak.current}-day streak.`),
  ]);
  return {
    status: 'SUCCEEDED',
    message: body,
    notification: { title: `${plural(open.length, 'habit')} left today`, body, link: '/habits' },
  };
}

async function mealPrep(src: IntelligenceSource, now: Date): Promise<AutomationOutcome> {
  const today = todayLocal(now, src.timeZone);
  const from = addDays(today, 1);
  const to = addDays(today, 7);
  const [meals, lists] = await Promise.all([src.mealPlans(from, to), src.shoppingLists()]);
  const planned = meals.filter((m) => m.status === 'PLANNED');
  const days = new Set(planned.map((m) => m.date));
  const toBuy = lists
    .filter((l) => !l.completedAt)
    .reduce((s, l) => s + (l.itemCount - l.purchasedCount), 0);
  const parts = [
    planned.length
      ? `${plural(planned.length, 'meal')} planned for the next 7 days; ${plural(7 - days.size, 'day')} without a plan.`
      : 'No meals are planned for the next 7 days yet.',
    toBuy ? `${plural(toBuy, 'item')} still to buy on your shopping lists.` : '',
  ].filter(Boolean);
  const body = clip(parts);
  return {
    status: 'SUCCEEDED',
    message: body,
    notification: { title: 'Meal prep for the week', body, link: '/meals' },
  };
}

async function weeklySleep(src: IntelligenceSource, now: Date): Promise<AutomationOutcome> {
  const today = todayLocal(now, src.timeZone);
  const from = addDays(today, -7);
  const to = addDays(today, -1);
  const [logs, goal] = await Promise.all([src.sleepLogs(from, to), src.sleepGoal()]);
  const nights = new Map<string, number>();
  for (const l of logs) nights.set(l.date, Math.max(nights.get(l.date) ?? 0, l.sleepMinutes));
  if (nights.size === 0)
    return { status: 'SKIPPED', message: 'No sleep logged in the last 7 days.' };
  const minutes = [...nights.values()];
  const average = Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length);
  const parts = [
    `${plural(nights.size, 'night')} logged from ${from} to ${to}, averaging ${formatSleepMinutes(average)}.`,
  ];
  if (goal.durationMinutes !== null) {
    const met = minutes.filter((m) => m >= goal.durationMinutes!).length;
    parts.push(
      `${met} of ${nights.size} met your ${formatSleepMinutes(goal.durationMinutes)} goal.`,
    );
  }
  parts.push('This describes what you logged; it is not a health assessment.');
  const body = clip(parts);
  return {
    status: 'SUCCEEDED',
    message: body,
    notification: { title: 'Your week of sleep', body, link: '/sleep' },
  };
}

async function weeklyReport(src: IntelligenceSource, now: Date): Promise<AutomationOutcome> {
  const today = todayLocal(now, src.timeZone);
  const report = await buildReport(src, 'weekly', addDays(today, -7), now);
  const f = report.finance;
  const parts = [
    `${report.label}: spent ${formatPeso(parseMoney(f.expenses))}, income ${formatPeso(parseMoney(f.income))}.`,
    `${plural(report.productivity.tasksCompleted, 'task')} completed.`,
    report.habits.percent !== null ? `Habits ${report.habits.percent}% done.` : '',
    report.sleep.avgSleepMinutes !== null
      ? `Sleep averaged ${formatSleepMinutes(report.sleep.avgSleepMinutes)} over ${plural(report.sleep.nights, 'night')}.`
      : '',
  ].filter(Boolean);
  const body = clip(parts);
  return {
    status: 'SUCCEEDED',
    message: body,
    notification: {
      title: 'Your weekly report is ready',
      body,
      link: `/reports?kind=weekly&date=${report.from}`,
    },
    report,
  };
}

/** Builds what a time-based automation sends. Throws when the records cannot be read. */
export async function runAutomation(
  kind: AutomationKind,
  src: IntelligenceSource,
  now: Date,
): Promise<AutomationOutcome> {
  switch (kind) {
    case 'morning-briefing':
      return morningBriefing(src, now);
    case 'evening-review':
      return eveningReview(src, now);
    case 'habit-reminder':
      return habitReminder(src);
    case 'meal-prep':
      return mealPrep(src, now);
    case 'weekly-sleep-summary':
      return weeklySleep(src, now);
    case 'weekly-report':
      return weeklyReport(src, now);
    default:
      return {
        status: 'SKIPPED',
        message: 'This reminder family runs every minute on its own; it has nothing to run now.',
      };
  }
}
