/**
 * Finance rules shared by the server, the web client and the Claude edition: categories,
 * payment methods, bill due dates, the monthly budget and daily allowance, and the savings
 * ledger. All amounts are integer centavos (see money.ts).
 */
import { addDays, addMonths, daysInMonth, isLocalDate } from './local-date';
import { divideFloor, percentOf, type Centavos } from './money';

// ── Categories and payment methods ──────────────────────────────────────────

export const EXPENSE_CATEGORIES = [
  { slug: 'food', name: 'Food' },
  { slug: 'groceries', name: 'Groceries' },
  { slug: 'transportation', name: 'Transportation' },
  { slug: 'housing', name: 'Housing' },
  { slug: 'electricity', name: 'Electricity' },
  { slug: 'water', name: 'Water' },
  { slug: 'internet', name: 'Internet' },
  { slug: 'communication', name: 'Communication' },
  { slug: 'personal', name: 'Personal' },
  { slug: 'health', name: 'Health' },
  { slug: 'entertainment', name: 'Entertainment' },
  { slug: 'education', name: 'Education' },
  { slug: 'savings', name: 'Savings' },
  { slug: 'other', name: 'Other' },
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]['slug'];
export const EXPENSE_CATEGORY_SLUGS = EXPENSE_CATEGORIES.map((c) => c.slug) as [
  ExpenseCategory,
  ...ExpenseCategory[],
];

export const INCOME_CATEGORIES = [
  { slug: 'salary', name: 'Salary' },
  { slug: 'allowance', name: 'Allowance' },
  { slug: 'business', name: 'Business' },
  { slug: 'freelance', name: 'Freelance' },
  { slug: 'gift', name: 'Gift' },
  { slug: 'refund', name: 'Refund' },
  { slug: 'other-income', name: 'Other income' },
] as const;
export type IncomeCategory = (typeof INCOME_CATEGORIES)[number]['slug'];
export const INCOME_CATEGORY_SLUGS = INCOME_CATEGORIES.map((c) => c.slug) as [
  IncomeCategory,
  ...IncomeCategory[],
];

export type TransactionType = 'INCOME' | 'EXPENSE';
export type TransactionSource = 'MANUAL' | 'BILL_PAYMENT';

const CATEGORY_NAMES: Record<string, string> = Object.fromEntries(
  [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES].map((c) => [c.slug, c.name]),
);
export const categoryName = (slug: string): string => CATEGORY_NAMES[slug] ?? 'Other';

export function isCategoryFor(type: TransactionType, slug: string): boolean {
  return type === 'INCOME'
    ? (INCOME_CATEGORY_SLUGS as readonly string[]).includes(slug)
    : (EXPENSE_CATEGORY_SLUGS as readonly string[]).includes(slug);
}

export const PAYMENT_METHOD_DEFINITIONS = [
  { slug: 'cash', name: 'Cash' },
  { slug: 'gcash', name: 'GCash' },
  { slug: 'maya', name: 'Maya' },
  { slug: 'bank-transfer', name: 'Bank Transfer' },
  { slug: 'card', name: 'Debit/Credit Card' },
  { slug: 'other', name: 'Other' },
] as const;

// ── Bills ───────────────────────────────────────────────────────────────────

export const BILL_CATEGORIES = [
  { slug: 'rent', name: 'Rent', expenseCategory: 'housing' },
  { slug: 'electricity', name: 'Electricity', expenseCategory: 'electricity' },
  { slug: 'water', name: 'Water', expenseCategory: 'water' },
  { slug: 'internet', name: 'Internet', expenseCategory: 'internet' },
  { slug: 'mobile', name: 'Mobile', expenseCategory: 'communication' },
  { slug: 'subscriptions', name: 'Subscriptions', expenseCategory: 'entertainment' },
  { slug: 'other', name: 'Other', expenseCategory: 'other' },
] as const satisfies ReadonlyArray<{
  slug: string;
  name: string;
  expenseCategory: ExpenseCategory;
}>;
export type BillCategory = (typeof BILL_CATEGORIES)[number]['slug'];
export const BILL_CATEGORY_SLUGS = BILL_CATEGORIES.map((c) => c.slug) as [
  BillCategory,
  ...BillCategory[],
];

