/**
 * Reports & Analytics: daily, weekly and monthly reports calculated from the owner's records.
 *
 * Everything here is arithmetic over records. Nothing is estimated or filled in: a section with
 * no records says so, and an average is only given when there is something to average. Sleep
 * figures describe what was logged; they are not an assessment of health.
 *
 * The same code runs on the server and in the Claude edition. Each edition provides an
 * IntelligenceSource that reads its own storage and answers with the API's response shapes.
 */
import type { MealSuggestionsResponse } from './meal-suggest.js';
import type { DayOptimization } from './optimizer.js';
import type { WellnessWeekResponse } from './personal.js';
import type {
  BillDTO,
  BudgetResponse,
  HabitDTO,
  InventoryItemDTO,
  MealPlanDTO,
  OccurrenceDTO,
  RecipeDTO,
  SavingsGoalDTO,
  ShoppingListDTO,
  SleepGoalDTO,
  SleepLogDTO,
  TaskDTO,
  TransactionDTO,
  NutritionTargetsDTO,
} from './api-types.js';
import { billDueDates, type SavingsEntryType } from './finance.js';
import type { DayState } from './habits.js';
import type { NutritionDTO } from './kitchen.js';
import {
  addDays,
  diffDays,
  parseLocalDate,
  startOfMonth,
  startOfWeek,
  toLocalDate,
  todayLocal,
  daysInMonth,
  type LocalDate,
  type LocalTime,
} from './local-date.js';
import { parseMoney, toMoneyString, type Centavos } from './money.js';
import { circularTimeStats } from './sleep.js';

// ── The data each edition provides ──────────────────────────────────────────

export interface IntelligenceSource {
  readonly timeZone: string;
  readonly weekStartsOn: 0 | 1;
  /** Every transaction dated from..to (inclusive local dates). */
  transactions(from: LocalDate, to: LocalDate): Promise<TransactionDTO[]>;
  budget(month: string): Promise<BudgetResponse>;
  /** Active bills. */
  bills(): Promise<BillDTO[]>;
  /** Bill payments made from..to. */
  billPayments(
    from: LocalDate,
    to: LocalDate,
  ): Promise<Array<{ billName: string; dueDate: string; paidOn: string; amount: string }>>;
  /** Goals that are not archived. */
  savingsGoals(): Promise<SavingsGoalDTO[]>;
  savingsEntries(
    from: LocalDate,
    to: LocalDate,
  ): Promise<Array<{ type: SavingsEntryType; amount: string; date: string }>>;
  sleepLogs(from: LocalDate, to: LocalDate): Promise<SleepLogDTO[]>;
  sleepGoal(): Promise<SleepGoalDTO>;
  /** Food-log totals per day that has entries, from..to. */
  nutritionDays(
    from: LocalDate,
    to: LocalDate,
  ): Promise<Array<{ date: string; totals: NutritionDTO; entries: number }>>;
  nutritionTargets(): Promise<NutritionTargetsDTO>;
  mealPlans(from: LocalDate, to: LocalDate): Promise<MealPlanDTO[]>;
  /** Open and completed tasks. */
  tasks(): Promise<TaskDTO[]>;
  /** Schedule occurrences overlapping from..to. */
  occurrences(from: LocalDate, to: LocalDate): Promise<OccurrenceDTO[]>;
  /** Habits that are not archived. */
  habits(): Promise<HabitDTO[]>;
  habitDays(
    habitId: string,
    from: LocalDate,
    to: LocalDate,
  ): Promise<Array<{ date: string; state: DayState }>>;
  inventory(): Promise<InventoryItemDTO[]>;
  shoppingLists(): Promise<ShoppingListDTO[]>;
  recipes(): Promise<RecipeDTO[]>;
  /** V2 (server edition): the schedule optimiser's view of a day. */
  dayPlan?(date: LocalDate): Promise<DayOptimization>;
  /** V2: the week's wellness, or null when health data may not be used. */
  wellnessWeek?(date: LocalDate): Promise<WellnessWeekResponse | null>;
  /** V2: what the two partners owe each other, or null without a partner. */
  sharedBalance?(): Promise<{ balance: string; balanceText: string } | null>;
  /** V2: a day of meals suggested from the recipes. */
  mealSuggestions?(date: LocalDate, people: number): Promise<MealSuggestionsResponse>;
  /** V2: what the two partners share right now, or null without a partner. */
  sharedSummary?(): Promise<SharedSummary | null>;
}

