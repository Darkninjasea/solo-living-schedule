import {
  addDays,
  categoryName,
  isCategoryFor,
  monthRange,
  type Centavos,
  type FinanceSummaryResponse,
  type TransactionDTO,
  type TransactionsResponse,
  type TransactionType,
} from '@sls/shared';
import type {
  TransactionInput,
  TransactionListQuery,
  TransactionPatchInput,
} from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import {
  currentScope,
  mayChangeVisibility,
  visibleToCaller,
  type Visibility,
} from '../../lib/request-scope.ts';
import { AppError } from '../../utils/errors.ts';
import {
  cents,
  dbDateToLocal,
  linkedRecord,
  localDateToDb,
  money,
  toPaymentMethodDTO,
} from './finance-common.ts';
import type { PaymentMethodService } from './payment-methods.service.ts';

export const transactionInclude = {
  paymentMethod: true,
  billPayment: { select: { id: true, bill: { select: { id: true, name: true } } } },
} satisfies Prisma.TransactionInclude;
export type TransactionRow = Prisma.TransactionGetPayload<{ include: typeof transactionInclude }>;

const linkedMessage =
  'This expense was recorded by paying a bill. Change or undo the payment from Bills & Payments.';

/** Cells that start like a formula are prefixed so spreadsheets show them as text. */
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * V2: who sees a new transaction. Money is private by default; what a partner records in the
 * owner's books is shared (they would otherwise lose sight of it at once).
 */
export function moneyVisibility(requested?: Visibility | null): Visibility {
  if (currentScope()?.role === 'PARTNER') return 'SHARED';
  return requested ?? 'PRIVATE';
}

export class TransactionService {
  constructor(
    private readonly ctx: AppContext,
    private readonly paymentMethods: PaymentMethodService,
  ) {}

