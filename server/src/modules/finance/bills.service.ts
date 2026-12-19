import {
  addDays,
  billCategoryName,
  billDueDates,
  billDueStatus,
  billExpenseCategory,
  formatPeso,
  isBillDueOn,
  monthRange,
  startOfLocalDay,
  todayLocal,
  type BillCategory,
  type BillDTO,
  type BillDetailResponse,
  type BillOccurrenceDTO,
  type BillPayResponse,
  type BillPaymentDTO,
  type BillSchedule,
  type Centavos,
  type UpcomingBillsWidgetData,
} from '@sls/shared';
import type { BillInput, BillPatchInput, BillPayInput } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import { isUniqueConstraintError, type Prisma } from '../../lib/prisma.ts';
import { AppError } from '../../utils/errors.ts';
import type { NewNotification } from '../notifications/notifications.service.ts';
import {
  cents,
  dbDateToLocal,
  linkedRecord,
  localDateToDb,
  money,
  toPaymentMethodDTO,
} from './finance-common.ts';
import type { PaymentMethodService } from './payment-methods.service.ts';
import {
  moneyVisibility,
  transactionInclude,
  type TransactionService,
} from './transactions.service.ts';

const billInclude = {
  paymentMethod: true,
  payments: { select: { id: true, dueDate: true, amount: true } },
} satisfies Prisma.BillInclude;
type BillRow = Prisma.BillGetPayload<{ include: typeof billInclude }>;

const paymentInclude = {
  paymentMethod: true,
  bill: { select: { name: true } },
} satisfies Prisma.BillPaymentInclude;
type PaymentRow = Prisma.BillPaymentGetPayload<{ include: typeof paymentInclude }>;

/** How far back unpaid due dates count as overdue. */
const OVERDUE_LOOKBACK_DAYS = 366;
const MAX_OVERDUE_LISTED = 12;
/** Reminders and overdue notices go out at 8:00 in the morning, Manila time. */
const NOTICE_HOUR_MS = 8 * 60 * 60 * 1000;

const alreadyPaid = (message: string) => new AppError(409, 'BILL_ALREADY_PAID', message);

export class BillService {
  constructor(
    private readonly ctx: AppContext,
    private readonly paymentMethods: PaymentMethodService,
    private readonly transactions: TransactionService,
  ) {}

  private get timeZone(): string {
    return this.ctx.config.timezone;
  }

  private today(now: Date): string {
    return todayLocal(now, this.timeZone);
  }

  private schedule(row: BillRow): BillSchedule {
    return {
      frequency: row.frequency,
      firstDueDate: dbDateToLocal(row.firstDueDate),
      endDate: row.endDate ? dbDateToLocal(row.endDate) : null,
    };
  }

  private paidByDate(row: BillRow): Map<string, { id: string; amount: Centavos }> {
    return new Map(
      row.payments.map((p) => [dbDateToLocal(p.dueDate), { id: p.id, amount: cents(p.amount) }]),
    );
  }

  private occurrence(row: BillRow, date: string, today: string): BillOccurrenceDTO {
    const paid = this.paidByDate(row).get(date);
    return {
      date,
      amount: paid ? money(paid.amount) : row.amount.toFixed(2),
      status: billDueStatus(date, today, Boolean(paid), row.reminderDaysBefore),
      paymentId: paid?.id ?? null,
    };
  }

  private unpaid(row: BillRow, from: string, to: string): string[] {
    const paid = this.paidByDate(row);
    return billDueDates(this.schedule(row), from, to).filter((d) => !paid.has(d));
  }