/** V2: shared responsibilities, for the assistant. */
export interface SharedSummary {
  partnerName: string;
  balanceText: string;
  chores: Array<{ title: string; nextDue: string | null; whose: string }>;
  tasksForMe: Array<{ title: string; dueDate: string | null }>;
  tasksForThem: Array<{ title: string; dueDate: string | null }>;
  challenges: Array<{
    title: string;
    status: string;
    myDays: number;
    theirDays: number;
    days: number;
  }>;
}

// ── Periods ─────────────────────────────────────────────────────────────────

export const REPORT_KINDS = ['daily', 'weekly', 'monthly'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export interface ReportPeriod {
  kind: ReportKind;
  from: LocalDate;
  to: LocalDate;
  days: number;
  label: string;
}

const fmt = (date: LocalDate, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', ...options }).format(
    new Date(`${date}T12:00:00Z`),
  );

export function reportPeriod(
  kind: ReportKind,
  anchor: LocalDate,
  weekStartsOn: 0 | 1 = 1,
): ReportPeriod {
  if (kind === 'daily') {
    return {
      kind,
      from: anchor,
      to: anchor,
      days: 1,
      label: fmt(anchor, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    };
  }
  if (kind === 'weekly') {
    const from = startOfWeek(anchor, weekStartsOn);
    const to = addDays(from, 6);
    const sameMonth = from.slice(0, 7) === to.slice(0, 7);
    // "Dec 21–27, 2026" within a month, "Dec 28–Jan 3, 2027" across two.
    const start = fmt(from, { day: 'numeric', month: 'short' });
    const end = sameMonth
      ? `${parseLocalDate(to).day}, ${parseLocalDate(to).year}`
      : fmt(to, { day: 'numeric', month: 'short', year: 'numeric' });
    return {
      kind,
      from,
      to,
      days: 7,
      label: `${start}–${end}`,
    };
  }
  const from = startOfMonth(anchor);
  const { year, month } = parseLocalDate(from);
  const days = daysInMonth(year, month);
  return {
    kind,
    from,
    to: addDays(from, days - 1),
    days,
    label: fmt(from, { month: 'long', year: 'numeric' }),
  };
}

/** The period before or after (by = -1 / 1). */
export function shiftReportPeriod(period: ReportPeriod, by: number, weekStartsOn: 0 | 1 = 1) {
  if (period.kind === 'daily') return reportPeriod('daily', addDays(period.from, by), weekStartsOn);
  if (period.kind === 'weekly')
    return reportPeriod('weekly', addDays(period.from, by * 7), weekStartsOn);
  const anchor = by < 0 ? addDays(period.from, -1) : addDays(period.to, 1);
  return reportPeriod('monthly', anchor, weekStartsOn);
}

// ── The report ──────────────────────────────────────────────────────────────

export interface ReportDTO {
  kind: ReportKind;
  from: LocalDate;
  to: LocalDate;
  label: string;
  /** Days of the period up to today (the whole period once it has ended). */
  daysElapsed: number;
  /** False while the period is still running. */
  complete: boolean;
  generatedAt: string;
  finance: {
    income: string;
    expenses: string;
    net: string;
    transactions: number;
    byCategory: Array<{ category: string; name: string; amount: string; percent: number }>;
    groceries: string;
    eatingOut: string;
    homeAndUtilities: string;
    bills: {
      dueInPeriod: number;
      dueAmount: string;
      paidInPeriod: number;
      paidAmount: string;
      overdueNow: number;
    };
    savings: {
      contributions: string;
      withdrawals: string;
      goals: Array<{
        name: string;
        balance: string;
        target: string | null;
        percent: number | null;
      }>;
    };
    /** The budget of the month the period ends in (month to date). */
    budget: {
      month: string;
      configured: boolean;
      remaining: string;
      percentUsed: number | null;
      overspent: boolean;
      categoriesNearOrOver: Array<{ name: string; spent: string; limit: string; percent: number }>;
    };
  };
  sleep: {
    nights: number;
    avgSleepMinutes: number | null;
    shortestMinutes: number | null;
    longestMinutes: number | null;
    usualBedtime: LocalTime | null;
    bedtimeSpreadMinutes: number | null;
    usualWakeTime: LocalTime | null;
    wakeSpreadMinutes: number | null;
    avgQuality: number | null;
    goalMinutes: number | null;
    nightsMeetingGoal: number | null;
  };
  nutrition: {
    daysLogged: number;
    avgKcal: number | null;
    avgProtein: number | null;
    targetKcal: number | null;
    targetProtein: number | null;
  };
  meals: { planned: number; eaten: number; skipped: number; notMarked: number };
  productivity: {
    tasksCompleted: number;
    tasksCreated: number;
    tasksDue: number;
    tasksDueDoneOnTime: number;
    overdueNow: number;
    events: number;
    routines: number;
    scheduledMinutes: number;
    byCategory: Array<{ name: string; color: string | null; count: number; minutes: number }>;
  };
  habits: {
    items: Array<{ name: string; done: number; expected: number | null; rest: number }>;
    done: number;
    expected: number;
    percent: number | null;
  };
  /** Areas with nothing recorded in the period, in plain words. */
  gaps: string[];
}

const HOME_CATEGORIES = new Set(['housing', 'electricity', 'water', 'internet', 'communication']);

const avg = (values: number[]): number | null =>
  values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
const minLocal = (a: LocalDate, b: LocalDate) => (a < b ? a : b);
const sumMoney = (values: string[]): Centavos => values.reduce((s, v) => s + parseMoney(v), 0);

export async function buildReport(
  src: IntelligenceSource,
  kind: ReportKind,
  anchor: LocalDate,
  now: Date = new Date(),
): Promise<ReportDTO> {
  const tz = src.timeZone;
  const period = reportPeriod(kind, anchor, src.weekStartsOn);
  const today = todayLocal(now, tz);
  const until = minLocal(period.to, today);
  const started = period.from <= today;
  const daysElapsed = started ? diffDays(period.from, until) + 1 : 0;

  const [
    transactions,
    budget,
    bills,
    payments,
    goals,
    entries,
    sleepLogs,
    sleepGoal,
    nutritionDays,
    targets,
    meals,
    tasks,
    occurrences,
    habits,
  ] = await Promise.all([
    src.transactions(period.from, period.to),
    src.budget(until.slice(0, 7)),
    src.bills(),
    src.billPayments(period.from, period.to),
    src.savingsGoals(),
    src.savingsEntries(period.from, period.to),
    src.sleepLogs(period.from, period.to),
    src.sleepGoal(),
    src.nutritionDays(period.from, period.to),
    src.nutritionTargets(),
    src.mealPlans(period.from, period.to),
    src.tasks(),
    src.occurrences(period.from, period.to),
    src.habits(),
  ]);

  // Finance
  const income = sumMoney(transactions.filter((t) => t.type === 'INCOME').map((t) => t.amount));
  const expenseRows = transactions.filter((t) => t.type === 'EXPENSE');
  const expenses = sumMoney(expenseRows.map((t) => t.amount));
  const byCat = new Map<string, { name: string; cents: Centavos }>();
  for (const t of expenseRows) {
    const entry = byCat.get(t.category) ?? { name: t.categoryName, cents: 0 };
    entry.cents += parseMoney(t.amount);
    byCat.set(t.category, entry);
  }
  const byCategory = [...byCat.entries()]
    .sort((a, b) => b[1].cents - a[1].cents)
    .map(([category, { name, cents }]) => ({
      category,
      name,
      amount: toMoneyString(cents),
      percent: expenses > 0 ? Math.round((cents / expenses) * 1000) / 10 : 0,
    }));
  const catTotal = (pred: (slug: string) => boolean) =>
    toMoneyString(sumMoney(expenseRows.filter((t) => pred(t.category)).map((t) => t.amount)));

  let dueCount = 0;
  let dueCents = 0;
  for (const bill of bills) {
    const dates = billDueDates(bill, period.from, period.to);
    dueCount += dates.length;
    dueCents += dates.length * parseMoney(bill.amount);
  }

  // Sleep: one night per date (keep the longer if two exist)
  const nights = new Map<string, SleepLogDTO>();
  for (const log of sleepLogs) {
    const existing = nights.get(log.date);
    if (!existing || log.sleepMinutes > existing.sleepMinutes) nights.set(log.date, log);
  }
  const nightList = [...nights.values()];
  const sleepMinutes = nightList.map((n) => n.sleepMinutes);
  const bed = circularTimeStats(nightList.map((n) => n.bedtime as LocalTime));
  const wake = circularTimeStats(nightList.map((n) => n.wakeTime as LocalTime));
  const qualities = nightList.flatMap((n) => (n.quality === null ? [] : [n.quality]));
  const goalMinutes = sleepGoal.durationMinutes;

  // Nutrition
  const logged = nutritionDays.filter((d) => d.entries > 0 && d.date <= until);

  // Tasks
  const inPeriod = (iso: string | null) => {
    if (!iso) return false;
    const d = toLocalDate(new Date(iso), tz);
    return d >= period.from && d <= period.to;
  };
  const due = tasks.filter((t) => t.dueDate && t.dueDate >= period.from && t.dueDate <= period.to);

  // Schedule
  const catMap = new Map<
    string,
    { name: string; color: string | null; count: number; minutes: number }
  >();
  let scheduledMinutes = 0;
  for (const occ of occurrences) {
    const minutes = occ.allDay
      ? 0
      : Math.round((Date.parse(occ.endAt) - Date.parse(occ.startAt)) / 60_000);
    scheduledMinutes += minutes;
    const key = occ.category?.id ?? 'none';
    const entry = catMap.get(key) ?? {
      name: occ.category?.name ?? 'No category',
      color: occ.category?.color ?? null,
      count: 0,
      minutes: 0,
    };
    entry.count += 1;
    entry.minutes += minutes;
    catMap.set(key, entry);
  }

  // Habits
  const habitItems = started
    ? await Promise.all(
        habits.map(async (h) => {
          const days = await src.habitDays(h.id, period.from, until);
          const done = days.filter((d) => d.state === 'DONE').length;
          const rest = days.filter((d) => d.state === 'REST').length;
          let expected: number | null;
          if (h.target === 'DAILY') {
            expected = days.filter((d) => ['DONE', 'MISSED', 'OPEN'].includes(d.state)).length;
          } else {
            expected = kind === 'daily' ? null : Math.round((h.timesPerWeek * daysElapsed) / 7);
          }
          return { name: h.name, done, expected, rest };
        }),
      )
    : [];
  const habitDone = habitItems.reduce((s, h) => s + h.done, 0);
  const habitExpected = habitItems.reduce((s, h) => s + (h.expected ?? 0), 0);

  const report: ReportDTO = {
    kind,
    from: period.from,
    to: period.to,
    label: period.label,
    daysElapsed,
    complete: period.to < today,
    generatedAt: now.toISOString(),
    finance: {
      income: toMoneyString(income),
      expenses: toMoneyString(expenses),
      net: toMoneyString(income - expenses),
      transactions: transactions.length,
      byCategory,
      groceries: catTotal((s) => s === 'groceries'),
      eatingOut: catTotal((s) => s === 'food'),
      homeAndUtilities: catTotal((s) => HOME_CATEGORIES.has(s)),
      bills: {
        dueInPeriod: dueCount,
        dueAmount: toMoneyString(dueCents),
        paidInPeriod: payments.length,
        paidAmount: toMoneyString(sumMoney(payments.map((p) => p.amount))),
        overdueNow: bills.reduce((s, b) => s + b.overdue.length, 0),
      },
      savings: {
        contributions: toMoneyString(
          sumMoney(entries.filter((e) => e.type === 'CONTRIBUTION').map((e) => e.amount)),
        ),
        withdrawals: toMoneyString(
          sumMoney(entries.filter((e) => e.type === 'WITHDRAWAL').map((e) => e.amount)),
        ),
        goals: goals.map((g) => ({
          name: g.name,
          balance: g.balance,
          target: g.targetAmount,
          percent: g.percent,
        })),
      },
      budget: {
        month: budget.month,
        configured: budget.configured,
        remaining: budget.status.remaining,
        percentUsed: budget.status.percentUsed,
        overspent: budget.status.overspent,
        categoriesNearOrOver: budget.lines
          .filter((l) => l.limit !== null && l.percent !== null && l.percent >= 80)
          .map((l) => ({ name: l.name, spent: l.spent, limit: l.limit!, percent: l.percent! })),
      },
    },
    sleep: {
      nights: nightList.length,
      avgSleepMinutes: sleepMinutes.length ? Math.round(avg(sleepMinutes)!) : null,
      shortestMinutes: sleepMinutes.length ? Math.min(...sleepMinutes) : null,
      longestMinutes: sleepMinutes.length ? Math.max(...sleepMinutes) : null,
      usualBedtime: bed?.mean ?? null,
      bedtimeSpreadMinutes: nightList.length >= 2 && bed ? bed.spread : null,
      usualWakeTime: wake?.mean ?? null,
      wakeSpreadMinutes: nightList.length >= 2 && wake ? wake.spread : null,
      avgQuality: round1(avg(qualities)),
      goalMinutes,
      nightsMeetingGoal:
        goalMinutes === null ? null : sleepMinutes.filter((m) => m >= goalMinutes).length,
    },
    nutrition: {
      daysLogged: logged.length,
      avgKcal: logged.length ? Math.round(avg(logged.map((d) => d.totals.kcal))!) : null,
      avgProtein: round1(avg(logged.map((d) => d.totals.protein))),
      targetKcal: targets.kcal ?? null,
      targetProtein: targets.protein ?? null,
    },
    meals: {
      planned: meals.length,
      eaten: meals.filter((m) => m.status === 'EATEN').length,
      skipped: meals.filter((m) => m.status === 'SKIPPED').length,
      notMarked: meals.filter((m) => m.status === 'PLANNED' && m.date < today).length,
    },
    productivity: {
      tasksCompleted: tasks.filter((t) => inPeriod(t.completedAt)).length,
      tasksCreated: tasks.filter((t) => inPeriod(t.createdAt)).length,
      tasksDue: due.length,
      tasksDueDoneOnTime: due.filter(
        (t) => t.completedAt && toLocalDate(new Date(t.completedAt), tz) <= t.dueDate!,
      ).length,
      overdueNow: tasks.filter((t) => t.overdue && !t.completedAt).length,
      events: occurrences.filter((o) => o.kind !== 'ROUTINE').length,
      routines: occurrences.filter((o) => o.kind === 'ROUTINE').length,
      scheduledMinutes,
      byCategory: [...catMap.values()].sort((a, b) => b.count - a.count),
    },
    habits: {
      items: habitItems,
      done: habitDone,
      expected: habitExpected,
      percent: habitExpected > 0 ? Math.round((habitDone / habitExpected) * 100) : null,
    },
    gaps: [],
  };

  const gaps = report.gaps;
  if (transactions.length === 0) gaps.push('No income or expenses recorded');
  if (report.sleep.nights === 0) gaps.push('No sleep logged');
  if (report.nutrition.daysLogged === 0) gaps.push('No food logged');
  if (meals.length === 0) gaps.push('No meals planned');
  if (habits.length === 0) gaps.push('No habits set up');
  if (occurrences.length === 0 && due.length === 0 && report.productivity.tasksCompleted === 0)
    gaps.push('No events or tasks in this period');
  return report;
}

// ── The optional AI summary ─────────────────────────────────────────────────

export const REPORT_SUMMARY_LIMIT = 900;

/** What is sent to the AI: the calculated report, without sleep unless allowed. */
export function reportForAi(report: ReportDTO, includeSleep: boolean) {
  const { gaps, finance, nutrition, meals, productivity, habits, label, daysElapsed, complete } =
    report;
  return {
    period: { kind: report.kind, label, daysElapsed, complete },
    finance: { ...finance, savings: { ...finance.savings } },
    nutrition,
    meals,
    productivity,
    habits,
    ...(includeSleep ? { sleep: report.sleep } : {}),
    gaps,
  };
}

export function buildReportSummaryPrompt(report: ReportDTO, includeSleep: boolean) {
  const system = [
    'You write a short, friendly summary of a personal report for someone who lives alone.',
    'The report was calculated by the app from their own records. Use only those figures.',
    'Rules: never invent, estimate or extrapolate a number; quote figures exactly as given',
    '(money in Philippine pesos, written like ₱1,234.50). Do not mention anything that is not',
    'in the data. Missing data is listed under "gaps": say it is missing rather than guessing.',
    'No medical, diagnostic or financial-product advice. Sleep figures are descriptive only.',
    'Plain, warm English. Answer only with JSON:',
    '{"summary": "2 to 4 sentences", "highlights": ["up to 4 short points"]}',
  ].join(' ');
  return { system, user: JSON.stringify(reportForAi(report, includeSleep)) };
}

/** Every number the report contains, in the forms a summary might write it. */
export function reportNumbers(report: ReportDTO): Set<string> {
  const out = new Set<string>();
  const add = (n: number) => {
    if (!Number.isFinite(n)) return;
    out.add(String(n));
    out.add(String(Math.round(n)));
    out.add(n.toFixed(1));
    out.add(n.toFixed(2));
    out.add(String(Math.abs(n)));
    out.add(Math.abs(n).toFixed(2));
  };
  const walk = (value: unknown, key = '') => {
    if (typeof value === 'number') {
      add(value);
      if (/minutes/i.test(key)) {
        add(Math.floor(value / 60));
        add(value % 60);
        add(Math.round((value / 60) * 10) / 10);
      }
    } else if (typeof value === 'string') {
      for (const m of value.match(/-?\d+(?:\.\d+)?/g) ?? []) add(Number(m));
    } else if (Array.isArray(value)) {
      value.forEach((v) => walk(v, key));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, k);
    }
  };
  walk(report);
  for (let i = 0; i <= 12; i++) out.add(String(i));
  out.add('100');
  return out;
}

const NUMBER_IN_TEXT = /\d[\d,]*(?:\.\d+)?/g;

/**
 * Keeps only the sentences whose numbers all appear in the calculated report, so an AI summary
 * can never introduce a statistic. Returns the kept text and how many sentences were dropped.
 */
export function keepSupportedSentences(
  text: string,
  allowed: Set<string>,
): { text: string; dropped: number } {
  const sentences = text.trim().split(/(?<=[.!?])\s+/);
  let dropped = 0;
  const kept = sentences.filter((s) => {
    const nums = (s.match(NUMBER_IN_TEXT) ?? []).map((n) => n.replace(/,/g, ''));
    const ok = nums.every((n) => allowed.has(n) || allowed.has(String(Number(n))));
    if (!ok) dropped++;
    return ok;
  });
  return { text: kept.join(' ').trim(), dropped };
}
