import { addDays, type IntelligenceSource, type TaskDTO, type TransactionDTO } from '@sls/shared';
import type { AppContext } from '../../context.ts';
import type { Services } from '../../services/index.ts';

const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const money = (d: { toFixed(n: number): string }) => d.toFixed(2);

/** The owner's records as the shared report, automation and assistant code reads them. */
export function serverSource(
  ctx: AppContext,
  services: Omit<Services, 'intelligence'>,
  userId: string,
  weekStartsOn: 0 | 1,
): IntelligenceSource {
  const { prisma } = ctx;
  const s = services;
  return {
    timeZone: ctx.config.timezone,
    weekStartsOn,
    async transactions(from, to) {
      const items: TransactionDTO[] = [];
      for (let page = 1; ; page++) {
        const r = await s.transactions.list(userId, { from, to, page, pageSize: 100 });
        items.push(...r.items);
        if (page >= r.totalPages) break;
      }
      return items;
    },
    budget: (month) => s.budgets.get(userId, month),
    bills: () => s.bills.list(userId, 'active'),
    async billPayments(from, to) {
      const rows = await prisma.billPayment.findMany({
        where: { userId, paidOn: { gte: day(from), lte: day(to) } },
        include: { bill: { select: { name: true } } },
      });
      return rows.map((r) => ({
        billName: r.bill.name,
        dueDate: ymd(r.dueDate),
        paidOn: ymd(r.paidOn),
        amount: money(r.amount),
      }));
    },
    savingsGoals: async () => (await s.savings.list(userId, false)).goals,
    async savingsEntries(from, to) {
      const rows = await prisma.savingsEntry.findMany({
        where: { userId, occurredOn: { gte: day(from), lte: day(to) } },
      });
      return rows.map((r) => ({ type: r.type, amount: money(r.amount), date: ymd(r.occurredOn) }));
    },
    sleepLogs: (from, to) => s.sleep.list(userId, { from, to }),
    sleepGoal: () => s.sleep.goal(userId),
    async nutritionDays(from, to) {
      const rows = await prisma.foodLog.groupBy({
        by: ['date'],
        where: { userId, date: { gte: day(from), lte: day(to) } },
        _sum: {
          kcal: true,
          proteinTenths: true,
          carbsTenths: true,
          fatTenths: true,
          fiberTenths: true,
        },
        _count: { _all: true },
      });
      return rows.map((r) => ({
        date: ymd(r.date),
        entries: r._count._all,
        totals: {
          kcal: r._sum.kcal ?? 0,
          protein: (r._sum.proteinTenths ?? 0) / 10,
          carbs: (r._sum.carbsTenths ?? 0) / 10,
          fat: (r._sum.fatTenths ?? 0) / 10,
          fiber: (r._sum.fiberTenths ?? 0) / 10,
        },
      }));
    },
    nutritionTargets: () => s.nutrition.getTargets(userId),
    async mealPlans(from, to) {
      const items = [];
      // Meal-plan queries are limited in length; read long periods in chunks.
      for (let start = from; start <= to; start = addDays(start, 28)) {
        const end = addDays(start, 27) < to ? addDays(start, 27) : to;
        items.push(...(await s.mealPlans.range(userId, { from: start, to: end })).items);
      }
      return items;
    },
    async tasks() {
      const items: TaskDTO[] = [];
      for (let page = 1; page <= 20; page++) {
        const r = await s.tasks.list(userId, { status: 'all', page, pageSize: 200 });
        items.push(...r.items);
        if (page >= r.totalPages) break;
      }
      return items;
    },
    occurrences: async (from, to) =>
      (await s.schedules.listOccurrences(userId, from, addDays(to, 1))).occurrences,
    habits: () => s.habits.habits(userId),
    habitDays: (id, from, to) => s.habits.days(userId, id, from, to),
    inventory: async () => (await s.groceries.inventory(userId, {})).items,
    shoppingLists: () => s.groceries.lists(userId),
    recipes: () => s.recipes.list(userId, { favorite: undefined }),
    dayPlan: (date) => s.planning.optimize(userId, date),
    wellnessWeek: (date) => s.wellness.week(userId, date),
    async sharedBalance() {
      const r = await s.sharedExpenses.list(userId, undefined);
      return r.connected ? { balance: r.balance, balanceText: r.balanceText } : null;
    },
    mealSuggestions: (date, people) =>
      s.planning.suggestMeals(userId, date, { people, includeStock: true }),
    async sharedSummary() {
      const pair = await s.together.pair(userId);
      if (!pair.other || !pair.ownerId) return null;
      const other = pair.other;
      const [money, tasks, challenges, chores] = await Promise.all([
        s.sharedExpenses.list(userId, undefined),
        this.tasks(),
        s.challenges.list(userId),
        // Chores live in the owner's workspace; a partner sees them only with the permission.
        pair.myRole === 'OWNER' || pair.permissions?.['household.manage']
          ? s.household.list(pair.ownerId)
          : Promise.resolve([]),
      ]);
      const firstName = (n: string) => n.split(' ')[0] || n;
      const isOwner = pair.myRole === 'OWNER';
      return {
        partnerName: other.displayName,
        balanceText: money.balanceText,
        chores: chores
          .filter((c) => c.active)
          .map((c) => ({
            title: c.title,
            nextDue: c.nextDue,
            whose:
              c.nextTurn === 'ANYONE' || !c.nextTurn
                ? 'either of you'
                : (c.nextTurn === 'OWNER') === isOwner
                  ? 'yours'
                  : `${firstName(other.displayName)}’s`,
          })),
        tasksForMe: tasks
          .filter(
            (t) => !t.completedAt && t.assignee?.id === userId && t.createdBy?.id === other.id,
          )
          .map((t) => ({ title: t.title, dueDate: t.dueDate })),
        tasksForThem: tasks
          .filter((t) => !t.completedAt && t.assignee?.id === other.id)
          .map((t) => ({ title: t.title, dueDate: t.dueDate })),
        challenges: challenges.items.map((c) => ({
          title: c.title,
          status: c.status,
          days: c.days,
          myDays: c.participants.find((p) => p.person.id === userId)?.daysDone ?? 0,
          theirDays: c.participants.find((p) => p.person.id === other.id)?.daysDone ?? 0,
        })),
      };
    },
  };
}
