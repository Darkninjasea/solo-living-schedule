/**
 * Phase 3 finance logic for the Claude edition, ported from server/src/modules/finance with
 * the same rules, messages and response shapes. Amounts are integer centavos throughout.
 *
 * Claude's storage has no multi-document transactions, so a bill payment *is* its expense: one
 * document whose id is derived from the bill and the due date. Paying the same due date twice,
 * from one device or two, can only ever produce that one document.
 */
import {
  APP_TIMEZONE,
  BUDGET_ALERT_LEVELS,
  PAYMENT_METHOD_DEFINITIONS,
  addDays,
  billCategoryName,
  billDueDates,
  billDueStatus,
  billExpenseCategory,
  budgetAlertsReached,
  categoryName,
  computeBudget,
  formatPeso,
  isBillDueOn,
  isCategoryFor,
  ledgerBalance,
  monthRange,
  parseMoney,
  percentOf,
  runningBalances,
  savingsMilestones,
  startOfLocalDay,
  toMoneyString,
  todayLocal,
  type BillCategory,
  type BillDTO,
  type BillDetailResponse,
  type BillOccurrenceDTO,
  type BillPayResponse,
  type BillPaymentDTO,
  type BudgetResponse,
  type Centavos,
  type DailyAllowanceWidgetData,
  type ExpenseCategory,
  type FinanceSummaryResponse,
  type MonthlyBudgetWidgetData,
  type PaymentMethodDTO,
  type SavingsEntryDTO,
  type SavingsEntryResponse,
  type SavingsGoalDTO,
  type SavingsGoalDetailResponse,
  type SavingsGoalsResponse,
  type SavingsProgressWidgetData,
  type TransactionDTO,
  type TransactionsResponse,
  type UpcomingBillsWidgetData,
} from '@sls/shared';
import type {
  BillInput,
  BillPatchInput,
  BillPayInput,
  BudgetInput,
  SavingsEntryInput,
  SavingsGoalInput,
  SavingsGoalPatchInput,
  TransactionInput,
  TransactionListQuery,
  TransactionPatchInput,
} from '@sls/validation';
import { ApiError } from '../services/api-error';
import type { BillRow, BudgetRow, SavingsGoalRow, TransactionRow } from './records';
import type { NewNotification, NotificationService } from './services';
import { newId, stableId } from './services';
import type { LocalStore } from './store';

const TZ = APP_TIMEZONE;
const money = toMoneyString;
const moneyOrNull = (c: Centavos | null) => (c === null ? null : toMoneyString(c));
const notFound = (message: string) => new ApiError(404, 'NOT_FOUND', message);
const invalidField = (path: string, message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, [{ path, message }]);
const linked = (message: string) => new ApiError(409, 'LINKED_RECORD', message);
const alreadyPaid = (message: string) => new ApiError(409, 'BILL_ALREADY_PAID', message);
const today = (now: Date) => todayLocal(now, TZ);

/** Fixed ids so every device agrees on the six payment methods. */
export const PAYMENT_METHODS: PaymentMethodDTO[] = PAYMENT_METHOD_DEFINITIONS.map((m, i) => ({
  id: `00000000-0000-4000-9000-${String(i + 1).padStart(12, '0')}`,
  slug: m.slug,
  name: m.name,
}));
const methodById = new Map(PAYMENT_METHODS.map((m) => [m.id, m]));
const methodOf = (id: string | null) => (id ? (methodById.get(id) ?? null) : null);

function resolveMethod(id: string | null | undefined): string | null | undefined {
  if (id === undefined || id === null) return id;
  if (!methodById.has(id))
    throw invalidField('paymentMethodId', 'Choose one of your payment methods');
  return id;
}

const linkedMessage =
  'This expense was recorded by paying a bill. Change or undo the payment from Bills & Payments.';

function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

// ── Transactions ────────────────────────────────────────────────────────────

export class LocalTransactionService {
  constructor(private readonly store: LocalStore) {}

  all(): TransactionRow[] {
    return [...this.store.rows.transactions.values()];
  }