export const billCategoryName = (slug: string): string =>
  BILL_CATEGORIES.find((c) => c.slug === slug)?.name ?? 'Other';

/** The expense category a paid bill is recorded under. */
export const billExpenseCategory = (slug: string): ExpenseCategory =>
  BILL_CATEGORIES.find((c) => c.slug === slug)?.expenseCategory ?? 'other';

export const BILL_FREQUENCIES = ['ONE_TIME', 'MONTHLY', 'QUARTERLY', 'YEARLY'] as const;
export type BillFrequency = (typeof BILL_FREQUENCIES)[number];

export const BILL_FREQUENCY_LABELS: Record<BillFrequency, string> = {
  ONE_TIME: 'One time',
  MONTHLY: 'Every month',
  QUARTERLY: 'Every 3 months',
  YEARLY: 'Every year',
};

const MONTHS_BETWEEN: Record<Exclude<BillFrequency, 'ONE_TIME'>, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  YEARLY: 12,
};

export interface BillSchedule {
  frequency: BillFrequency;
  /** First due date (local). Repeating bills fall on the same day of the month. */
  firstDueDate: string;
  /** Last date a repeating bill can fall due (inclusive), or null. */
  endDate?: string | null;
}

/**
 * Due dates of a bill between two local dates (inclusive). A bill due on the 31st is due on the
 * last day of shorter months: unlike calendar events, a bill never skips a month.
 */
export function billDueDates(bill: BillSchedule, from: string, to: string): string[] {
  if (!isLocalDate(from) || !isLocalDate(to) || from > to) return [];
  const last = bill.endDate && bill.endDate < to ? bill.endDate : to;
  if (bill.frequency === 'ONE_TIME') {
    return bill.firstDueDate >= from && bill.firstDueDate <= last ? [bill.firstDueDate] : [];
  }
  const step = MONTHS_BETWEEN[bill.frequency];
  const anchorDay = Number(bill.firstDueDate.slice(8, 10));
  const firstMonth = `${bill.firstDueDate.slice(0, 7)}-01`;
  const result: string[] = [];
  // Jump close to `from` instead of walking from the first due date.
  const monthsFromAnchor =
    (Number(from.slice(0, 4)) - Number(firstMonth.slice(0, 4))) * 12 +
    (Number(from.slice(5, 7)) - Number(firstMonth.slice(5, 7)));
  let k = Math.max(0, Math.floor(monthsFromAnchor / step) - 1);
  for (let guard = 0; guard < 2000; guard++, k++) {
    const { year, month } = addMonths(firstMonth, k * step);
    const day = Math.min(anchorDay, daysInMonth(year, month));
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (date > last) break;
    if (date >= from && date >= bill.firstDueDate) result.push(date);
  }
  return result;
}

export const isBillDueOn = (bill: BillSchedule, date: string): boolean =>
  billDueDates(bill, date, date).length === 1;

export type BillDueStatus = 'paid' | 'overdue' | 'due-today' | 'due-soon' | 'upcoming';

/** "Due soon" means within the bill's reminder window (at least 3 days). */
export function billDueStatus(
  dueDate: string,
  today: string,
  paid: boolean,
  reminderDaysBefore = 3,
): BillDueStatus {
  if (paid) return 'paid';
  if (dueDate < today) return 'overdue';
  if (dueDate === today) return 'due-today';
  if (dueDate <= addDays(today, Math.max(3, reminderDaysBefore))) return 'due-soon';
  return 'upcoming';
}

// ── Months ──────────────────────────────────────────────────────────────────

export const isMonth = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

export function monthRange(month: string): { start: string; end: string; days: number } {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const days = daysInMonth(year, m);
  return { start: `${month}-01`, end: `${month}-${String(days).padStart(2, '0')}`, days };
}

export function shiftMonth(month: string, by: number): string {
  const { year, month: m } = addMonths(`${month}-01`, by);
  return `${year}-${String(m).padStart(2, '0')}`;
}

// ── Budget and daily allowance ──────────────────────────────────────────────

