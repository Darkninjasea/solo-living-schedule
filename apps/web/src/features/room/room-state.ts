/**
 * What the 3D room shows, worked out from the dashboard's own widgets (no extra requests).
 * Everything here is plain data, so it can be tested without drawing anything. An object whose
 * widget is hidden or has no records keeps its place in the room and links to its page.
 */
import {
  formatPeso,
  formatPesoShort,
  formatSleepMinutes,
  parseMoney,
  type DashboardWidgetDataMap,
  type DashboardWidgetPayload,
  type ReadyWidgetId,
} from '@sls/shared';

export const SPOTS = [
  'calendar',
  'tasks',
  'money',
  'sleep',
  'bills',
  'habits',
  'meals',
  'chores',
] as const;
export type SpotId = (typeof SPOTS)[number];

export interface RoomRow {
  label: string;
  value?: string;
  tone?: 'done' | 'warning';
}
export interface RoomSpot {
  id: SpotId;
  title: string;
  /** A few words for its pin: "3 left", "₱21,890". */
  short: string;
  headline: string;
  rows: RoomRow[];
  to: string;
  open: string;
  attention: boolean;
}
/** What the furniture itself does. */
export interface RoomShape {
  /** Papers on the desk. */
  papers: number;
  /** How full the jar is, 0 to 1. */
  coins: number;
  /** Notes on the fridge: name, amount and whether it is late. */
  notes: Array<{ name: string; amount: string; late: boolean }>;
  /** Leaves on the plant. */
  leaves: number;
  /** Dishes on the table. */
  dishes: number;
  /** Clothes in the basket. */
  clothes: number;
  /** Words on the wall calendar. */
  calendar: { month: string; day: string; weekday: string; count: number };
  bedMade: boolean;
}
export interface RoomState {
  spots: Record<SpotId, RoomSpot>;
  shape: RoomShape;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const time = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-PH', { timeZone, hour: 'numeric', minute: '2-digit' }).format(
    new Date(iso),
  );

