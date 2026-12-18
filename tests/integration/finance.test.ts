import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  divideFloor,
  parseMoney,
  startOfLocalDay,
  todayLocal,
  type BillDTO,
  type BudgetResponse,
  type TransactionDTO,
} from '@sls/shared';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const TZ = 'Asia/Manila';
const today = todayLocal(new Date(), TZ);
const month = today.slice(0, 7);
const at = (date: string, minutes: number) =>
  new Date(startOfLocalDay(date, TZ).getTime() + minutes * 60_000);

describe('finance: transactions, bills, budgets and savings', () => {
  let h: TestHarness;
  let client: ApiClient;

  const expense = (overrides: Record<string, unknown> = {}) => ({
    type: 'EXPENSE',
    amount: '150.00',
    category: 'food',
    date: today,
    description: 'Lunch',
    ...overrides,
  });

  const createTx = async (overrides: Record<string, unknown> = {}) => {
    const res = await client.post('/finance/transactions', expense(overrides));
    expect(res.status).toBe(201);
    return res.body.transaction as TransactionDTO;
  };

  const createBill = async (overrides: Record<string, unknown> = {}) => {
    const res = await client.post('/bills', {
      name: 'Rent',
      category: 'rent',
      amount: '8000',
      frequency: 'MONTHLY',
      firstDueDate: today,
      ...overrides,
    });
    expect(res.status).toBe(201);
    return res.body.bill as BillDTO;
  };

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    client = new ApiClient(h.app);
    await setupOwner(client);
  });
  afterAll(() => h.close());

  // ── Transactions ──────────────────────────────────────────────────────────

  it('offers the specified categories and payment methods', async () => {
    const res = await client.get('/finance/options');
    expect(res.status).toBe(200);
    expect(res.body.paymentMethods.map((m: { name: string }) => m.name)).toEqual([
      'Cash',
      'GCash',
      'Maya',
      'Bank Transfer',
      'Debit/Credit Card',
      'Other',
    ]);
    expect(res.body.expenseCategories).toHaveLength(14);
  });

  it('stores amounts exactly and totals them without rounding drift', async () => {
    await createTx({ amount: '0.10' });
    await createTx({ amount: '0.20' });
    await createTx({ type: 'INCOME', category: 'salary', amount: '1,000.5', description: 'Pay' });
    const res = await client.get(`/finance/transactions?from=${month}-01&to=${today}`);
    expect(res.status).toBe(200);
    expect(res.body.totals).toEqual({ income: '1000.50', expenses: '0.30', net: '1000.20' });
    expect(res.body.items[0].amount).toMatch(/^\d+\.\d{2}$/);
  });

  it('validates input and filters the list', async () => {
    expect((await client.post('/finance/transactions', expense({ amount: 'abc' }))).status).toBe(
      400,
    );
    expect((await client.post('/finance/transactions', expense({ amount: 150 }))).status).toBe(400);
    const wrong = await client.post('/finance/transactions', expense({ type: 'INCOME' }));
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details[0].path).toBe('category');

    const methods = (await client.get('/finance/options')).body.paymentMethods;
    const gcash = methods.find((m: { slug: string }) => m.slug === 'gcash').id;
    await createTx({ description: 'Jeepney', category: 'transportation', paymentMethodId: gcash });
    await createTx({ description: 'Groceries run', category: 'groceries', amount: '820.75' });
    await createTx({
      type: 'INCOME',
      category: 'freelance',
      description: 'Logo job',
      amount: '3000',
    });

    const byType = await client.get('/finance/transactions?type=EXPENSE');
    expect(byType.body.total).toBe(2);
    const byMethod = await client.get(`/finance/transactions?paymentMethodId=${gcash}`);
    expect(byMethod.body.items.map((t: TransactionDTO) => t.description)).toEqual(['Jeepney']);
    const search = await client.get('/finance/transactions?q=groc');
    expect(search.body.items).toHaveLength(1);
    const paged = await client.get('/finance/transactions?pageSize=2&page=2');
    expect(paged.body).toMatchObject({ total: 3, totalPages: 2 });
    expect(paged.body.items).toHaveLength(1);
  });

  it('edits and deletes only the owner’s own transactions', async () => {
    const tx = await createTx();
    const edited = await client.patch(`/finance/transactions/${tx.id}`, {
      amount: '175',
      category: 'groceries',
    });
    expect(edited.status).toBe(200);
    expect(edited.body.transaction).toMatchObject({ amount: '175.00', category: 'groceries' });
    expect((await client.patch(`/finance/transactions/${tx.id}`, { type: 'INCOME' })).status).toBe(
      400,
    );

    const other = await createOtherUser(h.prisma);
    const foreign = await h.prisma.transaction.create({
      data: {
        userId: other.id,
        type: 'EXPENSE',
        amount: '10',
        category: 'food',
        occurredOn: new Date(`${today}T00:00:00Z`),
        description: 'Not yours',
      },
    });
    expect((await client.get(`/finance/transactions/${foreign.id}`)).status).toBe(404);
    expect((await client.delete(`/finance/transactions/${foreign.id}`)).status).toBe(404);
    expect((await client.delete(`/finance/transactions/${tx.id}`)).status).toBe(204);
  });

  it('exports CSV with signed amounts and formula-safe text', async () => {
    await createTx({ description: '=HYPERLINK("x")', notes: 'with, comma' });
    await createTx({ type: 'INCOME', category: 'salary', description: 'Pay', amount: '20000' });
    const res = await client.get(
      `/finance/transactions/export?from=${addDays(today, -1)}&to=${today}`,
    );
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    const lines = res.text
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toBe('Date,Type,Category,Description,Amount (PHP),Payment method,Bill,Notes');
    expect(lines).toContain(`${today},Expense,Food,"'=HYPERLINK(""x"")",-150.00,,,"with, comma"`);
    expect(lines).toContain(`${today},Income,Salary,Pay,20000.00,,,`);
    expect(
      (await client.get(`/finance/transactions/export?from=${today}&to=${addDays(today, 400)}`))
        .status,
    ).toBe(400);
  });

  it('summarises the month by category and by day', async () => {
    await createTx({ amount: '100' });
    await createTx({ category: 'groceries', amount: '400' });
    const res = await client.get(`/finance/summary?month=${month}`);
    expect(res.status).toBe(200);
    expect(res.body.byCategory.map((c: { category: string }) => c.category)).toEqual([
      'groceries',
      'food',
    ]);
    const day = res.body.byDay.find((d: { date: string }) => d.date === today);
    expect(day.expenses).toBe('500.00');
  });

  // ── Bills ─────────────────────────────────────────────────────────────────

  it('pays a bill with exactly one linked expense, and refuses a second payment', async () => {
    const bill = await createBill({ firstDueDate: addDays(today, -5) });
    expect(bill.nextDue?.status).toBe('overdue');

    const paid = await client.post(`/bills/${bill.id}/pay`, {});
    expect(paid.status).toBe(201);
    expect(paid.body.payment.dueDate).toBe(addDays(today, -5));
    expect(paid.body.transaction).toMatchObject({
      type: 'EXPENSE',
      amount: '8000.00',
      category: 'housing',
      source: 'BILL_PAYMENT',
      bill: { id: bill.id, name: 'Rent' },
    });
    expect(await h.prisma.transaction.count()).toBe(1);
    expect(await h.prisma.billPayment.count()).toBe(1);

    const again = await client.post(`/bills/${bill.id}/pay`, { dueDate: addDays(today, -5) });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('BILL_ALREADY_PAID');
    expect(await h.prisma.transaction.count()).toBe(1);
  });

  it('lets only one of two simultaneous payments of the same due date through', async () => {
    const bill = await createBill({ firstDueDate: today, frequency: 'ONE_TIME' });
    const results = await Promise.all([
      client.post(`/bills/${bill.id}/pay`, { dueDate: today }),
      client.post(`/bills/${bill.id}/pay`, { dueDate: today }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await h.prisma.transaction.count()).toBe(1);
    expect(await h.prisma.billPayment.count()).toBe(1);
  });

  it('keeps payment history: linked expenses change only through Bills', async () => {
    const bill = await createBill();
    const { body } = await client.post(`/bills/${bill.id}/pay`, { amount: '7950.50' });
    const txId = body.transaction.id;
    expect(
      (await client.patch(`/finance/transactions/${txId}`, { amount: '1' })).body.error.code,
    ).toBe('LINKED_RECORD');
    expect((await client.delete(`/finance/transactions/${txId}`)).status).toBe(409);
    expect((await client.delete(`/bills/${bill.id}`)).body.error.code).toBe('LINKED_RECORD');

    // A new amount applies to unpaid due dates; the payment keeps what was paid.
    await client.patch(`/bills/${bill.id}`, { amount: '8500' });
    const detail = await client.get(`/bills/${bill.id}`);
    expect(detail.body.payments[0].amount).toBe('7950.50');
    expect(detail.body.bill.nextDue.amount).toBe('8500.00');

    // Undoing removes the payment and its expense together.
    expect((await client.delete(`/bills/${bill.id}/payments/${body.payment.id}`)).status).toBe(204);
    expect(await h.prisma.transaction.count()).toBe(0);
    expect(await h.prisma.billPayment.count()).toBe(0);
    expect((await client.delete(`/bills/${bill.id}`)).status).toBe(204);
  });

  it('refuses due dates that are not the bill’s and future payment dates', async () => {
    const bill = await createBill({ firstDueDate: today });
    expect(
      (await client.post(`/bills/${bill.id}/pay`, { dueDate: addDays(today, 1) })).status,
    ).toBe(400);
    expect((await client.post(`/bills/${bill.id}/pay`, { paidOn: addDays(today, 1) })).status).toBe(
      400,
    );
    await client.patch(`/bills/${bill.id}`, { active: false });
    const archived = (await client.get('/bills?status=archived')).body.items[0] as BillDTO;
    expect(archived.nextDue).toBeNull();
    expect((await client.post(`/bills/${bill.id}/pay`, {})).status).toBe(409);
  });

  it('sends bill reminders and overdue notices once, at 8:00 Manila time', async () => {
    await createBill({
      name: 'Internet',
      category: 'internet',
      amount: '1699',
      firstDueDate: addDays(today, 3),
    });
    await createBill({
      name: 'Water',
      category: 'water',
      amount: '450',
      firstDueDate: addDays(today, -1),
      frequency: 'ONE_TIME',
    });
    const window = { from: at(today, 7 * 60 + 59), to: at(today, 8 * 60 + 1) };
    expect((await h.services.reminders.dispatch(window)).created).toBe(2);
    expect((await h.services.reminders.dispatch(window)).created).toBe(0);
    const items = (await client.get('/notifications')).body.items;
    expect(items.map((n: { title: string }) => n.title).sort()).toEqual([
      'Internet is due in 3 days',
      'Overdue: Water',
    ]);
  });

  // ── Budgets ───────────────────────────────────────────────────────────────

  it('computes the living budget and daily allowance from real records', async () => {
    const empty = (await client.get(`/budgets?month=${month}`)).body as BudgetResponse;
    expect(empty.configured).toBe(false);
    expect(empty.status.dailyAllowance).toBe('0.00');

    await createBill({ firstDueDate: `${month}-01` });
    const saved = await client.post('/budgets', {
      month,
      plannedIncome: '30000',
      plannedSavings: '5000',
      lines: [
        { category: 'groceries', limit: '4000', reserved: true },
        { category: 'food', limit: '3000' },
      ],
    });
    expect(saved.status).toBe(200);
    const b = saved.body as BudgetResponse;
    expect(b.configured).toBe(true);
    expect(b.status).toMatchObject({
      income: '30000.00',
      reservedBills: '8000.00',
      plannedSavings: '5000.00',
      reservedEssentials: '4000.00',
      availableLiving: '13000.00',
    });
    expect(b.status.dailyAllowance).toBe(
      (divideFloor(parseMoney('13000'), b.status.daysLeft) / 100).toFixed(2),
    );

    // Spending today: food counts, the bill payment and reserved groceries don't.
    await createTx({ amount: '2500' });
    await createTx({ category: 'groceries', amount: '1000' });
    const bill = (await client.get('/bills')).body.items[0] as BillDTO;
    await client.post(`/bills/${bill.id}/pay`, { dueDate: `${month}-01` });
    const after = (await client.get(`/budgets?month=${month}`)).body as BudgetResponse;
    expect(after.status.spentLiving).toBe('2500.00');
    expect(after.status.spentToday).toBe('2500.00');
    expect(after.status.remaining).toBe('10500.00');
    expect(after.status.billPayments).toBe('8000.00');
    expect(after.lines.find((l) => l.category === 'food')).toMatchObject({
      spent: '2500.00',
      percent: 83,
    });
    expect(after.alerts.map((a) => `${a.scope}:${a.level}`)).toEqual(['food:50', 'food:80']);

    // Alerts become notifications once per level.
    const window = { from: new Date(Date.now() - 60_000), to: new Date() };
    expect((await h.services.reminders.dispatch(window)).created).toBe(2);
    expect((await h.services.reminders.dispatch(window)).created).toBe(0);
  });

  it('validates budget plans', async () => {
    const res = await client.post('/budgets', {
      month,
      lines: [{ category: 'food', reserved: true }],
    });
    expect(res.status).toBe(400);
    expect((await client.post('/budgets', { month: '2026-13' })).status).toBe(400);
  });

  // ── Savings ───────────────────────────────────────────────────────────────

  it('derives balances from the ledger and never lets a withdrawal overdraw a goal', async () => {
    const goal = (
      await client.post('/savings/goals', {
        name: 'Emergency fund',
        targetAmount: '10000',
        isEmergencyFund: true,
      })
    ).body.goal;
    const add = (type: string, amount: string) =>
      client.post('/savings/entries', { goalId: goal.id, type, amount, date: today });

    expect((await add('CONTRIBUTION', '3000')).status).toBe(201);
    const over = await add('WITHDRAWAL', '3000.01');
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('INSUFFICIENT_SAVINGS');

    // Two withdrawals at once: the row lock lets only one take the money.
    const both = await Promise.all([add('WITHDRAWAL', '2000'), add('WITHDRAWAL', '2000')]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);

    const detail = (await client.get(`/savings/goals/${goal.id}`)).body;
    expect(detail.goal.balance).toBe('1000.00');
    expect(detail.entries.map((e: { balanceAfter: string }) => e.balanceAfter)).toEqual([
      '1000.00',
      '3000.00',
    ]);
    expect(
      (
        await client.post('/savings/entries', {
          goalId: goal.id,
          type: 'CONTRIBUTION',
          amount: '1',
          date: addDays(today, 1),
        })
      ).status,
    ).toBe(400);
  });

  it('marks milestones, notifies once, and archives instead of deleting history', async () => {
    const goal = (await client.post('/savings/goals', { name: 'Laptop', targetAmount: '40000' }))
      .body.goal;
    const res = await client.post('/savings/entries', {
      goalId: goal.id,
      type: 'CONTRIBUTION',
      amount: '20000',
      date: today,
    });
    expect(res.body.goal.percent).toBe(50);
    expect(
      res.body.goal.milestones.filter((m: { reachedOn: string | null }) => m.reachedOn),
    ).toHaveLength(2);
    const notes = (await client.get('/notifications')).body.items;
    expect(notes.map((n: { title: string }) => n.title)).toEqual(['Laptop: 50% of the goal saved']);

    expect((await client.delete(`/savings/goals/${goal.id}`)).body.error.code).toBe(
      'LINKED_RECORD',
    );
    await client.patch(`/savings/goals/${goal.id}`, { archived: true });
    expect((await client.get('/savings/goals')).body.goals).toHaveLength(0);
    expect((await client.get('/savings/goals?archived=true')).body.goals).toHaveLength(1);
    const blocked = await client.post('/savings/entries', {
      goalId: goal.id,
      type: 'CONTRIBUTION',
      amount: '1',
      date: today,
    });
    expect(blocked.status).toBe(409);
  });

  // ── Dashboard ─────────────────────────────────────────────────────────────

  it('fills the four finance widgets from real records', async () => {
    await client.post('/budgets', { month, plannedIncome: '20000' });
    await createTx({ amount: '500' });
    await createBill({
      firstDueDate: addDays(today, 2),
      name: 'Electricity',
      category: 'electricity',
      amount: '2300',
    });
    const goal = (await client.post('/savings/goals', { name: 'Trip', targetAmount: '5000' })).body
      .goal;
    await client.post('/savings/entries', {
      goalId: goal.id,
      type: 'CONTRIBUTION',
      amount: '1250',
      date: today,
    });

    const { widgets } = (await client.get('/dashboard')).body;
    const get = (id: string) => widgets.find((w: { id: string }) => w.id === id);
    expect(get('daily-allowance')).toMatchObject({
      status: 'ready',
      data: { configured: true, spentToday: '500.00' },
    });
    expect(get('monthly-budget')).toMatchObject({
      status: 'ready',
      data: {
        income: '20000.00',
        spentLiving: '500.00',
        topCategories: [{ category: 'food', amount: '500.00' }],
      },
    });
    expect(get('upcoming-bills').data.items[0]).toMatchObject({
      name: 'Electricity',
      status: 'due-soon',
    });
    expect(get('savings-progress').data).toMatchObject({
      totalSaved: '1250.00',
      goals: [{ name: 'Trip', percent: 25 }],
    });
  });
});