/** Default alert levels from the specification. Each can be turned off per month. */
export const BUDGET_ALERT_LEVELS = [50, 80, 100] as const;

export interface BudgetLineInput {
  category: ExpenseCategory;
  /** Spending limit for the category, or the amount set aside for it when `reserved`. */
  limit: Centavos | null;
  /** Reserved essential expense: money set aside up front, so spending in it draws on the reserve. */
  reserved: boolean;
}

export interface BudgetExpense {
  category: string;
  amount: Centavos;
  date: string;
  source: TransactionSource;
}

export interface BudgetInput {
  month: string;
  today: string;
  /** Income planned for the month; when null, the income actually recorded is used. */
  plannedIncome: Centavos | null;
  actualIncome: Centavos;
  plannedSavings: Centavos;
  lines: BudgetLineInput[];
  /** Total of bills due this month (paid or not): reserved up front. */
  reservedBills: Centavos;
  expenses: BudgetExpense[];
}

export interface BudgetLineStatus extends BudgetLineInput {
  spent: Centavos;
  /** Percent of the limit used, rounded down; null without a limit. */
  percent: number | null;
}

export interface BudgetStatus {
  income: Centavos;
  incomeSource: 'planned' | 'actual';
  reservedBills: Centavos;
  plannedSavings: Centavos;
  reservedEssentials: Centavos;
  /** Available Living Budget = Available Income − Reserved Bills − Planned Savings − Reserved Essentials */
  availableLiving: Centavos;
  /** Spending that draws on the living budget (see `livingSpending`). */
  spentLiving: Centavos;
  remaining: Centavos;
  /** Every expense in the month, bills and savings included (for reporting, not the allowance). */
  totalExpenses: Centavos;
  billPayments: Centavos;
  savingsSetAside: Centavos;
  percentUsed: number | null;
  /** Days left in the month including today; 0 for a past month. */
  daysLeft: number;
  /** Daily Allowance = Remaining Living Budget (at the start of today) / Remaining Budget Days */
  dailyAllowance: Centavos | null;
  spentToday: Centavos;
  leftToday: Centavos | null;
  overspent: boolean;
  lines: BudgetLineStatus[];
}

/**
 * Living spending, without double counting:
 * - bill payments are excluded: their bills are already reserved;
 * - expenses in the Savings category are excluded up to the planned savings (beyond that they count);
 * - a reserved category draws on its reserve first; only spending beyond the reserve counts.
 */
function livingSpending(
  expenses: BudgetExpense[],
  lines: BudgetLineInput[],
  plannedSavings: Centavos,
) {
  const byCategory = new Map<string, Centavos>();
  for (const e of expenses) {
    if (e.source === 'BILL_PAYMENT') continue;
    byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amount);
  }
  const reserves = new Map<string, Centavos>(
    lines.filter((l) => l.reserved).map((l) => [l.category, l.limit ?? 0]),
  );
  let total = 0;
  for (const [category, spent] of byCategory) {
    if (category === 'savings') total += Math.max(0, spent - plannedSavings);
    else if (reserves.has(category)) total += Math.max(0, spent - (reserves.get(category) ?? 0));
    else total += spent;
  }
  return total;
}