export function roomState(
  payloads: DashboardWidgetPayload[],
  now: Date,
  timeZone: string,
): RoomState {
  const get = <K extends ReadyWidgetId>(id: K): DashboardWidgetDataMap[K] | null => {
    const hit = payloads.find((p) => p.id === id && p.status === 'ready');
    return hit ? (hit as unknown as { data: DashboardWidgetDataMap[K] }).data : null;
  };
  const say = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-PH', { timeZone, ...options }).format(now);

  const schedule = get('schedule-today');
  const events = schedule?.items ?? [];
  const next = events.find((e) => e.occurrenceId === schedule?.nextUpId);

  const tasks = get('tasks-progress');
  const open = tasks?.top.length ?? 0;
  const openText = open >= 5 ? '5+' : String(open);

  const budget = get('monthly-budget');
  const income = budget ? parseMoney(budget.income) : 0;
  const spent = budget ? parseMoney(budget.totalExpenses) : 0;
  const planned = budget?.configured ? parseMoney(budget.availableLiving) : 0;
  const left = budget?.configured ? parseMoney(budget.remaining) : income - spent;
  const whole = planned > 0 ? planned : income;
  const hasMoney = budget !== null && (budget.configured || income > 0 || spent > 0);

  const bills = get('upcoming-bills');
  const sleep = get('sleep-summary');
  const habits = get('habit-completion');
  const best = Math.max(0, ...(habits?.habits.map((h) => h.streak) ?? []));
  const meals = get('planned-meals');
  const chores = get('household-reminders');
  const choresLeft = chores?.today.filter((c) => !c.done).length ?? 0;

  const spots: Record<SpotId, RoomSpot> = {
    calendar: {
      id: 'calendar',
      title: 'Calendar',
      short: events.length === 0 ? 'Free day' : plural(events.length, 'plan'),
      headline: next
        ? `${new Date(next.startAt) <= now ? 'Now' : 'Next'}: ${next.title}`
        : events.length
          ? 'All done for today'
          : 'A free day',
      rows: events.slice(0, 5).map((e) => ({
        label: e.title,
        value: e.allDay ? 'All day' : time(e.startAt, timeZone),
        tone: new Date(e.endAt) < now ? 'done' : undefined,
      })),
      to: '/schedule?view=day',
      open: 'Open calendar',
      attention: false,
    },
    tasks: {
      id: 'tasks',
      title: 'Tasks',
      short: open === 0 ? 'All clear' : `${openText} left`,
      headline: open === 0 ? 'Your desk is clear' : `${openText} on your desk`,
      rows: (tasks?.top ?? []).slice(0, 5).map((t) => ({ label: t.title })),
      to: '/tasks',
      open: 'Open tasks',
      attention: (tasks?.overdue ?? 0) > 0,
    },
    money: {
      id: 'money',
      title: 'Money',
      short: hasMoney ? formatPesoShort(left) : 'Start',
      headline: hasMoney
        ? left < 0
          ? `${formatPeso(-left)} over`
          : `${formatPeso(left)} left`
        : 'An empty jar',
      rows: hasMoney
        ? [
            { label: 'Income this month', value: formatPeso(income) },
            { label: 'Spent this month', value: formatPeso(spent) },
            ...(budget?.topCategories ?? [])
              .slice(0, 3)
              .map((c) => ({ label: c.name, value: formatPeso(parseMoney(c.amount)) })),
          ]
        : [],
      to: '/finance',
      open: 'Open Finance',
      attention: hasMoney && left < 0,
    },
    sleep: {
      id: 'sleep',
      title: 'Sleep',
      short: sleep?.lastNight ? formatSleepMinutes(sleep.lastNight.sleepMinutes) : 'Log it',
      headline: sleep?.lastNight
        ? `${formatSleepMinutes(sleep.lastNight.sleepMinutes)} last night`
        : 'How did you sleep?',
      rows: sleep
        ? [
            ...(sleep.weekAvgSleepMinutes !== null
              ? [{ label: 'Week average', value: formatSleepMinutes(sleep.weekAvgSleepMinutes) }]
              : []),
            ...(sleep.goalMinutes !== null
              ? [{ label: 'Your goal', value: formatSleepMinutes(sleep.goalMinutes) }]
              : []),
          ]
        : [],
      to: '/sleep',
      open: 'Open sleep',
      attention: false,
    },
    bills: {
      id: 'bills',
      title: 'Bills',
      short: bills?.items.length ? plural(bills.items.length, 'bill') : 'No bills',
      headline: bills?.items.length
        ? bills.overdueCount > 0
          ? `${bills.overdueCount} overdue`
          : `${formatPeso(parseMoney(bills.dueNext7Days))} in the next 7 days`
        : 'Nothing on the fridge',
      rows: (bills?.items ?? []).slice(0, 5).map((b) => ({
        label: b.name,
        value: formatPeso(parseMoney(b.amount)),
        tone: b.status === 'overdue' ? 'warning' : undefined,
      })),
      to: '/bills',
      open: 'Open bills',
      attention: (bills?.overdueCount ?? 0) > 0,
    },
    habits: {
      id: 'habits',
      title: 'Habits',
      short:
        best > 0
          ? `${best} in a row`
          : habits?.habits.length
            ? `${habits.doneToday} of ${habits.dueToday}`
            : 'Plant one',
      headline: habits?.habits.length
        ? `${habits.doneToday} of ${habits.dueToday} done today`
        : 'Plant your first habit',
      rows: (habits?.habits ?? []).slice(0, 5).map((h) => ({
        label: h.name,
        value: h.streak > 0 ? `${plural(h.streak, h.unit)} in a row` : 'Ready to start',
      })),
      to: '/habits',
      open: 'Open habits',
      attention: false,
    },
    meals: {
      id: 'meals',
      title: 'Meals',
      short: meals?.meals.length ? plural(meals.meals.length, 'meal') : 'Plan',
      headline: meals?.meals.length ? 'On the table today' : 'Nothing planned to eat',
      rows: (meals?.meals ?? []).slice(0, 5).map((m) => ({
        label: m.title,
        value: m.kcal === null ? undefined : `${m.kcal} kcal`,
      })),
      to: '/meals',
      open: 'Open meals',
      attention: false,
    },
    chores: {
      id: 'chores',
      title: 'Chores',
      short: choresLeft === 0 ? 'Tidy' : `${choresLeft} to do`,
      headline: choresLeft === 0 ? 'The place is tidy' : plural(choresLeft, 'chore') + ' today',
      rows: (chores?.today ?? []).slice(0, 5).map((c) => ({
        label: c.title,
        tone: c.done ? 'done' : undefined,
      })),
      to: '/household',
      open: 'Open household',
      attention: (chores?.overdue ?? 0) > 0,
    },
  };

  return {
    spots,
    shape: {
      papers: Math.min(5, open),
      coins: whole > 0 ? Math.max(0, Math.min(1, left / whole)) : 0,
      notes: (bills?.items ?? []).slice(0, 3).map((b) => ({
        name: b.name,
        amount: formatPesoShort(parseMoney(b.amount)),
        late: b.status === 'overdue',
      })),
      leaves: 8 + Math.min(14, best),
      dishes: Math.min(4, meals?.meals.length ?? 0),
      clothes: Math.min(5, Math.max(choresLeft, chores?.overdue ?? 0)),
      calendar: {
        month: say({ month: 'long' }),
        day: say({ day: 'numeric' }),
        weekday: say({ weekday: 'long' }),
        count: events.length,
      },
      bedMade: sleep !== null && sleep.lastNight !== null,
    },
  };
}

/** Christmas starts in September here: the parol hangs from then until Three Kings. */
export function parolSeason(date: string): boolean {
  const month = Number(date.slice(5, 7));
  return month >= 9 || (month === 1 && Number(date.slice(8, 10)) <= 6);
}
