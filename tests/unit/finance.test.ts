import { describe, expect, it } from 'vitest';
import {
  billDueDates,
  billDueStatus,
  budgetAlertsReached,
  computeBudget,
  divideFloor,
  formatPeso,
  ledgerBalance,
  parseMoney,
  percentOf,
  runningBalances,
  savingsMilestones,
  shiftMonth,
  toMoneyString,
  type BudgetInput,
} from '@sls/shared';
import {
  amountSchema,
  billInputSchema,
  budgetInputSchema,
  transactionInputSchema,
} from '@sls/validation';

const p = parseMoney;

describe('money', () => {
  it('parses and prints amounts exactly, with no floating-point drift', () => {
    expect(p('0.10') + p('0.20')).toBe(p('0.30'));
    expect(p('1,234.5')).toBe(123450);
    expect(toMoneyString(123450)).toBe('1234.50');
    expect(toMoneyString(-5)).toBe('-0.05');
    expect(() => p('1.234')).toThrow();
    expect(() => p('abc')).toThrow();
    expect(toMoneyString(p('9999999999999.99'))).toBe('9999999999999.99');
  });

  it('formats pesos with grouping and a sign', () => {
    expect(formatPeso(123456789)).toBe('₱1,234,567.89');
    expect(formatPeso(-150)).toBe('−₱1.50');
    expect(formatPeso(150, { signed: true })).toBe('+₱1.50');
  });

  it('divides and takes percentages with integers only', () => {
    expect(divideFloor(1000, 3)).toBe(333);
    expect(divideFloor(-1000, 3)).toBe(-334);
    expect(divideFloor(999_999_999_999_999, 7)).toBe(142_857_142_857_142);
    expect(percentOf(80, 100)).toBe(80);
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(5, 0)).toBeNull();
    expect(percentOf(999_999_999_999_999, 999_999_999_999_999)).toBe(100);
  });

  it('validates amounts as strings and normalises them', () => {
    expect(amountSchema.parse(' 1,250.5 ')).toBe('1250.50');
    expect(amountSchema.safeParse('0').success).toBe(false);
    expect(amountSchema.safeParse('-5').success).toBe(false);
    expect(amountSchema.safeParse('12.345').success).toBe(false);
    expect(amountSchema.safeParse('100000000').success).toBe(false);
  });

  it('moves between months', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
});

describe('bill due dates', () => {
  it('falls on the last day of shorter months instead of skipping them', () => {
    const rent = { frequency: 'MONTHLY' as const, firstDueDate: '2027-01-31' };
    expect(billDueDates(rent, '2027-01-01', '2027-04-30')).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
    expect(billDueDates(rent, '2028-02-01', '2028-02-29')).toEqual(['2028-02-29']);
  });

  it('handles quarterly, yearly, one-time and end dates', () => {
    expect(
      billDueDates(
        { frequency: 'QUARTERLY', firstDueDate: '2027-01-15' },
        '2027-01-01',
        '2027-12-31',
      ),
    ).toEqual(['2027-01-15', '2027-04-15', '2027-07-15', '2027-10-15']);
    expect(
      billDueDates({ frequency: 'YEARLY', firstDueDate: '2028-02-29' }, '2028-01-01', '2030-12-31'),
    ).toEqual(['2028-02-29', '2029-02-28', '2030-02-28']);
    expect(
      billDueDates(
        { frequency: 'ONE_TIME', firstDueDate: '2027-03-03' },
        '2027-03-01',
        '2027-03-31',
      ),
    ).toEqual(['2027-03-03']);
    expect(
      billDueDates(
        { frequency: 'MONTHLY', firstDueDate: '2027-01-10', endDate: '2027-03-10' },
        '2027-01-01',
        '2027-12-31',
      ),
    ).toEqual(['2027-01-10', '2027-02-10', '2027-03-10']);
  });

  it('never returns dates before the first due date, and is fast far ahead', () => {
    const bill = { frequency: 'MONTHLY' as const, firstDueDate: '2027-05-20' };
    expect(billDueDates(bill, '2027-01-01', '2027-05-19')).toEqual([]);
    expect(billDueDates(bill, '2099-06-01', '2099-06-30')).toEqual(['2099-06-20']);
  });

  it('labels due status', () => {
    expect(billDueStatus('2027-01-10', '2027-01-11', false)).toBe('overdue');
    expect(billDueStatus('2027-01-10', '2027-01-10', false)).toBe('due-today');
    expect(billDueStatus('2027-01-12', '2027-01-10', false)).toBe('due-soon');
    expect(billDueStatus('2027-01-30', '2027-01-10', false)).toBe('upcoming');
    expect(billDueStatus('2027-01-01', '2027-01-10', true)).toBe('paid');
  });
});