export function computeBudget(input: BudgetInput): BudgetStatus {
  const { month, today, lines, plannedSavings, reservedBills } = input;
  const { start, end, days } = monthRange(month);
  const inMonth = input.expenses.filter((e) => e.date >= start && e.date <= end);

  const incomeSource = input.plannedIncome === null ? 'actual' : 'planned';
  const income = input.plannedIncome ?? input.actualIncome;
  const reservedEssentials = lines
    .filter((l) => l.reserved)
    .reduce((sum, l) => sum + (l.limit ?? 0), 0);
  const availableLiving = income - reservedBills - plannedSavings - reservedEssentials;

  const spentLiving = livingSpending(inMonth, lines, plannedSavings);
  const remaining = availableLiving - spentLiving;

  const daysLeft = today < start ? days : today > end ? 0 : days - Number(today.slice(8, 10)) + 1;
  let dailyAllowance: Centavos | null = null;
  let spentToday = 0;
  let leftToday: Centavos | null = null;
  if (daysLeft > 0) {
    const beforeToday = livingSpending(
      inMonth.filter((e) => e.date < today),
      lines,
      plannedSavings,
    );
    spentToday = spentLiving - beforeToday;
    const startOfToday = availableLiving - beforeToday;
    dailyAllowance = startOfToday > 0 ? divideFloor(startOfToday, daysLeft) : 0;
    leftToday = today >= start ? dailyAllowance - spentToday : null;
  }

  const spentByCategory = new Map<string, Centavos>();
  for (const e of inMonth)
    spentByCategory.set(e.category, (spentByCategory.get(e.category) ?? 0) + e.amount);

  return {
    income,
    incomeSource,
    reservedBills,
    plannedSavings,
    reservedEssentials,
    availableLiving,
    spentLiving,
    remaining,
    totalExpenses: inMonth.reduce((s, e) => s + e.amount, 0),
    billPayments: inMonth
      .filter((e) => e.source === 'BILL_PAYMENT')
      .reduce((s, e) => s + e.amount, 0),
    savingsSetAside: inMonth
      .filter((e) => e.category === 'savings' && e.source !== 'BILL_PAYMENT')
      .reduce((s, e) => s + e.amount, 0),
    percentUsed: percentOf(spentLiving, availableLiving),
    daysLeft,
    dailyAllowance,
    spentToday,
    leftToday,
    overspent: remaining < 0,
    lines: lines.map((line) => {
      const spent = spentByCategory.get(line.category) ?? 0;
      return { ...line, spent, percent: line.limit ? percentOf(spent, line.limit) : null };
    }),
  };
}

/** Alert levels reached: the overall living budget and each category with a limit. */
export function budgetAlertsReached(
  status: BudgetStatus,
  levels: readonly number[],
): Array<{ scope: 'overall' | ExpenseCategory; level: number; percent: number }> {
  const reached: Array<{ scope: 'overall' | ExpenseCategory; level: number; percent: number }> = [];
  const sorted = [...levels].sort((a, b) => a - b);
  const add = (scope: 'overall' | ExpenseCategory, percent: number | null) => {
    if (percent === null) return;
    for (const level of sorted) if (percent >= level) reached.push({ scope, level, percent });
  };
  if (status.availableLiving > 0) add('overall', status.percentUsed);
  for (const line of status.lines)
    if (!line.reserved && line.limit) add(line.category, line.percent);
  return reached;
}

// ── Savings ledger ──────────────────────────────────────────────────────────

export type SavingsEntryType = 'CONTRIBUTION' | 'WITHDRAWAL';

export interface LedgerEntry {
  type: SavingsEntryType;
  amount: Centavos;
  date: string;
  createdAt?: string;
}

export const SAVINGS_MILESTONES = [25, 50, 75, 100] as const;

/** Entries in ledger order: by date, then by when they were recorded. */
export function sortLedger<T extends LedgerEntry>(entries: T[]): T[] {
  return [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''),
  );
}

export function ledgerBalance(entries: LedgerEntry[]): Centavos {
  return entries.reduce((sum, e) => sum + (e.type === 'CONTRIBUTION' ? e.amount : -e.amount), 0);
}

/** Running balance after each entry, in ledger order. */
export function runningBalances<T extends LedgerEntry>(
  entries: T[],
): Array<T & { balanceAfter: Centavos }> {
  let balance = 0;
  return sortLedger(entries).map((e) => {
    balance += e.type === 'CONTRIBUTION' ? e.amount : -e.amount;
    return { ...e, balanceAfter: balance };
  });
}

/** The date each milestone of the target was first reached (null if not yet). */
export function savingsMilestones(
  entries: LedgerEntry[],
  target: Centavos | null,
): Array<{ percent: number; reachedOn: string | null }> {
  if (!target || target <= 0) return [];
  const running = runningBalances(entries);
  return SAVINGS_MILESTONES.map((percent) => {
    const needed = BigInt(target) * BigInt(percent); // balance * 100 >= target * percent
    const hit = running.find((e) => BigInt(e.balanceAfter) * 100n >= needed);
    return { percent, reachedOn: hit?.date ?? null };
  });
}