  toDTO(row: BillRow, now: Date = new Date()): BillDTO {
    const today = this.today(now);
    const overdueDates = row.active
      ? this.unpaid(row, addDays(today, -OVERDUE_LOOKBACK_DAYS), addDays(today, -1))
      : [];
    const next = row.active
      ? (overdueDates[0] ?? this.unpaid(row, today, addDays(today, 400))[0] ?? null)
      : null;
    return {
      id: row.id,
      name: row.name,
      category: row.category as BillCategory,
      categoryName: billCategoryName(row.category),
      amount: row.amount.toFixed(2),
      frequency: row.frequency,
      firstDueDate: dbDateToLocal(row.firstDueDate),
      endDate: row.endDate ? dbDateToLocal(row.endDate) : null,
      reminderDaysBefore: row.reminderDaysBefore,
      paymentMethod: toPaymentMethodDTO(row.paymentMethod),
      notes: row.notes,
      active: row.active,
      nextDue: next ? this.occurrence(row, next, today) : null,
      overdue: overdueDates.slice(-MAX_OVERDUE_LISTED).map((d) => this.occurrence(row, d, today)),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private paymentDTO(row: PaymentRow): BillPaymentDTO {
    return {
      id: row.id,
      billId: row.billId,
      billName: row.bill.name,
      dueDate: dbDateToLocal(row.dueDate),
      amount: row.amount.toFixed(2),
      paidOn: dbDateToLocal(row.paidOn),
      paymentMethod: toPaymentMethodDTO(row.paymentMethod),
      transactionId: row.transactionId,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async getRow(userId: string, id: string): Promise<BillRow> {
    const row = await this.ctx.prisma.bill.findFirst({
      where: { id, userId },
      include: billInclude,
    });
    if (!row) throw AppError.notFound('Bill not found');
    return row;
  }

  async list(
    userId: string,
    status: 'active' | 'archived' | 'all',
    now: Date = new Date(),
  ): Promise<BillDTO[]> {
    const rows = await this.ctx.prisma.bill.findMany({
      where: { userId, ...(status === 'all' ? {} : { active: status === 'active' }) },
      include: billInclude,
      orderBy: [{ name: 'asc' }],
    });
    const dtos = rows.map((r) => this.toDTO(r, now));
    // Overdue first, then by the next due date; bills with nothing left to pay last.
    return dtos.sort((a, b) => {
      const ad = a.nextDue?.date ?? '9999-12-31';
      const bd = b.nextDue?.date ?? '9999-12-31';
      return ad.localeCompare(bd) || a.name.localeCompare(b.name);
    });
  }

  async detail(userId: string, id: string, now: Date = new Date()): Promise<BillDetailResponse> {
    const row = await this.getRow(userId, id);
    const today = this.today(now);
    const payments = await this.ctx.prisma.billPayment.findMany({
      where: { billId: id, userId },
      include: paymentInclude,
      orderBy: [{ dueDate: 'desc' }],
    });
    const window = billDueDates(this.schedule(row), addDays(today, -92), addDays(today, 183));
    return {
      bill: this.toDTO(row, now),
      schedule: window.map((d) => this.occurrence(row, d, today)),
      payments: payments.map((p) => this.paymentDTO(p)),
    };
  }

  async create(userId: string, input: BillInput, now: Date = new Date()): Promise<BillDTO> {
    const paymentMethodId = await this.paymentMethods.resolve(userId, input.paymentMethodId);
    const row = await this.ctx.prisma.bill.create({
      data: {
        userId,
        name: input.name,
        category: input.category,
        amount: input.amount,
        frequency: input.frequency,
        firstDueDate: localDateToDb(input.firstDueDate),
        endDate: input.endDate ? localDateToDb(input.endDate) : null,
        reminderDaysBefore: input.reminderDaysBefore,
        paymentMethodId: paymentMethodId ?? null,
        notes: input.notes ?? null,
      },
      include: billInclude,
    });
    return this.toDTO(row, now);
  }

  /** Payments already made keep their own amounts; a new amount applies to unpaid due dates. */
  async update(
    userId: string,
    id: string,
    patch: BillPatchInput,
    now: Date = new Date(),
  ): Promise<BillDTO> {
    const row = await this.getRow(userId, id);
    const frequency = patch.frequency ?? row.frequency;
    const firstDueDate = patch.firstDueDate ?? dbDateToLocal(row.firstDueDate);
    const endDate =
      patch.endDate !== undefined ? patch.endDate : row.endDate ? dbDateToLocal(row.endDate) : null;
    if (frequency === 'ONE_TIME' && endDate) {
      throw AppError.invalidField('endDate', 'A one-time bill has no end date');
    }
    if (endDate && endDate < firstDueDate) {
      throw AppError.invalidField('endDate', 'The end date must be after the first due date');
    }
    const data: Prisma.BillUncheckedUpdateInput = {
      frequency,
      firstDueDate: localDateToDb(firstDueDate),
      endDate: endDate ? localDateToDb(endDate) : null,
    };
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.category !== undefined) data.category = patch.category;
    if (patch.amount !== undefined) data.amount = patch.amount;
    if (patch.reminderDaysBefore !== undefined) data.reminderDaysBefore = patch.reminderDaysBefore;
    if (patch.notes !== undefined) data.notes = patch.notes;
    if (patch.active !== undefined) data.active = patch.active;
    if (patch.paymentMethodId !== undefined) {
      data.paymentMethodId =
        (await this.paymentMethods.resolve(userId, patch.paymentMethodId)) ?? null;
    }
    const updated = await this.ctx.prisma.bill.update({
      where: { id: row.id },
      data,
      include: billInclude,
    });
    return this.toDTO(updated, now);
  }

  async remove(userId: string, id: string): Promise<void> {
    const row = await this.getRow(userId, id);
    if (row.payments.length > 0) {
      throw linkedRecord(
        'This bill has payment history. Archive it instead: reminders stop and the history stays.',
      );
    }
    await this.ctx.prisma.bill.deleteMany({ where: { id: row.id, userId } });
  }

  /**
   * Pays one due date: exactly one payment and one linked expense, written together in a
   * database transaction. The unique (bill, due date) key makes a second payment impossible,
   * even when two requests race.
   */
  async pay(
    userId: string,
    id: string,
    input: BillPayInput,
    now: Date = new Date(),
  ): Promise<BillPayResponse> {
    const row = await this.getRow(userId, id);
    if (!row.active) throw linkedRecord('This bill is archived. Turn it back on to pay it.');
    const today = this.today(now);
    const dto = this.toDTO(row, now);
    const dueDate = input.dueDate ?? dto.nextDue?.date;
    if (!dueDate) throw alreadyPaid(`Nothing is left to pay on "${row.name}".`);
    if (!isBillDueOn(this.schedule(row), dueDate)) {
      throw AppError.invalidField('dueDate', "That isn't one of this bill's due dates");
    }
    if (this.paidByDate(row).has(dueDate)) {
      throw alreadyPaid(`"${row.name}" due ${dueDate} is already paid.`);
    }
    const paidOn = input.paidOn ?? today;
    if (paidOn > today)
      throw AppError.invalidField('paidOn', "A payment date can't be in the future");
    const amount = input.amount ?? row.amount.toFixed(2);
    const paymentMethodId =
      input.paymentMethodId === undefined
        ? row.paymentMethodId
        : ((await this.paymentMethods.resolve(userId, input.paymentMethodId)) ?? null);

    try {
      const { payment, transaction } = await this.ctx.prisma.$transaction(async (tx) => {
        const transaction = await tx.transaction.create({
          data: {
            userId,
            type: 'EXPENSE',
            visibility: moneyVisibility(),
            amount,
            category: billExpenseCategory(row.category),
            occurredOn: localDateToDb(paidOn),
            description: row.name,
            notes: `Bill due ${dueDate}`,
            paymentMethodId,
            source: 'BILL_PAYMENT',
          },
        });
        const payment = await tx.billPayment.create({
          data: {
            userId,
            billId: row.id,
            dueDate: localDateToDb(dueDate),
            amount,
            paidOn: localDateToDb(paidOn),
            paymentMethodId,
            transactionId: transaction.id,
            note: input.note ?? null,
          },
          include: paymentInclude,
        });
        return { payment, transaction };
      });
      const [txRow, billRow] = await Promise.all([
        this.ctx.prisma.transaction.findUniqueOrThrow({
          where: { id: transaction.id },
          include: transactionInclude,
        }),
        this.getRow(userId, id),
      ]);
      return {
        payment: this.paymentDTO(payment),
        transaction: this.transactions.toDTO(txRow),
        bill: this.toDTO(billRow, now),
      };
    } catch (error) {
      if (isUniqueConstraintError(error))
        throw alreadyPaid(`"${row.name}" due ${dueDate} is already paid.`);
      throw error;
    }
  }

  /** Undoes a payment made by mistake: the payment and its expense go together. */
  async undoPayment(userId: string, billId: string, paymentId: string): Promise<void> {
    const payment = await this.ctx.prisma.billPayment.findFirst({
      where: { id: paymentId, billId, userId },
      select: { id: true, transactionId: true },
    });
    if (!payment) throw AppError.notFound('Payment not found');
    await this.ctx.prisma.$transaction([
      this.ctx.prisma.billPayment.delete({ where: { id: payment.id } }),
      this.ctx.prisma.transaction.delete({ where: { id: payment.transactionId } }),
    ]);
  }

  /**
   * Money reserved for bills in a month: every due date in the month, at the amount paid if it
   * was paid, otherwise at the bill's amount (archived bills only count what was paid).
   */
  async reservedForMonth(userId: string, month: string): Promise<Centavos> {
    const { start, end } = monthRange(month);
    const rows = await this.ctx.prisma.bill.findMany({ where: { userId }, include: billInclude });
    let total = 0;
    for (const row of rows) {
      const paid = this.paidByDate(row);
      for (const date of billDueDates(this.schedule(row), start, end)) {
        const payment = paid.get(date);
        if (payment) total += payment.amount;
        else if (row.active) total += cents(row.amount);
      }
    }
    return total;
  }

  async upcoming(
    userId: string,
    now: Date = new Date(),
    days = 14,
  ): Promise<UpcomingBillsWidgetData> {
    const today = this.today(now);
    const rows = await this.ctx.prisma.bill.findMany({
      where: { userId, active: true },
      include: billInclude,
    });
    const items: UpcomingBillsWidgetData['items'] = [];
    let overdueCount = 0;
    let dueNext7Days = 0;
    for (const row of rows) {
      for (const date of this.unpaid(
        row,
        addDays(today, -OVERDUE_LOOKBACK_DAYS),
        addDays(today, days),
      )) {
        const status = billDueStatus(date, today, false, row.reminderDaysBefore);
        if (status === 'overdue') overdueCount++;
        if (date >= today && date <= addDays(today, 6)) dueNext7Days += cents(row.amount);
        items.push({ billId: row.id, name: row.name, date, amount: row.amount.toFixed(2), status });
      }
    }
    items.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    return { items: items.slice(0, 6), overdueCount, dueNext7Days: money(dueNext7Days) };
  }

  /** Reminder and overdue notices whose time (8:00 Manila) falls in (from, to]. */
  async notices(userId: string, from: Date, to: Date): Promise<NewNotification[]> {
    const tz = this.timeZone;
    const rows = await this.ctx.prisma.bill.findMany({
      where: { userId, active: true },
      include: billInclude,
    });
    const firstDay = addDays(todayLocal(from, tz), -31);
    const lastDay = addDays(todayLocal(to, tz), 31);
    const result: NewNotification[] = [];
    const at = (date: string) => startOfLocalDay(date, tz).getTime() + NOTICE_HOUR_MS;
    const inWindow = (t: number) => t > from.getTime() && t <= to.getTime();
    for (const row of rows) {
      for (const due of this.unpaid(row, firstDay, lastDay)) {
        const amount = formatPeso(cents(row.amount));
        const remindOn = addDays(due, -row.reminderDaysBefore);
        if (inWindow(at(remindOn))) {
          const when =
            row.reminderDaysBefore === 0
              ? 'is due today'
              : row.reminderDaysBefore === 1
                ? 'is due tomorrow'
                : `is due in ${row.reminderDaysBefore} days`;
          result.push({
            userId,
            type: 'BILL_REMINDER',
            title: `${row.name} ${when}`,
            body: `${amount}, due ${due}`,
            link: '/bills',
            sourceType: 'bill',
            sourceId: row.id,
            dedupeKey: `bill-reminder:${row.id}:${due}`,
            scheduledFor: new Date(at(remindOn)),
          });
        }
        const overdueOn = addDays(due, 1);
        if (inWindow(at(overdueOn))) {
          result.push({
            userId,
            type: 'BILL_OVERDUE',
            title: `Overdue: ${row.name}`,
            body: `${amount} was due ${due}`,
            link: '/bills',
            sourceType: 'bill',
            sourceId: row.id,
            dedupeKey: `bill-overdue:${row.id}:${due}`,
            scheduledFor: new Date(at(overdueOn)),
          });
        }
      }
    }
    return result;
  }
}