  toDTO(row: TransactionRow): TransactionDTO {
    const bill = row.billId ? this.store.rows.bills.get(row.billId) : undefined;
    return {
      id: row.id,
      type: row.type,
      amount: money(row.amount),
      category: row.category,
      categoryName: categoryName(row.category),
      date: row.date,
      description: row.description,
      notes: row.notes,
      paymentMethod: methodOf(row.paymentMethodId),
      source: row.source,
      bill:
        row.source === 'BILL_PAYMENT' && row.billId
          ? { id: row.billId, name: bill?.name ?? row.description, paymentId: row.id }
          : null,
      visibility: 'PRIVATE',
      sharedExpenseId: null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private getRow(id: string): TransactionRow {
    const row = this.store.rows.transactions.get(id);
    if (!row) throw notFound('Transaction not found');
    return row;
  }

  get(id: string): TransactionDTO {
    return this.toDTO(this.getRow(id));
  }

  private filter(q: Partial<TransactionListQuery>): TransactionRow[] {
    const needle = q.q?.toLowerCase();
    return this.all()
      .filter(
        (t) =>
          (!q.from || t.date >= q.from) &&
          (!q.to || t.date <= q.to) &&
          (!q.type || t.type === q.type) &&
          (!q.category || t.category === q.category) &&
          (!q.paymentMethodId || t.paymentMethodId === q.paymentMethodId) &&
          (!needle || t.description.toLowerCase().includes(needle)),
      )
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          b.createdAt.getTime() - a.createdAt.getTime() ||
          (a.id < b.id ? 1 : -1),
      );
  }

  list(query: TransactionListQuery): TransactionsResponse {
    const rows = this.filter(query);
    const income = rows.filter((r) => r.type === 'INCOME').reduce((s, r) => s + r.amount, 0);
    const expenses = rows.filter((r) => r.type === 'EXPENSE').reduce((s, r) => s + r.amount, 0);
    const start = (query.page - 1) * query.pageSize;
    return {
      items: rows.slice(start, start + query.pageSize).map((r) => this.toDTO(r)),
      page: query.page,
      pageSize: query.pageSize,
      total: rows.length,
      totalPages: Math.max(1, Math.ceil(rows.length / query.pageSize)),
      totals: { income: money(income), expenses: money(expenses), net: money(income - expenses) },
    };
  }

  async create(
    input: TransactionInput,
    now: Date = new Date(),
    id: string = newId(),
  ): Promise<TransactionDTO> {
    const row: TransactionRow = {
      id,
      type: input.type,
      amount: parseMoney(input.amount),
      category: input.category,
      date: input.date,
      description: input.description,
      notes: input.notes ?? null,
      paymentMethodId: resolveMethod(input.paymentMethodId) ?? null,
      source: 'MANUAL',
      billId: null,
      dueDate: null,
      paymentNote: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('transactions', row);
    return this.toDTO(row);
  }

  async update(
    id: string,
    patch: TransactionPatchInput,
    now: Date = new Date(),
  ): Promise<TransactionDTO> {
    const row = this.getRow(id);
    if (row.source === 'BILL_PAYMENT') throw linked(linkedMessage);
    const next: TransactionRow = { ...row, updatedAt: now };
    if (patch.type !== undefined) next.type = patch.type;
    if (patch.category !== undefined) next.category = patch.category;
    if (!isCategoryFor(next.type, next.category)) {
      throw invalidField('category', 'Choose a category for this kind of entry');
    }
    if (patch.amount !== undefined) next.amount = parseMoney(patch.amount);
    if (patch.date !== undefined) next.date = patch.date;
    if (patch.description !== undefined) next.description = patch.description;
    if (patch.notes !== undefined) next.notes = patch.notes;
    if (patch.paymentMethodId !== undefined)
      next.paymentMethodId = resolveMethod(patch.paymentMethodId) ?? null;
    await this.store.put('transactions', next);
    return this.toDTO(next);
  }

  async remove(id: string): Promise<void> {
    const row = this.getRow(id);
    if (row.source === 'BILL_PAYMENT') throw linked(linkedMessage);
    await this.store.remove('transactions', id);
  }

  monthRows(month: string): TransactionRow[] {
    const { start, end } = monthRange(month);
    return this.all().filter((t) => t.date >= start && t.date <= end);
  }

  summary(month: string): FinanceSummaryResponse {
    const rows = this.monthRows(month);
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

  exportCsv(from: string, to: string): string {
    const rows = this.filter({ from, to }).reverse();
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
      const bill = r.billId ? (this.store.rows.bills.get(r.billId)?.name ?? r.description) : '';
      return [
        r.date,
        r.type === 'INCOME' ? 'Income' : 'Expense',
        csvCell(categoryName(r.category)),
        csvCell(r.description),
        money(r.type === 'INCOME' ? r.amount : -r.amount),
        csvCell(methodOf(r.paymentMethodId)?.name ?? ''),
        csvCell(r.source === 'BILL_PAYMENT' ? bill : ''),
        csvCell(r.notes ?? ''),
      ].join(',');
    });
    return `\uFEFF${[header.join(','), ...lines].join('\r\n')}\r\n`;
  }
}

// ── Bills ───────────────────────────────────────────────────────────────────

const OVERDUE_LOOKBACK_DAYS = 366;
const NOTICE_HOUR_MS = 8 * 60 * 60 * 1000;

export class LocalBillService {
  constructor(
    private readonly store: LocalStore,
    private readonly transactions: LocalTransactionService,
  ) {}

