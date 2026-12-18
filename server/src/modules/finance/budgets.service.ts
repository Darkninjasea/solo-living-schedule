import {
  BUDGET_ALERT_LEVELS,
  budgetAlertsReached,
  categoryName,
  computeBudget,
  formatPeso,
  parseMoney,
  todayLocal,
  type BudgetResponse,
  type BudgetStatus,
  type ExpenseCategory,
} from '@sls/shared';
import type { BudgetInput } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { NewNotification } from '../notifications/notifications.service.ts';
import type { BillService } from './bills.service.ts';
import { cents, centsOrNull, money, moneyOrNull } from './finance-common.ts';
import type { TransactionService } from './transactions.service.ts';

function alertLevels(stored: unknown): number[] {
  if (!Array.isArray(stored)) return [...BUDGET_ALERT_LEVELS];
  return stored.filter((l): l is number => (BUDGET_ALERT_LEVELS as readonly number[]).includes(l));
}

export class BudgetService {
  constructor(
    private readonly ctx: AppContext,
    private readonly transactions: TransactionService,
    private readonly bills: BillService,
  ) {}

  currentMonth(now: Date = new Date()): string {
    return todayLocal(now, this.ctx.config.timezone).slice(0, 7);
  }

  /** The month's plan and where it stands. Without a saved plan, nothing is reserved or limited. */
  async get(userId: string, month: string, now: Date = new Date()): Promise<BudgetResponse> {
    const [budget, rows, reservedBills] = await Promise.all([
      this.ctx.prisma.budget.findUnique({
        where: { userId_month: { userId, month } },
        include: { categories: true },
      }),
      this.transactions.monthRows(userId, month),
      this.bills.reservedForMonth(userId, month),
    ]);
    const lines = (budget?.categories ?? [])
      .map((c) => ({
        category: c.category as ExpenseCategory,
        limit: centsOrNull(c.limitAmount),
        reserved: c.reserved,
      }))
      .sort((a, b) => a.category.localeCompare(b.category));
    const actualIncome = rows.filter((r) => r.type === 'INCOME').reduce((s, r) => s + r.amount, 0);
    const status = computeBudget({
      month,
      today: todayLocal(now, this.ctx.config.timezone),
      plannedIncome: budget ? centsOrNull(budget.plannedIncome) : null,
      actualIncome,
      plannedSavings: budget ? cents(budget.plannedSavings) : 0,
      lines,
      reservedBills,
      expenses: rows.filter((r) => r.type === 'EXPENSE'),
    });
    const levels = budget ? alertLevels(budget.alertLevels) : [];
    return {
      month,
      configured: Boolean(budget),
      plannedIncome: budget ? moneyOrNull(centsOrNull(budget.plannedIncome)) : null,
      plannedSavings: money(budget ? cents(budget.plannedSavings) : 0),
      alertLevels: budget ? levels : [...BUDGET_ALERT_LEVELS],
      lines: status.lines.map((l) => ({
        category: l.category,
        name: categoryName(l.category),
        limit: moneyOrNull(l.limit),
        reserved: l.reserved,
        spent: money(l.spent),
        percent: l.percent,
      })),
      status: this.statusDTO(status, actualIncome),
      alerts: budgetAlertsReached(status, levels).map((a) => ({
        ...a,
        name: a.scope === 'overall' ? 'Living budget' : categoryName(a.scope),
      })),
    };
  }

  private statusDTO(s: BudgetStatus, actualIncome: number): BudgetResponse['status'] {
    return {
      income: money(s.income),
      incomeSource: s.incomeSource,
      actualIncome: money(actualIncome),
      reservedBills: money(s.reservedBills),
      plannedSavings: money(s.plannedSavings),
      reservedEssentials: money(s.reservedEssentials),
      availableLiving: money(s.availableLiving),
      spentLiving: money(s.spentLiving),
      remaining: money(s.remaining),
      totalExpenses: money(s.totalExpenses),
      billPayments: money(s.billPayments),
      savingsSetAside: money(s.savingsSetAside),
      percentUsed: s.percentUsed,
      daysLeft: s.daysLeft,
      dailyAllowance: moneyOrNull(s.dailyAllowance),
      spentToday: money(s.spentToday),
      leftToday: moneyOrNull(s.leftToday),
      overspent: s.overspent,
    };
  }

  /** Saves the month's plan (creating or replacing it) in one database transaction. */
  async save(userId: string, input: BudgetInput, now: Date = new Date()): Promise<BudgetResponse> {
    await this.ctx.prisma.$transaction(async (tx) => {
      const budget = await tx.budget.upsert({
        where: { userId_month: { userId, month: input.month } },
        create: {
          userId,
          month: input.month,
          plannedIncome: input.plannedIncome ?? null,
          plannedSavings: input.plannedSavings,
          alertLevels: input.alertLevels,
        },
        update: {
          plannedIncome: input.plannedIncome ?? null,
          plannedSavings: input.plannedSavings,
          alertLevels: input.alertLevels,
        },
      });
      await tx.budgetCategory.deleteMany({ where: { budgetId: budget.id } });
      if (input.lines.length > 0) {
        await tx.budgetCategory.createMany({
          data: input.lines.map((l) => ({
            budgetId: budget.id,
            category: l.category,
            limitAmount: l.limit ?? null,
            reserved: l.reserved,
          })),
        });
      }
    });
    return this.get(userId, input.month, now);
  }

  /** Budget alerts reached this month (condition-based; each level is sent once per month). */
  async alertNotices(userId: string, now: Date): Promise<NewNotification[]> {
    const month = this.currentMonth(now);
    const exists = await this.ctx.prisma.budget.count({ where: { userId, month } });
    if (exists === 0) return [];
    const budget = await this.get(userId, month, now);
    return budget.alerts.map((a) => {
      const line = budget.lines.find((l) => l.category === a.scope);
      const over = a.level >= 100;
      const body =
        a.scope === 'overall'
          ? `${formatPeso(parseMoney(budget.status.spentLiving))} of ${formatPeso(parseMoney(budget.status.availableLiving))} spent this month`
          : `${formatPeso(parseMoney(line?.spent ?? '0'))} of ${formatPeso(parseMoney(line?.limit ?? '0'))} spent on ${a.name}`;
      return {
        userId,
        type: 'BUDGET_ALERT' as const,
        title: over ? `${a.name} budget used up` : `${a.name}: ${a.level}% of the budget used`,
        body,
        link: '/budget',
        sourceType: 'budget',
        sourceId: month,
        dedupeKey: `budget:${month}:${a.scope}:${a.level}`,
        scheduledFor: now,
      };
    });
  }
}
