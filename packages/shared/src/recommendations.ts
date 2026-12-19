/**
 * Smart recommendations: plain rules over the owner's records. Each one says what it is based
 * on, so the owner can check it. No AI is involved and nothing is guessed: a rule only fires
 * when the records it needs exist.
 */
import type { InventoryItemDTO, RecipeDTO } from './api-types.js';
import {
  addDays,
  daysInMonth,
  diffDays,
  minutesIntoLocalDay,
  parseLocalDate,
  todayLocal,
} from './local-date.js';
import { formatPeso, parseMoney } from './money.js';
import type { IntelligenceSource } from './reports.js';
import { circularTimeStats, formatSleepMinutes } from './sleep.js';
import type { LocalTime } from './local-date.js';

export type RecommendationArea =
  | 'bills'
  | 'budget'
  | 'tasks'
  | 'kitchen'
  | 'sleep'
  | 'habits'
  | 'meals'
  | 'savings'
  | 'schedule'
  | 'wellness'
  | 'shared';

export interface RecommendationDTO {
  id: string;
  area: RecommendationArea;
  /** 1 = act today, 2 = soon, 3 = worth a look */
  priority: 1 | 2 | 3;
  title: string;
  /** What the suggestion is based on, from the records. */
  basis: string;
  link: string;
}

const normalize = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const singular = (word: string) =>
  word.length > 3 && word.endsWith('es') && /(?:ch|sh|x|o)es$/.test(word)
    ? word.slice(0, -2)
    : word.length > 3 && word.endsWith('s') && !word.endsWith('ss')
      ? word.slice(0, -1)
      : word;
const words = (name: string) => normalize(name).split(' ').filter(Boolean).map(singular);

/** True when an ingredient and a stock item name the same food ("eggs" ~ "Egg, large"). */
export function sameFood(a: string, b: string): boolean {
  const wa = words(a);
  const wb = words(b);
  if (wa.length === 0 || wb.length === 0) return false;
  const [shorter, longer] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  return shorter.every((w) => longer.includes(w));
}

export function recipesUsing(item: string, recipes: RecipeDTO[]): RecipeDTO[] {
  return recipes.filter((r) => r.ingredients.some((i) => sameFood(i.name, item)));
}

const list = (names: string[], max = 3) =>
  names.length <= max
    ? names.join(', ')
    : `${names.slice(0, max).join(', ')} and ${names.length - max} more`;