  toDTO(row: TransactionRow): TransactionDTO {
    return {
      id: row.id,
      type: row.type,
      amount: row.amount.toFixed(2),
      category: row.category,
      categoryName: categoryName(row.category),
      date: dbDateToLocal(row.occurredOn),
      description: row.description,
      notes: row.notes,
      paymentMethod: toPaymentMethodDTO(row.paymentMethod),
      source: row.source,
      bill: row.billPayment
        ? {
            id: row.billPayment.bill.id,
            name: row.billPayment.bill.name,
            paymentId: row.billPayment.id,
          }
        : null,
      visibility: row.visibility,
      sharedExpenseId: row.sharedExpenseId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async getRow(userId: string, id: string): Promise<TransactionRow> {
    const row = await this.ctx.prisma.transaction.findFirst({
      where: { id, userId, ...visibleToCaller() },
      include: transactionInclude,
    });
    if (!row) throw AppError.notFound('Transaction not found');
    return row;
  }

  async get(userId: string, id: string): Promise<TransactionDTO> {
    return this.toDTO(await this.getRow(userId, id));
  }

  private where(userId: string, q: Partial<TransactionListQuery>): Prisma.TransactionWhereInput {
    return {
      userId,
      ...visibleToCaller(),
      ...(q.from || q.to
        ? {
            occurredOn: {
              ...(q.from ? { gte: localDateToDb(q.from) } : {}),
              ...(q.to ? { lte: localDateToDb(q.to) } : {}),
            },
          }
        : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(q.category ? { category: q.category } : {}),
      ...(q.paymentMethodId ? { paymentMethodId: q.paymentMethodId } : {}),
      ...(q.q ? { description: { contains: q.q } } : {}),
    };
  }

  async list(userId: string, query: TransactionListQuery): Promise<TransactionsResponse> {
    const where = this.where(userId, query);
    const [total, rows, sums] = await Promise.all([
      this.ctx.prisma.transaction.count({ where }),
      this.ctx.prisma.transaction.findMany({
        where,
        include: transactionInclude,
        orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.ctx.prisma.transaction.groupBy({ by: ['type'], where, _sum: { amount: true } }),
    ]);
    const sumOf = (type: TransactionType) => {
      const s = sums.find((r) => r.type === type)?._sum.amount;
      return s ? cents(s) : 0;
    };
    const income = sumOf('INCOME');
    const expenses = sumOf('EXPENSE');
    return {
      items: rows.map((r) => this.toDTO(r)),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      totals: { income: money(income), expenses: money(expenses), net: money(income - expenses) },
    };
  }

  async create(userId: string, input: TransactionInput): Promise<TransactionDTO> {
    const paymentMethodId = await this.paymentMethods.resolve(userId, input.paymentMethodId);
    const row = await this.ctx.prisma.transaction.create({
      data: {
        userId,
        type: input.type,
        amount: input.amount,
        category: input.category,
        occurredOn: localDateToDb(input.date),
        description: input.description,
        notes: input.notes ?? null,
        paymentMethodId: paymentMethodId ?? null,
        source: 'MANUAL',
        visibility: moneyVisibility(input.visibility),
      },
      include: transactionInclude,
    });
    return this.toDTO(row);
  }

  async update(userId: string, id: string, patch: TransactionPatchInput): Promise<TransactionDTO> {
    const row = await this.getRow(userId, id);
    if (row.source === 'BILL_PAYMENT') throw linkedRecord(linkedMessage);
    const type = patch.type ?? row.type;
    const category = patch.category ?? row.category;
    if (!isCategoryFor(type, category)) {
      throw AppError.invalidField('category', 'Choose a category for this kind of entry');
    }
    const data: Prisma.TransactionUncheckedUpdateInput = { type, category };
    if (patch.amount !== undefined) data.amount = patch.amount;
    if (patch.date !== undefined) data.occurredOn = localDateToDb(patch.date);
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.notes !== undefined) data.notes = patch.notes;
    if (patch.visibility !== undefined && patch.visibility !== row.visibility) {
      if (!mayChangeVisibility()) {
        throw AppError.forbidden('Only the owner of this record can change who sees it.');
      }
      data.visibility = patch.visibility;
    }
    if (patch.paymentMethodId !== undefined) {
      data.paymentMethodId =
        (await this.paymentMethods.resolve(userId, patch.paymentMethodId)) ?? null;
    }
    const updated = await this.ctx.prisma.transaction.update({
      where: { id: row.id },
      data,
      include: transactionInclude,
    });
    return this.toDTO(updated);
  }

  async remove(userId: string, id: string): Promise<void> {
    const row = await this.getRow(userId, id);
    if (row.source === 'BILL_PAYMENT') throw linkedRecord(linkedMessage);
    await this.ctx.prisma.transaction.deleteMany({
      where: { id: row.id, userId, ...visibleToCaller() },
    });
  }

  /** Amounts in a month, for budgets and charts. */
  async monthRows(userId: string, month: string) {
    const { start, end } = monthRange(month);
    const rows = await this.ctx.prisma.transaction.findMany({
      where: {
        userId,
        ...visibleToCaller(),
        occurredOn: { gte: localDateToDb(start), lte: localDateToDb(end) },
      },
      select: { type: true, amount: true, category: true, occurredOn: true, source: true },
    });
    return rows.map((r) => ({
      type: r.type,
      amount: cents(r.amount),
      category: r.category,
      date: dbDateToLocal(r.occurredOn),
      source: r.source,
    }));
  }

  async summary(userId: string, month: string): Promise<FinanceSummaryResponse> {
    const rows = await this.monthRows(userId, month);
    const { start, days } = monthRange(month);
    let income = 0;
    let expenses = 0;
    const byCategory = new Map<string, Centavos>();
    const byDay = new Map<string, { income: Centavos; expenses: Centavos }>();
    for (const r of rows) {
      const day = byDay.get(r.date) ?? { income: 0, expenses: 0 };
      if (r.type === 'INCOME') {
        income += r.amount;
        day.income += r.amount;
      } else {
        expenses += r.amount;
        day.expenses += r.amount;
        byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + r.amount);
      }
      byDay.set(r.date, day);
    }
    return {
      month,
      totals: { income: money(income), expenses: money(expenses), net: money(income - expenses) },
      byCategory: [...byCategory.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([category, amount]) => ({
          category,
          name: categoryName(category),
          amount: money(amount),
        })),
      byDay: Array.from({ length: days }, (_, i) => {
        const date = addDays(start, i);
        const d = byDay.get(date) ?? { income: 0, expenses: 0 };
        return { date, income: money(d.income), expenses: money(d.expenses) };
      }),
    };
  }

  /** CSV of every transaction in the range, oldest first. Expenses are negative amounts. */
  async exportCsv(userId: string, from: string, to: string): Promise<string> {
    const rows = await this.ctx.prisma.transaction.findMany({
      where: this.where(userId, { from, to }),
      include: transactionInclude,
      orderBy: [{ occurredOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const header = [
      'Date',
      'Type',
      'Category',
      'Description',
      'Amount (PHP)',
      'Payment method',
      'Bill',
      'Notes',
    ];
    const lines = rows.map((r) => {
      const amount = cents(r.amount);
      return [
        dbDateToLocal(r.occurredOn),
        r.type === 'INCOME' ? 'Income' : 'Expense',
        csvCell(categoryName(r.category)),
        csvCell(r.description),
        money(r.type === 'INCOME' ? amount : -amount),
        csvCell(r.paymentMethod?.name ?? ''),
        csvCell(r.billPayment?.bill.name ?? ''),
        csvCell(r.notes ?? ''),
      ].join(',');
    });
    // A byte-order mark so spreadsheet apps read the peso sign and accents as UTF-8.
    return `\uFEFF${[header.join(','), ...lines].join('\r\n')}\r\n`;
  }
}
