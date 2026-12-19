import type { Request } from 'express';
import {
  categoryName,
  formatPeso,
  monthRange,
  parseMoney,
  sharedBalance,
  splitShares,
  todayLocal,
  type Centavos,
  type SettlementDTO,
  type SharedExpenseDTO,
  type SharedExpensesResponse,
  type SharedPersonDTO,
  type SplitKind,
} from '@sls/shared';
import type { SettlementInput, SharedExpenseInput, SharedExpensePatchInput } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import {
  AUDIT_ACTIONS,
  type AuditAction,
  type AuditService,
} from '../../services/audit.service.ts';
import { AppError } from '../../utils/errors.ts';
import type { CollaborationService } from '../partner/collab.service.ts';
import type { Pair, TogetherService } from '../partner/together.service.ts';
import { cents, dbDateToLocal, localDateToDb, money } from './finance-common.ts';

const person = { select: { id: true, displayName: true } } as const;
const include = {
  paidBy: person,
  createdBy: person,
  transactions: { select: { userId: true } },
} satisfies Prisma.SharedExpenseInclude;
type Row = Prisma.SharedExpenseGetPayload<{ include: typeof include }>;
const settlementInclude = {
  from: person,
  to: person,
  createdBy: person,
} satisfies Prisma.ExpenseSettlementInclude;
type SettlementRow = Prisma.ExpenseSettlementGetPayload<{ include: typeof settlementInclude }>;

interface Ready extends Pair {
  ownerId: string;
  partnerId: string;
  other: NonNullable<Pair['other']>;
}

/**
 * V2: expenses two partners share, how they're split, and settling up. The ledger belongs to the
 * pair (the workspace owner and the partner), so it reads the same from either person's space.
 * It is separate from each person's own books: a share goes into someone's own expenses only
 * when they add it themselves.
 */
export class SharedExpenseService {
  constructor(
    private readonly ctx: AppContext,
    private readonly together: TogetherService,
    private readonly audit: AuditService,
    private readonly collab: CollaborationService,
  ) {}

  private get prisma() {
    return this.ctx.prisma;
  }

  private async pairOf(userId: string): Promise<Pair> {
    return this.together.pair(userId);
  }

  private ready(pair: Pair, write: boolean): Ready {
    if (!pair.other || !pair.ownerId || !pair.partnerId) {
      throw AppError.conflict('Shared expenses are for two: invite a partner first.');
    }
    if (write && pair.myRole === 'PARTNER' && !pair.permissions?.['expenses.share']) {
      throw AppError.forbidden(
        `${pair.other.displayName} hasn't given your account permission to add shared expenses.`,
      );
    }
    return pair as Ready;
  }

  private who(pair: Ready, id: string): SharedPersonDTO {
    const p = id === pair.me.id ? pair.me : pair.other;
    return { id, displayName: p.displayName, isMe: id === pair.me.id };
  }

  private sharesOf(row: {
    ownerId: string;
    partnerId: string;
    ownerShare: Prisma.Decimal;
    partnerShare: Prisma.Decimal;
  }) {
    return { [row.ownerId]: cents(row.ownerShare), [row.partnerId]: cents(row.partnerShare) };
  }