  private getRow(id: string): BillRow {
    const row = this.store.rows.bills.get(id);
    if (!row) throw notFound('Bill not found');
    return row;
  }

  /** Payments of a bill are its BILL_PAYMENT expenses, keyed by due date. */
  private payments(billId: string): Map<string, TransactionRow> {
    const map = new Map<string, TransactionRow>();
    for (const t of this.store.rows.transactions.values()) {
      if (t.source === 'BILL_PAYMENT' && t.billId === billId && t.dueDate) map.set(t.dueDate, t);
    }
    return map;
  }

  private unpaid(row: BillRow, from: string, to: string): string[] {
    const paid = this.payments(row.id);
    return billDueDates(row, from, to).filter((d) => !paid.has(d));
  }

  private occurrence(row: BillRow, date: string, todayDate: string): BillOccurrenceDTO {
    const paid = this.payments(row.id).get(date);
    return {
      date,
      amount: money(paid ? paid.amount : row.amount),
      status: billDueStatus(date, todayDate, Boolean(paid), row.reminderDaysBefore),
      paymentId: paid?.id ?? null,
    };
  }

  toDTO(row: BillRow, now: Date = new Date()): BillDTO {
    const t = today(now);
    const overdue = row.active
      ? this.unpaid(row, addDays(t, -OVERDUE_LOOKBACK_DAYS), addDays(t, -1))
      : [];
    const next = row.active
      ? (overdue[0] ?? this.unpaid(row, t, addDays(t, 400))[0] ?? null)
      : null;
    return {
      id: row.id,
      name: row.name,
      category: row.category as BillCategory,
      categoryName: billCategoryName(row.category),
      amount: money(row.amount),
      frequency: row.frequency,
      firstDueDate: row.firstDueDate,
      endDate: row.endDate,
      reminderDaysBefore: row.reminderDaysBefore,
      paymentMethod: methodOf(row.paymentMethodId),
      notes: row.notes,
      active: row.active,
      nextDue: next ? this.occurrence(row, next, t) : null,
      overdue: overdue.slice(-12).map((d) => this.occurrence(row, d, t)),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private paymentDTO(t: TransactionRow): BillPaymentDTO {
    return {
      id: t.id,
      billId: t.billId!,
      billName: this.store.rows.bills.get(t.billId!)?.name ?? t.description,
      dueDate: t.dueDate!,
      amount: money(t.amount),
      paidOn: t.date,
      paymentMethod: methodOf(t.paymentMethodId),
      transactionId: t.id,
      note: t.paymentNote,
      createdAt: t.createdAt.toISOString(),
    };
  }

  list(status: 'active' | 'archived' | 'all', now: Date = new Date()): BillDTO[] {
    return [...this.store.rows.bills.values()]
      .filter((b) => status === 'all' || b.active === (status === 'active'))
      .map((b) => this.toDTO(b, now))
      .sort(
        (a, b) =>
          (a.nextDue?.date ?? '9999-12-31').localeCompare(b.nextDue?.date ?? '9999-12-31') ||
          a.name.localeCompare(b.name),
      );
  }

  detail(id: string, now: Date = new Date()): BillDetailResponse {
    const row = this.getRow(id);
    const t = today(now);
    return {
      bill: this.toDTO(row, now),
      schedule: billDueDates(row, addDays(t, -92), addDays(t, 183)).map((d) =>
        this.occurrence(row, d, t),
      ),
      payments: [...this.payments(id).values()]
        .sort((a, b) => b.dueDate!.localeCompare(a.dueDate!))
        .map((p) => this.paymentDTO(p)),
    };
  }

  async create(input: BillInput, now: Date = new Date()): Promise<BillDTO> {
    const row: BillRow = {
      id: newId(),
      name: input.name,
      category: input.category,
      amount: parseMoney(input.amount),
      frequency: input.frequency,
      firstDueDate: input.firstDueDate,
      endDate: input.endDate ?? null,
      reminderDaysBefore: input.reminderDaysBefore,
      paymentMethodId: resolveMethod(input.paymentMethodId) ?? null,
      notes: input.notes ?? null,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('bills', row);
    return this.toDTO(row, now);
  }

  async update(id: string, patch: BillPatchInput, now: Date = new Date()): Promise<BillDTO> {
    const row = this.getRow(id);
    const next: BillRow = { ...row, updatedAt: now };
    if (patch.name !== undefined) next.name = patch.name;
    if (patch.category !== undefined) next.category = patch.category;
    if (patch.amount !== undefined) next.amount = parseMoney(patch.amount);
    if (patch.frequency !== undefined) next.frequency = patch.frequency;
    if (patch.firstDueDate !== undefined) next.firstDueDate = patch.firstDueDate;
    if (patch.endDate !== undefined) next.endDate = patch.endDate;
    if (patch.reminderDaysBefore !== undefined) next.reminderDaysBefore = patch.reminderDaysBefore;
    if (patch.notes !== undefined) next.notes = patch.notes;
    if (patch.active !== undefined) next.active = patch.active;
    if (patch.paymentMethodId !== undefined)
      next.paymentMethodId = resolveMethod(patch.paymentMethodId) ?? null;
    if (next.frequency === 'ONE_TIME' && next.endDate)
      throw invalidField('endDate', 'A one-time bill has no end date');
    if (next.endDate && next.endDate < next.firstDueDate) {
      throw invalidField('endDate', 'The end date must be after the first due date');
    }
    await this.store.put('bills', next);
    return this.toDTO(next, now);
  }

  async remove(id: string): Promise<void> {
    this.getRow(id);
    if (this.payments(id).size > 0) {
      throw linked(
        'This bill has payment history. Archive it instead: reminders stop and the history stays.',
      );
    }
    await this.store.remove('bills', id);
  }

  async pay(id: string, input: BillPayInput, now: Date = new Date()): Promise<BillPayResponse> {
    const row = this.getRow(id);
    if (!row.active) throw linked('This bill is archived. Turn it back on to pay it.');
    const t = today(now);
    const dueDate = input.dueDate ?? this.toDTO(row, now).nextDue?.date;
    if (!dueDate) throw alreadyPaid(`Nothing is left to pay on "${row.name}".`);
    if (!isBillDueOn(row, dueDate))
      throw invalidField('dueDate', "That isn't one of this bill's due dates");
    const paymentId = stableId(`billpay:${row.id}:${dueDate}`);
    if (this.payments(row.id).has(dueDate) || this.store.rows.transactions.has(paymentId)) {
      throw alreadyPaid(`"${row.name}" due ${dueDate} is already paid.`);
    }
    const paidOn = input.paidOn ?? t;
    if (paidOn > t) throw invalidField('paidOn', "A payment date can't be in the future");
    const expense: TransactionRow = {
      id: paymentId,
      type: 'EXPENSE',
      amount: input.amount ? parseMoney(input.amount) : row.amount,
      category: billExpenseCategory(row.category),
      date: paidOn,
      description: row.name,
      notes: `Bill due ${dueDate}`,
      paymentMethodId:
        input.paymentMethodId === undefined
          ? row.paymentMethodId
          : (resolveMethod(input.paymentMethodId) ?? null),
      source: 'BILL_PAYMENT',
      billId: row.id,
      dueDate,
      paymentNote: input.note ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('transactions', expense);
    return {
      payment: this.paymentDTO(expense),
      transaction: this.transactions.toDTO(expense),
      bill: this.toDTO(row, now),
    };
  }

  async undoPayment(billId: string, paymentId: string): Promise<void> {
    const payment = this.store.rows.transactions.get(paymentId);
    if (!payment || payment.billId !== billId || payment.source !== 'BILL_PAYMENT') {
      throw notFound('Payment not found');
    }
    await this.store.remove('transactions', paymentId);
  }

  reservedForMonth(month: string): Centavos {
    const { start, end } = monthRange(month);
    let total = 0;
    for (const row of this.store.rows.bills.values()) {
      const paid = this.payments(row.id);
      for (const date of billDueDates(row, start, end)) {
        const payment = paid.get(date);
        if (payment) total += payment.amount;
        else if (row.active) total += row.amount;
      }
    }
    return total;
  }

  upcoming(now: Date = new Date(), days = 14): UpcomingBillsWidgetData {
    const t = today(now);
    const items: UpcomingBillsWidgetData['items'] = [];
    let overdueCount = 0;
    let dueNext7Days = 0;
    for (const row of this.store.rows.bills.values()) {
      if (!row.active) continue;
      for (const date of this.unpaid(row, addDays(t, -OVERDUE_LOOKBACK_DAYS), addDays(t, days))) {
        const status = billDueStatus(date, t, false, row.reminderDaysBefore);
        if (status === 'overdue') overdueCount++;
        if (date >= t && date <= addDays(t, 6)) dueNext7Days += row.amount;
        items.push({ billId: row.id, name: row.name, date, amount: money(row.amount), status });
      }
    }
    items.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    return { items: items.slice(0, 6), overdueCount, dueNext7Days: money(dueNext7Days) };
  }

  notices(from: Date, to: Date): NewNotification[] {
    const result: NewNotification[] = [];
    const firstDay = addDays(today(from), -31);
    const lastDay = addDays(today(to), 31);
    const at = (date: string) => startOfLocalDay(date, TZ).getTime() + NOTICE_HOUR_MS;
    const inWindow = (t: number) => t > from.getTime() && t <= to.getTime();
    for (const row of this.store.rows.bills.values()) {
      if (!row.active) continue;
      for (const due of this.unpaid(row, firstDay, lastDay)) {
        const amount = formatPeso(row.amount);
        const remindOn = addDays(due, -row.reminderDaysBefore);
        if (inWindow(at(remindOn))) {
          const when =
            row.reminderDaysBefore === 0
              ? 'is due today'
              : row.reminderDaysBefore === 1
                ? 'is due tomorrow'
                : `is due in ${row.reminderDaysBefore} days`;
          result.push({
            type: 'BILL_REMINDER',
            title: `${row.name} ${when}`,
            body: `${amount}, due ${due}`,
            link: '/bills',
            dedupeKey: `bill-reminder:${row.id}:${due}`,
            scheduledFor: new Date(at(remindOn)),
          });
        }
        if (inWindow(at(addDays(due, 1)))) {
          result.push({
            type: 'BILL_OVERDUE',
            title: `Overdue: ${row.name}`,
            body: `${amount} was due ${due}`,
            link: '/bills',
            dedupeKey: `bill-overdue:${row.id}:${due}`,
            scheduledFor: new Date(at(addDays(due, 1))),
          });
        }
      }
    }
    return result;
  }
}

// ── Budgets ─────────────────────────────────────────────────────────────────

export class LocalBudgetService {
  constructor(
    private readonly store: LocalStore,
    private readonly transactions: LocalTransactionService,
    private readonly bills: LocalBillService,
  ) {}

  currentMonth(now: Date = new Date()): string {
    return today(now).slice(0, 7);
  }

  get(month: string, now: Date = new Date()): BudgetResponse {
    const budget: BudgetRow | undefined = this.store.rows.budgets.get(month);
    const rows = this.transactions.monthRows(month);
    const lines = (budget?.lines ?? [])
      .map((l) => ({
        category: l.category as ExpenseCategory,
        limit: l.limit,
        reserved: l.reserved,
      }))
      .sort((a, b) => a.category.localeCompare(b.category));
    const actualIncome = rows.filter((r) => r.type === 'INCOME').reduce((s, r) => s + r.amount, 0);
    const s = computeBudget({
      month,
      today: today(now),
      plannedIncome: budget ? budget.plannedIncome : null,
      actualIncome,
      plannedSavings: budget?.plannedSavings ?? 0,
      lines,
      reservedBills: this.bills.reservedForMonth(month),
      expenses: rows.filter((r) => r.type === 'EXPENSE'),
    });
    const levels = budget
      ? budget.alertLevels.filter((l) => (BUDGET_ALERT_LEVELS as readonly number[]).includes(l))
      : [];
    return {
      month,
      configured: Boolean(budget),
      plannedIncome: budget ? moneyOrNull(budget.plannedIncome) : null,
      plannedSavings: money(budget?.plannedSavings ?? 0),
      alertLevels: budget ? levels : [...BUDGET_ALERT_LEVELS],
      lines: s.lines.map((l) => ({
        category: l.category,
        name: categoryName(l.category),
        limit: moneyOrNull(l.limit),
        reserved: l.reserved,
        spent: money(l.spent),
        percent: l.percent,
      })),
      status: {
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
      },
      alerts: budgetAlertsReached(s, levels).map((a) => ({
        ...a,
        name: a.scope === 'overall' ? 'Living budget' : categoryName(a.scope),
      })),
    };
  }

  async save(input: BudgetInput, now: Date = new Date()): Promise<BudgetResponse> {
    const existing = this.store.rows.budgets.get(input.month);
    await this.store.put('budgets', {
      id: input.month,
      plannedIncome: input.plannedIncome ? parseMoney(input.plannedIncome) : null,
      plannedSavings: parseMoney(input.plannedSavings),
      alertLevels: input.alertLevels,
      lines: input.lines.map((l) => ({
        category: l.category,
        limit: l.limit ? parseMoney(l.limit) : null,
        reserved: l.reserved,
      })),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    return this.get(input.month, now);
  }

  alertNotices(now: Date): NewNotification[] {
    const month = this.currentMonth(now);
    if (!this.store.rows.budgets.has(month)) return [];
    const budget = this.get(month, now);
    return budget.alerts.map((a) => {
      const line = budget.lines.find((l) => l.category === a.scope);
      const body =
        a.scope === 'overall'
          ? `${formatPeso(parseMoney(budget.status.spentLiving))} of ${formatPeso(parseMoney(budget.status.availableLiving))} spent this month`
          : `${formatPeso(parseMoney(line?.spent ?? '0'))} of ${formatPeso(parseMoney(line?.limit ?? '0'))} spent on ${a.name}`;
      return {
        type: 'BUDGET_ALERT' as const,
        title:
          a.level >= 100 ? `${a.name} budget used up` : `${a.name}: ${a.level}% of the budget used`,
        body,
        link: '/budget',
        dedupeKey: `budget:${month}:${a.scope}:${a.level}`,
        scheduledFor: now,
      };
    });
  }

  dailyAllowance(now: Date): DailyAllowanceWidgetData {
    const month = this.currentMonth(now);
    const b = this.get(month, now);
    return {
      month,
      configured: b.configured,
      dailyAllowance: b.status.dailyAllowance,
      spentToday: b.status.spentToday,
      leftToday: b.status.leftToday,
      daysLeft: b.status.daysLeft,
      remaining: b.status.remaining,
      overspent: b.status.overspent,
    };
  }

  monthlyBudget(now: Date): MonthlyBudgetWidgetData {
    const month = this.currentMonth(now);
    const b = this.get(month, now);
    return {
      month,
      configured: b.configured,
      availableLiving: b.status.availableLiving,
      spentLiving: b.status.spentLiving,
      remaining: b.status.remaining,
      percentUsed: b.status.percentUsed,
      totalExpenses: b.status.totalExpenses,
      income: b.status.income,
      topCategories: this.transactions.summary(month).byCategory.slice(0, 3),
    };
  }
}

// ── Savings ─────────────────────────────────────────────────────────────────

export class LocalSavingsService {
  constructor(
    private readonly store: LocalStore,
    private readonly notifications: NotificationService,
  ) {}

  private getRow(id: string): SavingsGoalRow {
    const row = this.store.rows.savings.get(id);
    if (!row) throw notFound('Savings goal not found');
    return row;
  }

  toDTO(row: SavingsGoalRow): SavingsGoalDTO {
    const balance = ledgerBalance(row.entries);
    return {
      id: row.id,
      name: row.name,
      targetAmount: moneyOrNull(row.targetAmount),
      targetDate: row.targetDate,
      isEmergencyFund: row.isEmergencyFund,
      balance: money(balance),
      percent: row.targetAmount ? percentOf(balance, row.targetAmount) : null,
      milestones: savingsMilestones(row.entries, row.targetAmount),
      archived: row.archivedAt !== null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private entryDTOs(row: SavingsGoalRow): SavingsEntryDTO[] {
    return runningBalances(row.entries).map((e) => ({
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

  list(archived = false): SavingsGoalsResponse {
    const rows = [...this.store.rows.savings.values()]
      .filter((g) => (g.archivedAt !== null) === archived)
      .sort(
        (a, b) =>
          Number(b.isEmergencyFund) - Number(a.isEmergencyFund) ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      );
    return {
      goals: rows.map((r) => this.toDTO(r)),
      totalSaved: money(rows.reduce((s, r) => s + ledgerBalance(r.entries), 0)),
    };
  }

  detail(id: string): SavingsGoalDetailResponse {
    const row = this.getRow(id);
    return { goal: this.toDTO(row), entries: this.entryDTOs(row).reverse() };
  }

  async create(input: SavingsGoalInput, now: Date = new Date()): Promise<SavingsGoalDTO> {
    const row: SavingsGoalRow = {
      id: newId(),
      name: input.name,
      targetAmount: input.targetAmount ? parseMoney(input.targetAmount) : null,
      targetDate: input.targetDate ?? null,
      isEmergencyFund: input.isEmergencyFund,
      archivedAt: null,
      entries: [],
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('savings', row);
    return this.toDTO(row);
  }

  async update(
    id: string,
    patch: SavingsGoalPatchInput,
    now: Date = new Date(),
  ): Promise<SavingsGoalDTO> {
    const row = this.getRow(id);
    const next: SavingsGoalRow = { ...row, updatedAt: now };
    if (patch.name !== undefined) next.name = patch.name;
    if (patch.targetAmount !== undefined)
      next.targetAmount = patch.targetAmount ? parseMoney(patch.targetAmount) : null;
    if (patch.targetDate !== undefined) next.targetDate = patch.targetDate;
    if (patch.isEmergencyFund !== undefined) next.isEmergencyFund = patch.isEmergencyFund;
    if (patch.archived !== undefined)
      next.archivedAt = patch.archived ? (row.archivedAt ?? now) : null;
    await this.store.put('savings', next);
    return this.toDTO(next);
  }

  async remove(id: string): Promise<void> {
    const row = this.getRow(id);
    if (row.entries.length > 0)
      throw linked('This goal has savings history. Archive it instead to keep the record.');
    await this.store.remove('savings', id);
  }

  async addEntry(input: SavingsEntryInput, now: Date = new Date()): Promise<SavingsEntryResponse> {
    const row = this.getRow(input.goalId);
    if (row.archivedAt) throw linked('This goal is archived. Restore it to add to it.');
    if (input.date > today(now)) throw invalidField('date', "The date can't be in the future");
    const amount = parseMoney(input.amount);
    const balance = ledgerBalance(row.entries);
    if (input.type === 'WITHDRAWAL' && amount > balance) {
      throw new ApiError(
        409,
        'INSUFFICIENT_SAVINGS',
        `You can withdraw at most ${formatPeso(Math.max(0, balance))} from this goal.`,
      );
    }
    const before = this.toDTO(row);
    const entry = {
      id: newId(),
      type: input.type,
      amount,
      date: input.date,
      note: input.note ?? null,
      createdAt: now.toISOString(),
    };
    const next: SavingsGoalRow = { ...row, entries: [...row.entries, entry], updatedAt: now };
    await this.store.put('savings', next);
    const goal = this.toDTO(next);
    const newly = goal.milestones.filter(
      (m) => m.reachedOn && !before.milestones.find((b) => b.percent === m.percent)?.reachedOn,
    );
    if (newly.length > 0) {
      const top = newly[newly.length - 1]!;
      await this.notifications.createMany(
        [
          {
            type: 'SAVINGS_MILESTONE',
            title:
              top.percent === 100
                ? `${goal.name}: goal reached`
                : `${goal.name}: ${top.percent}% of the goal saved`,
            body: `${formatPeso(parseMoney(goal.balance))} saved`,
            link: '/savings',
            dedupeKey: `savings:${goal.id}:${top.percent}`,
            scheduledFor: now,
          },
        ],
        now,
      );
    }
    return { entry: this.entryDTOs(next).find((e) => e.id === entry.id)!, goal };
  }

  progress(): SavingsProgressWidgetData {
    const { goals, totalSaved } = this.list(false);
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

export interface LocalFinance {
  transactions: LocalTransactionService;
  bills: LocalBillService;
  budgets: LocalBudgetService;
  savings: LocalSavingsService;
}
