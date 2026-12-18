import {
  formatPeso,
  ledgerBalance,
  parseMoney,
  percentOf,
  runningBalances,
  savingsMilestones,
  todayLocal,
  type SavingsEntryDTO,
  type SavingsEntryResponse,
  type SavingsGoalDTO,
  type SavingsGoalDetailResponse,
  type SavingsGoalsResponse,
  type SavingsProgressWidgetData,
} from '@sls/shared';
import type { SavingsEntryInput, SavingsGoalInput, SavingsGoalPatchInput } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { AppError } from '../../utils/errors.ts';
import type { NotificationService } from '../notifications/notifications.service.ts';
import {
  cents,
  centsOrNull,
  dbDateToLocal,
  linkedRecord,
  localDateToDb,
  money,
  moneyOrNull,
} from './finance-common.ts';

const goalInclude = {
  entries: {
    select: { id: true, type: true, amount: true, occurredOn: true, note: true, createdAt: true },
  },
} satisfies Prisma.SavingsGoalInclude;
type GoalRow = Prisma.SavingsGoalGetPayload<{ include: typeof goalInclude }>;

function ledger(row: GoalRow) {
  return row.entries.map((e) => ({
    id: e.id,
    type: e.type,
    amount: cents(e.amount),
    date: dbDateToLocal(e.occurredOn),
    note: e.note,
    createdAt: e.createdAt.toISOString(),
  }));
}

/**
 * Savings goals and their ledger. A balance is never stored or overwritten: it is always the
 * sum of the goal's contributions minus its withdrawals.
 */
export class SavingsService {
  constructor(
    private readonly ctx: AppContext,
    private readonly notifications: NotificationService,
  ) {}