describe('budget and daily allowance', () => {
  const base: BudgetInput = {
    month: '2027-01',
    today: '2027-01-22', // 10 days left including today
    plannedIncome: p('30000'),
    actualIncome: p('25000'),
    plannedSavings: p('5000'),
    lines: [
      { category: 'groceries', limit: p('4000'), reserved: true },
      { category: 'food', limit: p('3000'), reserved: false },
    ],
    reservedBills: p('8000'),
    expenses: [],
  };

  it('follows the specification formula', () => {
    const s = computeBudget(base);
    // 30,000 − 8,000 bills − 5,000 savings − 4,000 reserved groceries
    expect(s.availableLiving).toBe(p('13000'));
    expect(s.remaining).toBe(p('13000'));
    expect(s.daysLeft).toBe(10);
    expect(s.dailyAllowance).toBe(p('1300'));
    expect(s.incomeSource).toBe('planned');
  });

  it('uses actual income when none is planned', () => {
    const s = computeBudget({ ...base, plannedIncome: null });
    expect(s.income).toBe(p('25000'));
    expect(s.incomeSource).toBe('actual');
  });

  it("doesn't count bill payments, planned savings or reserved spending twice", () => {
    const s = computeBudget({
      ...base,
      expenses: [
        { category: 'housing', amount: p('8000'), date: '2027-01-05', source: 'BILL_PAYMENT' },
        { category: 'savings', amount: p('6000'), date: '2027-01-06', source: 'MANUAL' },
        { category: 'groceries', amount: p('4500'), date: '2027-01-07', source: 'MANUAL' },
        { category: 'food', amount: p('1000'), date: '2027-01-08', source: 'MANUAL' },
      ],
    });
    // savings 1,000 over plan + groceries 500 over reserve + food 1,000
    expect(s.spentLiving).toBe(p('2500'));
    expect(s.remaining).toBe(p('10500'));
    expect(s.totalExpenses).toBe(p('19500'));
    expect(s.billPayments).toBe(p('8000'));
    expect(s.savingsSetAside).toBe(p('6000'));
  });

  it("splits the remaining money over the days left, and tracks today's spending", () => {
    const s = computeBudget({
      ...base,
      expenses: [
        { category: 'food', amount: p('3000'), date: '2027-01-10', source: 'MANUAL' },
        { category: 'food', amount: p('500'), date: '2027-01-22', source: 'MANUAL' },
      ],
    });
    expect(s.dailyAllowance).toBe(p('1000')); // (13,000 − 3,000) / 10
    expect(s.spentToday).toBe(p('500'));
    expect(s.leftToday).toBe(p('500'));
    expect(s.lines.find((l) => l.category === 'food')?.percent).toBe(116);
  });

  it('rounds the allowance down to the centavo and never goes below zero', () => {
    const s = computeBudget({ ...base, plannedIncome: p('17000.01'), today: '2027-01-29' });
    expect(s.daysLeft).toBe(3);
    expect(s.dailyAllowance).toBe(p('0.00') + Math.floor(1 / 3)); // 0.01 / 3 → 0.00
    const over = computeBudget({
      ...base,
      expenses: [{ category: 'food', amount: p('20000'), date: '2027-01-02', source: 'MANUAL' }],
    });
    expect(over.overspent).toBe(true);
    expect(over.dailyAllowance).toBe(0);
  });

  it('has no allowance for a past month, and the whole month for a future one', () => {
    expect(computeBudget({ ...base, today: '2027-02-03' }).dailyAllowance).toBeNull();
    const future = computeBudget({ ...base, today: '2026-12-15' });
    expect(future.daysLeft).toBe(31);
    expect(future.leftToday).toBeNull();
  });

  it('reports alert levels reached, overall and per category', () => {
    const s = computeBudget({
      ...base,
      expenses: [{ category: 'food', amount: p('2500'), date: '2027-01-03', source: 'MANUAL' }],
    });
    const reached = budgetAlertsReached(s, [50, 80, 100]);
    expect(reached).toEqual([
      { scope: 'food', level: 50, percent: 83 },
      { scope: 'food', level: 80, percent: 83 },
    ]);
    expect(budgetAlertsReached(s, [])).toEqual([]);
  });
});