  private toDTO(pair: Ready, row: Row): SharedExpenseDTO {
    const shares = this.sharesOf(row);
    const me = pair.me.id;
    const mine = shares[me] ?? 0;
    const theirs = shares[pair.other.id] ?? 0;
    const effect = row.paidById === me ? theirs : -mine;
    return {
      id: row.id,
      date: dbDateToLocal(row.occurredOn),
      description: row.description,
      category: row.category,
      categoryName: categoryName(row.category),
      amount: row.amount.toFixed(2),
      split: row.split,
      payerPercent: row.payerPercent,
      paidBy: this.who(pair, row.paidById),
      createdBy: row.createdBy ? this.who(pair, row.createdBy.id) : this.who(pair, row.ownerId),
      myShare: money(mine),
      theirShare: money(theirs),
      effect: money(effect),
      inMyBooks: row.transactions.some((t) => t.userId === me),
      inTheirBooks: row.transactions.some((t) => t.userId === pair.other.id),
      notes: row.notes,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private settlementDTO(pair: Ready, row: SettlementRow): SettlementDTO {
    return {
      id: row.id,
      date: dbDateToLocal(row.occurredOn),
      amount: row.amount.toFixed(2),
      from: this.who(pair, row.fromId),
      to: this.who(pair, row.toId),
      note: row.note,
      createdBy: this.who(pair, row.createdById ?? row.fromId),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private pairWhere(pair: Ready) {
    return { ownerId: pair.ownerId, partnerId: pair.partnerId };
  }

  /** Just the balance and its sentence (the dashboard and suggestions), or null without a partner. */
  async balanceOf(userId: string): Promise<{ balance: string; balanceText: string } | null> {
    const pair = await this.pairOf(userId);
    if (!pair.other || !pair.ownerId || !pair.partnerId) return null;
    const b = await this.balance(pair as Ready);
    return { balance: money(b), balanceText: this.balanceText(pair as Ready, b) };
  }

  /** Balance over the pair's whole history; positive when the other person owes the viewer. */
  async balance(pair: Ready): Promise<Centavos> {
    const [expenses, settlements] = await Promise.all([
      this.prisma.sharedExpense.findMany({
        where: this.pairWhere(pair),
        select: {
          ownerId: true,
          partnerId: true,
          paidById: true,
          ownerShare: true,
          partnerShare: true,
        },
      }),
      this.prisma.expenseSettlement.findMany({
        where: this.pairWhere(pair),
        select: { fromId: true, amount: true },
      }),
    ]);
    return sharedBalance(
      pair.me.id,
      expenses.map((e) => ({ paidById: e.paidById, shares: this.sharesOf(e) })),
      settlements.map((s) => ({ fromId: s.fromId, amount: cents(s.amount) })),
    );
  }

  private balanceText(pair: Ready, balance: Centavos): string {
    const name = pair.other.displayName.split(' ')[0] || pair.other.displayName;
    if (balance === 0) return 'You’re all settled up';
    return balance > 0
      ? `${name} owes you ${formatPeso(balance)}`
      : `You owe ${name} ${formatPeso(-balance)}`;
  }

  async list(
    userId: string,
    month: string | undefined,
    now = new Date(),
  ): Promise<SharedExpensesResponse> {
    const pair = await this.pairOf(userId);
    const current = month ?? todayLocal(now, this.ctx.config.timezone).slice(0, 7);
    if (!pair.other || !pair.ownerId || !pair.partnerId) {
      return {
        connected: false,
        me: null,
        other: null,
        balance: '0.00',
        balanceText: '',
        mayEdit: false,
        month: current,
        items: [],
        settlements: [],
        monthTotals: { total: '0.00', mine: '0.00', theirs: '0.00' },
        byCategory: [],
      };
    }
    const ready = pair as Ready;
    const { start, end } = monthRange(current);
    const inMonth = { gte: localDateToDb(start), lte: localDateToDb(end) };
    const [rows, settlements, balance] = await Promise.all([
      this.prisma.sharedExpense.findMany({
        where: { ...this.pairWhere(ready), occurredOn: inMonth },
        include,
        orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.expenseSettlement.findMany({
        where: { ...this.pairWhere(ready), occurredOn: inMonth },
        include: settlementInclude,
        orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
      }),
      this.balance(ready),
    ]);
    const items = rows.map((r) => this.toDTO(ready, r));
    let total = 0;
    let mine = 0;
    let theirs = 0;
    const byCategory = new Map<string, Centavos>();
    for (const r of rows) {
      const shares = this.sharesOf(r);
      total += cents(r.amount);
      mine += shares[ready.me.id] ?? 0;
      theirs += shares[ready.other.id] ?? 0;
      byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + cents(r.amount));
    }
    return {
      connected: true,
      me: this.who(ready, ready.me.id),
      other: this.who(ready, ready.other.id),
      balance: money(balance),
      balanceText: this.balanceText(ready, balance),
      mayEdit: ready.myRole !== 'PARTNER' || Boolean(ready.permissions?.['expenses.share']),
      month: current,
      items,
      settlements: settlements.map((s) => this.settlementDTO(ready, s)),
      monthTotals: { total: money(total), mine: money(mine), theirs: money(theirs) },
      byCategory: [...byCategory.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([category, amount]) => ({
          category,
          name: categoryName(category),
          amount: money(amount),
        })),
    };
  }

  private computeShares(
    pair: Ready,
    input: {
      amount: string;
      paidBy: 'ME' | 'THEM';
      split: SplitKind;
      payerPercent?: number | null;
      payerShare?: string | null;
    },
  ) {
    const amount = parseMoney(input.amount);
    const paidById = input.paidBy === 'ME' ? pair.me.id : pair.other.id;
    const payerShare =
      input.split === 'EXACT' && input.payerShare ? parseMoney(input.payerShare) : null;
    if (payerShare !== null && payerShare > amount) {
      throw AppError.invalidField('payerShare', 'A share can’t be more than the whole amount');
    }
    const { payer, other } = splitShares(amount, input.split, {
      payerPercent: input.split === 'PERCENT' ? (input.payerPercent ?? 50) : null,
      payerShare,
    });
    const ownerShare = paidById === pair.ownerId ? payer : other;
    const partnerShare = paidById === pair.ownerId ? other : payer;
    return {
      paidById,
      ownerShare: money(ownerShare),
      partnerShare: money(partnerShare),
      payerPercent: input.split === 'PERCENT' ? (input.payerPercent ?? 50) : null,
    };
  }

  private async row(pair: Ready, id: string): Promise<Row> {
    const row = await this.prisma.sharedExpense.findFirst({
      where: { id, ...this.pairWhere(pair) },
      include,
    });
    if (!row) throw AppError.notFound('Shared expense not found');
    return row;
  }

  private async record(
    pair: Ready,
    req: Request,
    action: AuditAction,
    id: string,
    metadata: Prisma.InputJsonObject,
  ) {
    await this.audit.record({
      action,
      userId: pair.me.id,
      subjectUserId: pair.ownerId,
      req,
      entityType: 'shared_expense',
      entityId: id,
      metadata,
    });
  }

  private async tell(pair: Ready, title: string | null, body: string | null, id: string) {
    await this.collab.refreshPair(pair.ownerId, pair.me.id, 'finance');
    if (!title) return;
    await this.collab.notifyPerson(pair.other.id, pair.me.id, pair.ownerId, {
      type: 'SHARED_EXPENSE',
      title,
      body,
      link: '/shared-expenses',
      sourceType: 'shared_expense',
      sourceId: id,
    });
  }

  /** The viewer's share as an expense in their own books (private, linked to the expense). */
  private async addShareToBooks(
    tx: Prisma.TransactionClient,
    pair: Ready,
    row: {
      id: string;
      category: string;
      occurredOn: Date;
      description: string;
      ownerShare: Prisma.Decimal;
      partnerShare: Prisma.Decimal;
      ownerId: string;
      partnerId: string;
    },
  ) {
    const share = this.sharesOf(row)[pair.me.id] ?? 0;
    if (share === 0) {
      throw AppError.invalidField('addToMyBooks', 'Your share of this expense is nothing');
    }
    await tx.transaction.create({
      data: {
        userId: pair.me.id,
        type: 'EXPENSE',
        amount: money(share),
        category: row.category,
        occurredOn: row.occurredOn,
        description: row.description.slice(0, 120),
        notes: `Your share of an expense shared with ${pair.other.displayName}`,
        source: 'MANUAL',
        visibility: 'PRIVATE',
        sharedExpenseId: row.id,
      },
    });
  }

  async create(userId: string, input: SharedExpenseInput, req: Request): Promise<SharedExpenseDTO> {
    const pair = this.ready(await this.pairOf(userId), true);
    const today = todayLocal(new Date(), this.ctx.config.timezone);
    if (input.date > today)
      throw AppError.invalidField('date', "An expense can't be in the future");
    const shares = this.computeShares(pair, input);
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.sharedExpense.create({
        data: {
          ...this.pairWhere(pair),
          paidById: shares.paidById,
          createdById: userId,
          occurredOn: localDateToDb(input.date),
          description: input.description,
          category: input.category,
          amount: input.amount,
          split: input.split,
          payerPercent: shares.payerPercent,
          ownerShare: shares.ownerShare,
          partnerShare: shares.partnerShare,
          notes: input.notes ?? null,
        },
      });
      if (input.addToMyBooks) await this.addShareToBooks(tx, pair, row);
      return tx.sharedExpense.findUniqueOrThrow({ where: { id: row.id }, include });
    });
    const dto = this.toDTO(pair, created);
    await this.record(pair, req, AUDIT_ACTIONS.sharedExpenseCreated, created.id, {
      title: created.description,
      amount: dto.amount,
    });
    await this.tell(
      pair,
      `${pair.me.displayName} added a shared expense: “${created.description}”`,
      `${formatPeso(parseMoney(dto.amount))}${dto.paidBy.isMe ? `, paid by ${pair.me.displayName}` : ', paid by you'}. Your share: ${formatPeso(parseMoney(dto.theirShare))}.`,
      created.id,
    );
    return dto;
  }

  async update(
    userId: string,
    id: string,
    patch: SharedExpensePatchInput,
    req: Request,
  ): Promise<SharedExpenseDTO> {
    const pair = this.ready(await this.pairOf(userId), true);
    const row = await this.row(pair, id);
    const data: Prisma.SharedExpenseUncheckedUpdateInput = {};
    if (patch.date !== undefined) {
      const today = todayLocal(new Date(), this.ctx.config.timezone);
      if (patch.date > today)
        throw AppError.invalidField('date', "An expense can't be in the future");
      data.occurredOn = localDateToDb(patch.date);
    }
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.category !== undefined) data.category = patch.category;
    if (patch.notes !== undefined) data.notes = patch.notes;
    const money_ =
      patch.amount !== undefined ||
      patch.paidBy !== undefined ||
      patch.split !== undefined ||
      patch.payerPercent !== undefined ||
      patch.payerShare !== undefined;
    if (money_) {
      if (row.transactions.length > 0) {
        throw AppError.conflict(
          'A share of this expense is already in someone’s own expenses. Delete the expense and add it again to change the amounts.',
        );
      }
      const paidByMe = row.paidById === pair.me.id;
      const currentPayerShare = row.paidById === row.ownerId ? row.ownerShare : row.partnerShare;
      const split = patch.split ?? row.split;
      const shares = this.computeShares(pair, {
        amount: patch.amount ?? row.amount.toFixed(2),
        paidBy: patch.paidBy ?? (paidByMe ? 'ME' : 'THEM'),
        split,
        payerPercent: patch.payerPercent ?? row.payerPercent,
        payerShare: patch.payerShare ?? (split === 'EXACT' ? currentPayerShare.toFixed(2) : null),
      });
      Object.assign(data, {
        amount: patch.amount ?? row.amount,
        split,
        paidById: shares.paidById,
        payerPercent: shares.payerPercent,
        ownerShare: shares.ownerShare,
        partnerShare: shares.partnerShare,
      });
    }
    const updated = await this.prisma.sharedExpense.update({
      where: { id: row.id },
      data,
      include,
    });
    await this.record(pair, req, AUDIT_ACTIONS.sharedExpenseUpdated, row.id, {
      title: updated.description,
    });
    await this.tell(pair, null, null, row.id);
    return this.toDTO(pair, updated);
  }

  async remove(userId: string, id: string, req: Request): Promise<void> {
    const pair = this.ready(await this.pairOf(userId), true);
    const row = await this.row(pair, id);
    // Shares already in someone's own books stay there (the link is cleared): their books are theirs.
    await this.prisma.sharedExpense.delete({ where: { id: row.id } });
    await this.record(pair, req, AUDIT_ACTIONS.sharedExpenseDeleted, row.id, {
      title: row.description,
      amount: row.amount.toFixed(2),
    });
    await this.tell(
      pair,
      `${pair.me.displayName} removed the shared expense “${row.description}”`,
      formatPeso(cents(row.amount)),
      row.id,
    );
  }

  /** Adds the viewer's share of an existing expense to their own books. */
  async addToMyBooks(userId: string, id: string): Promise<SharedExpenseDTO> {
    const pair = this.ready(await this.pairOf(userId), false);
    const row = await this.row(pair, id);
    if (row.transactions.some((t) => t.userId === userId)) {
      throw AppError.conflict('Your share is already in your expenses');
    }
    await this.prisma.$transaction((tx) => this.addShareToBooks(tx, pair, row));
    await this.tell(pair, null, null, row.id);
    return this.toDTO(pair, await this.row(pair, id));
  }

  async settle(userId: string, input: SettlementInput, req: Request): Promise<SettlementDTO> {
    const pair = this.ready(await this.pairOf(userId), true);
    const today = todayLocal(new Date(), this.ctx.config.timezone);
    if (input.date > today) throw AppError.invalidField('date', "A payment can't be in the future");
    const fromId = input.direction === 'I_PAID' ? pair.me.id : pair.other.id;
    const toId = fromId === pair.me.id ? pair.other.id : pair.me.id;
    const row = await this.prisma.expenseSettlement.create({
      data: {
        ...this.pairWhere(pair),
        fromId,
        toId,
        amount: input.amount,
        occurredOn: localDateToDb(input.date),
        note: input.note ?? null,
        createdById: userId,
      },
      include: settlementInclude,
    });
    const dto = this.settlementDTO(pair, row);
    await this.record(pair, req, AUDIT_ACTIONS.sharedExpenseSettled, row.id, {
      amount: dto.amount,
      fromId,
    });
    const after = await this.balance(pair);
    const peso = formatPeso(parseMoney(dto.amount));
    await this.tell(
      pair,
      fromId === pair.me.id
        ? `${pair.me.displayName} recorded paying you ${peso}`
        : `${pair.me.displayName} recorded that you paid ${peso}`,
      after === 0 ? 'You’re all settled up.' : null,
      row.id,
    );
    return dto;
  }

  async removeSettlement(userId: string, id: string, req: Request): Promise<void> {
    const pair = this.ready(await this.pairOf(userId), true);
    const row = await this.prisma.expenseSettlement.findFirst({
      where: { id, ...this.pairWhere(pair) },
    });
    if (!row) throw AppError.notFound('Payment not found');
    await this.prisma.expenseSettlement.delete({ where: { id: row.id } });
    await this.record(pair, req, AUDIT_ACTIONS.sharedSettlementDeleted, row.id, {
      amount: row.amount.toFixed(2),
    });
    await this.tell(pair, null, null, row.id);
  }
}