export async function buildRecommendations(
  src: IntelligenceSource,
  now: Date = new Date(),
): Promise<RecommendationDTO[]> {
  const tz = src.timeZone;
  const today = todayLocal(now, tz);
  const month = today.slice(0, 7);
  const [bills, budget, tasks, inventory, recipes, sleepLogs, sleepGoal, habits, meals, goals] =
    await Promise.all([
      src.bills(),
      src.budget(month),
      src.tasks(),
      src.inventory(),
      src.recipes(),
      src.sleepLogs(addDays(today, -6), today),
      src.sleepGoal(),
      src.habits(),
      src.mealPlans(today, addDays(today, 2)),
      src.savingsGoals(),
    ]);
  const out: RecommendationDTO[] = [];

  // Bills
  for (const bill of bills) {
    if (bill.overdue.length > 0) {
      const total = bill.overdue.reduce((s, o) => s + parseMoney(o.amount), 0);
      out.push({
        id: `bill-overdue:${bill.id}`,
        area: 'bills',
        priority: 1,
        title: `Pay ${bill.name}`,
        basis: `${bill.overdue.length === 1 ? '1 payment' : `${bill.overdue.length} payments`} overdue, ${formatPeso(total)} in total, since ${bill.overdue[0]!.date}.`,
        link: '/bills',
      });
    } else if (bill.nextDue && bill.nextDue.status !== 'paid') {
      const days = diffDays(today, bill.nextDue.date);
      if (days >= 0 && days <= 3) {
        out.push({
          id: `bill-due:${bill.id}:${bill.nextDue.date}`,
          area: 'bills',
          priority: days === 0 ? 1 : 2,
          title:
            days === 0
              ? `${bill.name} is due today`
              : `${bill.name} is due in ${days} ${days === 1 ? 'day' : 'days'}`,
          basis: `${formatPeso(parseMoney(bill.nextDue.amount))} due on ${bill.nextDue.date}.`,
          link: '/bills',
        });
      }
    }
  }

  // Budget pace: compare spending so far with an even pace through the month
  if (budget.configured) {
    const { year, month: m, day } = parseLocalDate(today);
    const total = daysInMonth(year, m);
    if (budget.status.overspent) {
      out.push({
        id: `budget-over:${month}`,
        area: 'budget',
        priority: 1,
        title: 'This month’s living budget is used up',
        basis: `${formatPeso(parseMoney(budget.status.spentLiving))} spent of ${formatPeso(parseMoney(budget.status.availableLiving))} available.`,
        link: '/budget',
      });
    }
    for (const line of budget.lines) {
      if (line.limit === null || line.reserved) continue;
      const limit = parseMoney(line.limit);
      const spent = parseMoney(line.spent);
      if (limit <= 0) continue;
      if (spent >= limit) {
        out.push({
          id: `budget-line-over:${month}:${line.category}`,
          area: 'budget',
          priority: 2,
          title: `${line.name} is over its budget`,
          basis: `${formatPeso(spent)} spent of ${formatPeso(limit)} this month.`,
          link: '/budget',
        });
      } else if (day >= 5 && spent > (limit * day * 1.1) / total) {
        out.push({
          id: `budget-pace:${month}:${line.category}`,
          area: 'budget',
          priority: 3,
          title: `${line.name} spending is ahead of pace`,
          basis: `${formatPeso(spent)} of ${formatPeso(limit)} spent by day ${day} of ${total}.`,
          link: '/budget',
        });
      }
    }
  }

  // Tasks
  const overdue = tasks.filter((t) => t.overdue && !t.completedAt);
  if (overdue.length > 0) {
    out.push({
      id: `tasks-overdue:${today}`,
      area: 'tasks',
      priority: 2,
      title: `${overdue.length} ${overdue.length === 1 ? 'task is' : 'tasks are'} overdue`,
      basis: `Overdue: ${list(overdue.map((t) => t.title))}.`,
      link: '/tasks',
    });
  }

  // Kitchen
  const usable = (i: InventoryItemDTO) => i.location !== 'HOUSEHOLD' && Number(i.quantity) > 0;
  const expiring = inventory.filter(
    (i) => usable(i) && i.daysToExpiry !== null && i.daysToExpiry >= 0 && i.daysToExpiry <= 2,
  );
  if (expiring.length > 0) {
    const matches = [
      ...new Set(expiring.flatMap((i) => recipesUsing(i.name, recipes).map((r) => r.name))),
    ];
    out.push({
      id: `use-soon:${today}`,
      area: 'kitchen',
      priority: 2,
      title: `Use ${list(
        expiring.map((i) => i.name),
        2,
      )} soon`,
      basis:
        `${expiring.length === 1 ? 'It expires' : 'They expire'} within 2 days.` +
        (matches.length
          ? ` Your recipes that use ${expiring.length === 1 ? 'it' : 'them'}: ${list(matches)}.`
          : ''),
      link: '/cooking',
    });
  }
  const expired = inventory.filter((i) => usable(i) && i.expiry === 'EXPIRED');
  if (expired.length > 0) {
    out.push({
      id: `expired:${today}`,
      area: 'kitchen',
      priority: 3,
      title: `Check ${expired.length === 1 ? '1 expired item' : `${expired.length} expired items`}`,
      basis: `Past the date you entered: ${list(expired.map((i) => i.name))}.`,
      link: '/groceries',
    });
  }
  const low = inventory.filter((i) => i.lowStock);
  if (low.length > 0) {
    out.push({
      id: `low-stock:${today}`,
      area: 'kitchen',
      priority: 3,
      title: `Restock ${list(
        low.map((i) => i.name),
        2,
      )}`,
      basis: `${low.length === 1 ? 'It is' : 'They are'} at or below the low-stock level you set.`,
      link: '/groceries',
    });
  }

  // Meals: nothing planned for the next three days, while there are recipes to plan with
  if (meals.length === 0 && recipes.length > 0) {
    out.push({
      id: `plan-meals:${today}`,
      area: 'meals',
      priority: 3,
      title: 'Plan meals for the next few days',
      basis: `Nothing is planned from today to ${addDays(today, 2)}, and you have ${recipes.length} ${recipes.length === 1 ? 'recipe' : 'recipes'} saved.`,
      link: '/meals',
    });
  }

  // Sleep: descriptive, against the owner's own goal only
  const nights = new Map(sleepLogs.map((l) => [l.date, l]));
  if (nights.size >= 3) {
    const minutes = [...nights.values()].map((n) => n.sleepMinutes);
    const average = Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length);
    const goal = sleepGoal.durationMinutes;
    if (goal !== null && average < goal - 30) {
      out.push({
        id: `sleep-goal:${today}`,
        area: 'sleep',
        priority: 3,
        title: 'Sleep has been below your goal this week',
        basis: `Average ${formatSleepMinutes(average)} over ${nights.size} logged nights; your goal is ${formatSleepMinutes(goal)}.`,
        link: '/sleep',
      });
    }
    const bed = circularTimeStats([...nights.values()].map((n) => n.bedtime as LocalTime));
    if (bed && bed.spread >= 60) {
      out.push({
        id: `sleep-bedtime:${today}`,
        area: 'sleep',
        priority: 3,
        title: 'Bedtimes have varied this week',
        basis: `Bedtime varied by about ${formatSleepMinutes(bed.spread)} across ${nights.size} logged nights (usually around ${bed.mean}).`,
        link: '/sleep',
      });
    }
  }

  // Habits: in the evening, a daily streak that is still open today
  if (minutesIntoLocalDay(now, tz) >= 18 * 60) {
    for (const h of habits) {
      if (h.target === 'DAILY' && h.today === 'OPEN' && h.streak.current >= 2) {
        out.push({
          id: `habit-streak:${h.id}:${today}`,
          area: 'habits',
          priority: 2,
          title: `Keep your ${h.name} streak going`,
          basis: `${h.streak.current} days in a row so far; today is not checked yet.`,
          link: '/habits',
        });
      }
    }
  }

  // Savings goals with a target date in the next 60 days
  for (const g of goals) {
    if (!g.targetAmount || !g.targetDate) continue;
    const left = parseMoney(g.targetAmount) - parseMoney(g.balance);
    const days = diffDays(today, g.targetDate);
    if (left <= 0 || days < 0 || days > 60) continue;
    const weeks = Math.max(1, Math.ceil(days / 7));
    out.push({
      id: `savings-goal:${g.id}:${today}`,
      area: 'savings',
      priority: 3,
      title: `${formatPeso(left)} to go for ${g.name}`,
      basis: `Target date ${g.targetDate}: about ${formatPeso(Math.ceil(left / weeks))} a week for ${weeks} ${weeks === 1 ? 'week' : 'weeks'} would reach it.`,
      link: '/savings',
    });
  }

  // V2: the day itself (overlaps, tasks without a time), when the source can tell.
  if (src.dayPlan) {
    const plan = await src.dayPlan(today);
    const moves = plan.suggestions.filter((x) => x.kind === 'move').length;
    if (moves > 0) {
      out.push({
        id: `schedule-overlaps:${today}`,
        area: 'schedule',
        priority: 1,
        title: `${moves} overlap${moves === 1 ? '' : 's'} today can be fixed`,
        basis: plan.suggestions.find((x) => x.kind === 'move')!.reason,
        link: `/schedule?date=${today}&optimize=1`,
      });
    }
  }

  // V2: wellness (only with the owner's consent to use health data, like sleep).
  if (src.wellnessWeek) {
    const week = await src.wellnessWeek(today);
    if (week) {
      const elapsed = diffDays(week.start, today) + 1;
      const left = week.goals.activeMinutesWeek - week.totals.activeMinutes;
      // Only for someone using the module: no invented suggestions for a new account.
      const uses = week.totals.sessions + week.totals.checkins > 0;
      if (
        uses &&
        elapsed >= 4 &&
        left > 0 &&
        week.totals.activeMinutes < week.goals.activeMinutesWeek / 2
      ) {
        out.push({
          id: `wellness-activity:${week.start}`,
          area: 'wellness',
          priority: 3,
          title: `Fit in some exercise: ${left} active minutes to go this week`,
          basis: `${week.totals.activeMinutes} of your ${week.goals.activeMinutesWeek} weekly minutes so far, with ${7 - elapsed + 1} days left.`,
          link: '/wellness',
        });
      }
      const day = week.days.find((d) => d.date === today);
      if (
        week.goals.waterMl &&
        day &&
        day.waterMl < week.goals.waterMl / 2 &&
        minutesIntoLocalDay(now, tz) >= 15 * 60
      ) {
        out.push({
          id: `wellness-water:${today}`,
          area: 'wellness',
          priority: 2,
          title: 'Drink some water',
          basis: `${day.waterMl} ml logged today, against your target of ${week.goals.waterMl} ml.`,
          link: '/wellness',
        });
      }
    }
  }

  // V2: an unsettled shared balance.
  if (src.sharedBalance) {
    const b = await src.sharedBalance();
    if (b && Math.abs(parseMoney(b.balance.replace('-', ''))) >= 100000) {
      out.push({
        id: `shared-balance:${today}`,
        area: 'shared',
        priority: 3,
        title: 'Settle up shared expenses',
        basis: `${b.balanceText}.`,
        link: '/shared-expenses',
      });
    }
  }

  return out.sort((a, b) => a.priority - b.priority);
}