describe('savings ledger', () => {
  const entries = [
    { type: 'CONTRIBUTION' as const, amount: p('3000'), date: '2027-01-01', createdAt: 'a' },
    { type: 'WITHDRAWAL' as const, amount: p('500'), date: '2027-01-10', createdAt: 'b' },
    { type: 'CONTRIBUTION' as const, amount: p('2500'), date: '2027-01-05', createdAt: 'c' },
  ];

  it('derives the balance from entries, in date order', () => {
    expect(ledgerBalance(entries)).toBe(p('5000'));
    expect(runningBalances(entries).map((e) => e.balanceAfter)).toEqual([
      p('3000'),
      p('5500'),
      p('5000'),
    ]);
  });

  it('records when each milestone was first reached', () => {
    expect(savingsMilestones(entries, p('10000'))).toEqual([
      { percent: 25, reachedOn: '2027-01-01' },
      { percent: 50, reachedOn: '2027-01-05' },
      { percent: 75, reachedOn: null },
      { percent: 100, reachedOn: null },
    ]);
    expect(savingsMilestones(entries, null)).toEqual([]);
  });
});

describe('finance validation', () => {
  it('checks the category matches income or expense', () => {
    const ok = transactionInputSchema.safeParse({
      type: 'EXPENSE',
      amount: '150',
      category: 'food',
      date: '2027-01-02',
      description: 'Lunch',
    });
    expect(ok.success).toBe(true);
    const wrong = transactionInputSchema.safeParse({
      type: 'INCOME',
      amount: '150',
      category: 'food',
      date: '2027-01-02',
      description: 'Lunch',
    });
    expect(wrong.success).toBe(false);
  });

  it('needs an amount for a reserved budget line and unique categories', () => {
    expect(
      budgetInputSchema.safeParse({
        month: '2027-01',
        lines: [{ category: 'food', reserved: true }],
      }).success,
    ).toBe(false);
    expect(
      budgetInputSchema.safeParse({
        month: '2027-01',
        lines: [
          { category: 'food', limit: '100' },
          { category: 'food', limit: '200' },
        ],
      }).success,
    ).toBe(false);
    const parsed = budgetInputSchema.parse({ month: '2027-01' });
    expect(parsed.alertLevels).toEqual([50, 80, 100]);
    expect(parsed.plannedSavings).toBe('0.00');
  });

  it('rejects an end date on a one-time bill', () => {
    const bill = {
      name: 'Laptop repair',
      category: 'other',
      amount: '1500',
      frequency: 'ONE_TIME',
      firstDueDate: '2027-01-15',
    };
    expect(billInputSchema.safeParse(bill).success).toBe(true);
    expect(billInputSchema.safeParse({ ...bill, endDate: '2027-02-01' }).success).toBe(false);
  });
});

describe('kitchen quantities and nutrition', () => {
  it('scales recipes with integer arithmetic', async () => {
    const {
      formatQuantity,
      parseQuantity,
      scaleInt,
      scaleNutrition,
      macroSplit,
      nutritionFromDTO,
    } = await import('@sls/shared');
    expect(formatQuantity(parseQuantity('0.25'))).toBe('0.25');
    expect(formatQuantity(scaleInt(parseQuantity('0.5'), 3, 4))).toBe('0.375');
    expect(formatQuantity(scaleInt(parseQuantity('1'), 1, 3))).toBe('0.333');
    const n = nutritionFromDTO({ kcal: 420, protein: 32.5, carbs: 6, fat: 28.2, fiber: 0.5 });
    expect(n.protein).toBe(325);
    expect(scaleNutrition(n, 2, 1)).toEqual({
      kcal: 840,
      protein: 650,
      carbs: 120,
      fat: 564,
      fiber: 10,
    });
    expect(macroSplit(n)).toEqual({ protein: 32, carbs: 6, fat: 62 });
    expect(macroSplit({ kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 })).toBeNull();
  });
});