  toDTO(row: GoalRow): SavingsGoalDTO {
    const entries = ledger(row);
    const balance = ledgerBalance(entries);
    const target = centsOrNull(row.targetAmount);
    return {
      id: row.id,
      name: row.name,
      targetAmount: moneyOrNull(target),
      targetDate: row.targetDate ? dbDateToLocal(row.targetDate) : null,
      isEmergencyFund: row.isEmergencyFund,
      balance: money(balance),
      percent: target ? percentOf(balance, target) : null,
      milestones: savingsMilestones(entries, target),
      archived: row.archivedAt !== null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async getRow(userId: string, id: string): Promise<GoalRow> {
    const row = await this.ctx.prisma.savingsGoal.findFirst({
      where: { id, userId },
      include: goalInclude,
    });
    if (!row) throw AppError.notFound('Savings goal not found');
    return row;
  }

  async list(userId: string, archived = false): Promise<SavingsGoalsResponse> {
    const rows = await this.ctx.prisma.savingsGoal.findMany({
      where: { userId, archivedAt: archived ? { not: null } : null },
      include: goalInclude,
      orderBy: [{ isEmergencyFund: 'desc' }, { createdAt: 'asc' }],
    });
    const goals = rows.map((r) => this.toDTO(r));
    const totalSaved = rows.reduce((sum, r) => sum + ledgerBalance(ledger(r)), 0);
    return { goals, totalSaved: money(totalSaved) };
  }

  async detail(userId: string, id: string): Promise<SavingsGoalDetailResponse> {
    const row = await this.getRow(userId, id);
    return { goal: this.toDTO(row), entries: this.entryDTOs(row).reverse() };
  }

  private entryDTOs(row: GoalRow): SavingsEntryDTO[] {
    return runningBalances(ledger(row)).map((e) => ({
      id: e.id,
      goalId: row.id,
      type: e.type,
      amount: money(e.amount),
      date: e.date,
      note: e.note,
      balanceAfter: money(e.balanceAfter),
      createdAt: e.createdAt,
    }));
  }

  async create(userId: string, input: SavingsGoalInput): Promise<SavingsGoalDTO> {
    const row = await this.ctx.prisma.savingsGoal.create({
      data: {
        userId,
        name: input.name,
        targetAmount: input.targetAmount ?? null,
        targetDate: input.targetDate ? localDateToDb(input.targetDate) : null,
        isEmergencyFund: input.isEmergencyFund,
      },
      include: goalInclude,
    });
    return this.toDTO(row);
  }

  async update(userId: string, id: string, patch: SavingsGoalPatchInput, now: Date = new Date()) {
    const row = await this.getRow(userId, id);
    const data: Prisma.SavingsGoalUpdateInput = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.targetAmount !== undefined) data.targetAmount = patch.targetAmount;
    if (patch.targetDate !== undefined)
      data.targetDate = patch.targetDate ? localDateToDb(patch.targetDate) : null;
    if (patch.isEmergencyFund !== undefined) data.isEmergencyFund = patch.isEmergencyFund;
    if (patch.archived !== undefined)
      data.archivedAt = patch.archived ? (row.archivedAt ?? now) : null;
    const updated = await this.ctx.prisma.savingsGoal.update({
      where: { id: row.id },
      data,
      include: goalInclude,
    });
    return this.toDTO(updated);
  }

  async remove(userId: string, id: string): Promise<void> {
    const row = await this.getRow(userId, id);
    if (row.entries.length > 0) {
      throw linkedRecord('This goal has savings history. Archive it instead to keep the record.');
    }
    await this.ctx.prisma.savingsGoal.deleteMany({ where: { id: row.id, userId } });
  }

  /**
   * Records a contribution or withdrawal. The goal row is locked for the check and the insert,
   * so two withdrawals at once can't take out more than the balance.
   */
  async addEntry(
    userId: string,
    input: SavingsEntryInput,
    now: Date = new Date(),
  ): Promise<SavingsEntryResponse> {
    const before = await this.getRow(userId, input.goalId);
    if (before.archivedAt) throw linkedRecord('This goal is archived. Restore it to add to it.');
    if (input.date > todayLocal(now, this.ctx.config.timezone)) {
      throw AppError.invalidField('date', "The date can't be in the future");
    }
    const entryId = await this.ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM savings_goals WHERE id = ${before.id} FOR UPDATE`;
      const sums = await tx.savingsEntry.groupBy({
        by: ['type'],
        where: { goalId: before.id },
        _sum: { amount: true },
      });
      const sum = (type: 'CONTRIBUTION' | 'WITHDRAWAL') => {
        const value = sums.find((s) => s.type === type)?._sum.amount;
        return value ? cents(value) : 0;
      };
      const balance = sum('CONTRIBUTION') - sum('WITHDRAWAL');
      if (input.type === 'WITHDRAWAL' && parseMoney(input.amount) > balance) {
        throw new AppError(
          409,
          'INSUFFICIENT_SAVINGS',
          `You can withdraw at most ${formatPeso(Math.max(0, balance))} from this goal.`,
        );
      }
      const entry = await tx.savingsEntry.create({
        data: {
          userId,
          goalId: before.id,
          type: input.type,
          amount: input.amount,
          occurredOn: localDateToDb(input.date),
          note: input.note ?? null,
        },
      });
      return entry.id;
    });

    const after = await this.getRow(userId, input.goalId);
    const goal = this.toDTO(after);
    await this.notifyMilestones(userId, this.toDTO(before), goal, now);
    const entry = this.entryDTOs(after).find((e) => e.id === entryId)!;
    return { entry, goal };
  }

  /** Event-based automation: a milestone reached for the first time becomes a notification. */
  private async notifyMilestones(
    userId: string,
    before: SavingsGoalDTO,
    after: SavingsGoalDTO,
    now: Date,
  ) {
    const newly = after.milestones.filter(
      (m) => m.reachedOn && !before.milestones.find((b) => b.percent === m.percent)?.reachedOn,
    );
    if (newly.length === 0) return;
    const top = newly[newly.length - 1]!;
    await this.notifications.createMany([
      {
        userId,
        type: 'SAVINGS_MILESTONE',
        title:
          top.percent === 100
            ? `${after.name}: goal reached`
            : `${after.name}: ${top.percent}% of the goal saved`,
        body: `${formatPeso(parseMoney(after.balance))} saved`,
        link: '/savings',
        sourceType: 'savings-goal',
        sourceId: after.id,
        dedupeKey: `savings:${after.id}:${top.percent}`,
        scheduledFor: now,
      },
    ]);
  }

  async progress(userId: string): Promise<SavingsProgressWidgetData> {
    const { goals, totalSaved } = await this.list(userId, false);
    return {
      totalSaved,
      goals: goals.slice(0, 4).map((g) => ({
        id: g.id,
        name: g.name,
        balance: g.balance,
        targetAmount: g.targetAmount,
        percent: g.percent,
        isEmergencyFund: g.isEmergencyFund,
      })),
    };
  }
}
