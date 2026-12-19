import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  todayLocal,
  type FeedItem,
  type NotificationDTO,
  type SharedExpenseDTO,
  type SharedExpensesResponse,
  type TransactionDTO,
} from '@sls/shared';
import {
  ApiClient,
  createHarness,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const today = todayLocal();
const PARTNER = { displayName: 'Bea', password: 'a different long passphrase' };
const tokenOf = (link: string) => link.slice(link.indexOf('#') + 1);

describe('V2 personal management: private transactions and shared expenses', () => {
  let h: TestHarness;
  let owner: ApiClient;
  let partner: ApiClient;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    owner = new ApiClient(h.app);
    await setupOwner(owner);
  });
  afterAll(() => h.close());

  const connect = async () => {
    const inv = await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    partner = new ApiClient(h.app, 'workspace');
    const res = await partner.post('/auth/accept-invitation', {
      token: tokenOf(inv.body.link),
      ...PARTNER,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  };
  const tx = async (client: ApiClient, body: Record<string, unknown>) => {
    const res = await client.post('/finance/transactions', {
      type: 'EXPENSE',
      amount: '250.00',
      category: 'food',
      date: today,
      description: 'Lunch',
      ...body,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.transaction as TransactionDTO;
  };
  const ledger = async (client: ApiClient) => {
    const res = await client.get('/shared-expenses');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as SharedExpensesResponse;
  };
  const notices = async (client: ApiClient, type: string) =>
    ((await client.get('/notifications')).body.items as NotificationDTO[]).filter(
      (n) => n.type === type,
    );

  it('keeps transactions private by default, even from a partner who manages finances', async () => {
    await connect();
    await owner.patch('/workspace/permissions', { permissions: { 'finance.manage': true } });
    const secret = await tx(owner, { description: 'Gift for Bea', amount: '1500.00' });
    expect(secret.visibility).toBe('PRIVATE');
    const shared = await tx(owner, { description: 'Electric bill', visibility: 'SHARED' });

    // The partner sees only what is shared: in the list, totals, summary, by id and in exports.
    const list = (await partner.get('/finance/transactions')).body;
    expect(list.items.map((t: TransactionDTO) => t.description)).toEqual(['Electric bill']);
    expect(list.totals.expenses).toBe('250.00');
    const summary = (await partner.get('/finance/summary')).body;
    expect(summary.totals.expenses).toBe('250.00');
    expect((await partner.get(`/finance/transactions/${secret.id}`)).status).toBe(404);
    expect(
      (await partner.patch(`/finance/transactions/${secret.id}`, { amount: '1.00' })).status,
    ).toBe(404);
    expect((await partner.delete(`/finance/transactions/${secret.id}?confirm=true`)).status).toBe(
      404,
    );
    const csv = await partner.get(`/finance/transactions/export?from=${today}&to=${today}`);
    expect(csv.text).toContain('Electric bill');
    expect(csv.text).not.toContain('Gift for Bea');

    // What the partner records in the owner's books is shared; only the owner changes visibility.
    const hers = await tx(partner, { description: 'Groceries run' });
    expect(hers.visibility).toBe('SHARED');
    const refused = await partner.patch(`/finance/transactions/${shared.id}`, {
      visibility: 'PRIVATE',
    });
    expect(refused.status).toBe(403);
    const hidden = await owner.patch(`/finance/transactions/${shared.id}`, {
      visibility: 'PRIVATE',
    });
    expect(hidden.body.transaction.visibility).toBe('PRIVATE');
    expect((await partner.get(`/finance/transactions/${shared.id}`)).status).toBe(404);

    // The owner sees everything.
    const all = (await owner.get('/finance/transactions')).body.items as TransactionDTO[];
    expect(all).toHaveLength(3);
  });

  it('splits shared expenses, keeps a balance and settles up', async () => {
    expect((await ledger(owner)).connected).toBe(false);
    const solo = await owner.post('/shared-expenses', {
      date: today,
      description: 'Rent',
      category: 'housing',
      amount: '100.00',
      paidBy: 'ME',
      split: 'EQUAL',
    });
    expect(solo.status).toBe(409);

    await connect();
    const add = async (client: ApiClient, body: Record<string, unknown>) => {
      const res = await client.post('/shared-expenses', {
        date: today,
        category: 'groceries',
        ...body,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body.expense as SharedExpenseDTO;
    };
    // Odd centavo: the payer keeps it.
    const rent = await add(owner, {
      description: 'Rent',
      category: 'housing',
      amount: '10000.01',
      paidBy: 'ME',
      split: 'EQUAL',
    });
    expect(rent).toMatchObject({ myShare: '5000.01', theirShare: '5000.00', effect: '5000.00' });
    // Bea paid for groceries, 70/30 with her paying 70%.
    const food = await add(partner, {
      description: 'Groceries',
      amount: '2000.00',
      paidBy: 'ME',
      split: 'PERCENT',
      payerPercent: 70,
      addToMyBooks: true,
    });
    expect(food).toMatchObject({ myShare: '1400.00', theirShare: '600.00', inMyBooks: true });
    // Exact: the owner paid 300 of a 1,000 dinner Bea paid for... recorded by the owner.
    await add(owner, {
      description: 'Dinner out',
      category: 'food',
      amount: '1000.00',
      paidBy: 'THEM',
      split: 'EXACT',
      payerShare: '700.00',
    });
    const bad = await owner.post('/shared-expenses', {
      date: today,
      description: 'Too much',
      category: 'food',
      amount: '100.00',
      paidBy: 'ME',
      split: 'EXACT',
      payerShare: '150.00',
    });
    expect(bad.status).toBe(400);

    // Owner: Bea owes 5,000 for rent; owner owes 600 + 300 = 900. Net: Bea owes 4,100.
    let mine = await ledger(owner);
    expect(mine.balance).toBe('4100.00');
    expect(mine.balanceText).toBe('Bea owes you ₱4,100.00');
    expect(mine.monthTotals).toEqual({ total: '13000.01', mine: '5900.01', theirs: '7100.00' });
    const hers = await ledger(partner.inSpace('personal'));
    expect(hers.balance).toBe('-4100.00');
    expect(hers.items.map((i) => i.inTheirBooks)).toEqual([false, false, false]);
    expect(hers.items.find((i) => i.description === 'Groceries')?.inMyBooks).toBe(true);

    // Her share went to her own books only, as a private expense.
    const herBooks = (await partner.inSpace('personal').get('/finance/transactions')).body
      .items as TransactionDTO[];
    expect(herBooks).toEqual([
      expect.objectContaining({
        amount: '1400.00',
        visibility: 'PRIVATE',
        sharedExpenseId: food.id,
      }),
    ]);
    const ownerBooks = (await owner.get('/finance/transactions')).body.items as TransactionDTO[];
    expect(ownerBooks).toEqual([]);

    // Amounts can't change once a share is in someone's books.
    const locked = await owner.patch(`/shared-expenses/${food.id}`, { amount: '10.00' });
    expect(locked.status).toBe(409);
    const renamed = await owner.patch(`/shared-expenses/${food.id}`, { description: 'Market' });
    expect(renamed.body.expense.description).toBe('Market');

    // Settle up: Bea pays 4,100.
    const paid = await partner.post('/shared-expenses/settlements', {
      direction: 'I_PAID',
      amount: '4100.00',
      date: today,
      note: 'GCash',
    });
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    mine = await ledger(owner);
    expect(mine.balance).toBe('0.00');
    expect(mine.balanceText).toBe('You’re all settled up');
    expect(mine.settlements[0]).toMatchObject({ amount: '4100.00', from: { isMe: false } });

    // Each saw the other's changes as notifications and in the Together feed.
    expect((await notices(owner, 'SHARED_EXPENSE')).map((n) => n.title)).toEqual([
      'Bea recorded paying you ₱4,100.00',
      'Bea added a shared expense: “Groceries”',
    ]);
    expect((await notices(partner, 'SHARED_EXPENSE')).map((n) => n.title)).toEqual([
      'Ana Reyes added a shared expense: “Dinner out”',
      'Ana Reyes added a shared expense: “Rent”',
    ]);
    const feed = (await owner.get('/together/feed')).body.items as FeedItem[];
    expect(feed.filter((f) => f.kind === 'expense').map((f) => f.text)).toEqual([
      'recorded a payment of ₱4,100.00 to you',
      'added a shared expense “Dinner out” (₱1,000.00)',
      'added a shared expense “Groceries” (₱2,000.00)',
      'added a shared expense “Rent” (₱10,000.01)',
    ]);

    // A partner without "Shared expenses" can read the ledger but not change it.
    await owner.patch('/workspace/permissions', { permissions: { 'expenses.share': false } });
    expect((await ledger(partner)).mayEdit).toBe(false);
    expect((await partner.delete(`/shared-expenses/${rent.id}`)).status).toBe(403);
    // Deleting keeps the share someone already put in their own books.
    expect((await owner.delete(`/shared-expenses/${food.id}`)).status).toBe(204);
    const after = (await partner.inSpace('personal').get('/finance/transactions')).body.items;
    expect(after[0]).toMatchObject({ amount: '1400.00', sharedExpenseId: null });
  });

  it('adds a share to someone’s books later, once, and refuses the future', async () => {
    await connect();
    const res = await owner.post('/shared-expenses', {
      date: today,
      description: 'Internet',
      category: 'internet',
      amount: '1699.00',
      paidBy: 'ME',
      split: 'EQUAL',
    });
    const id = res.body.expense.id as string;
    const added = await partner.post(`/shared-expenses/${id}/my-books`, {});
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    expect(added.body.expense).toMatchObject({ inMyBooks: true, myShare: '849.50' });
    expect((await partner.post(`/shared-expenses/${id}/my-books`, {})).status).toBe(409);
    const future = await owner.post('/shared-expenses', {
      date: addDays(today, 2),
      description: 'Later',
      category: 'food',
      amount: '10.00',
      paidBy: 'ME',
      split: 'EQUAL',
    });
    expect(future.status).toBe(400);
    // Someone outside the pair can't see or touch it.
    const outsider = new ApiClient(h.app);
    expect((await outsider.get('/shared-expenses')).status).toBe(401);
  });
});
