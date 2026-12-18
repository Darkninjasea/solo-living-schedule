import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  InventoryItemDTO,
  InventoryListResponse,
  ShoppingListDetailResponse,
} from '@sls/shared';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const DAY = '2026-12-15';

describe('groceries and inventory', () => {
  let h: TestHarness;
  let client: ApiClient;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    client = new ApiClient(h.app);
    await setupOwner(client);
  });
  afterAll(() => h.close());

  const newList = async (items: Array<Record<string, unknown>>) =>
    (await client.post('/groceries/lists', { name: 'Weekly market', items }))
      .body as ShoppingListDetailResponse;

  it('keeps estimates out of Finance until the purchase is confirmed, then records it once', async () => {
    const d = await newList([
      { name: 'Eggs', quantity: '12', unit: 'piece', estimatedPrice: '96', location: 'FRIDGE' },
      { name: 'Rice', quantity: '2', unit: 'kg', estimatedPrice: '110' },
      {
        name: 'Dish soap',
        quantity: '1',
        unit: 'pack',
        estimatedPrice: '45',
        location: 'HOUSEHOLD',
      },
    ]);
    expect(d.list).toMatchObject({ itemCount: 3, estimatedTotal: '251.00', actualTotal: '0.00' });
    expect((await client.get('/finance/transactions?month=2026-12')).body.items).toHaveLength(0);

    const [eggs, rice] = d.items;
    await client.patch(`/groceries/items/${eggs!.id}`, { purchased: true, actualPrice: '102.50' });
    await client.patch(`/groceries/items/${rice!.id}`, { purchased: true, actualPrice: '105' });
    const detail = (await client.get(`/groceries/lists/${d.list.id}`))
      .body as ShoppingListDetailResponse;
    expect(detail.list).toMatchObject({ purchasedCount: 2, actualTotal: '207.50' });

    const noAmount = await client.post(`/groceries/lists/${d.list.id}/complete`, {
      date: DAY,
      recordExpense: true,
      addToInventory: false,
    });
    expect(noAmount.status).toBe(400);
    expect(noAmount.body.error.details[0].path).toBe('amount');

    const done = await client.post(`/groceries/lists/${d.list.id}/complete`, {
      date: DAY,
      recordExpense: true,
      amount: '207.50',
      addToInventory: true,
    });
    expect(done.status).toBe(200);
    expect(done.body.transaction).toMatchObject({
      type: 'EXPENSE',
      amount: '207.50',
      category: 'groceries',
    });
    expect(done.body.list.transactionId).toBe(done.body.transaction.id);
    expect(done.body.inventoryUpdated).toBe(2);

    const again = await client.post(`/groceries/lists/${d.list.id}/complete`, {
      date: DAY,
      recordExpense: true,
      amount: '207.50',
      addToInventory: true,
    });
    expect(again.status).toBe(409);
    expect((await client.get('/finance/transactions?month=2026-12')).body.items).toHaveLength(1);
    // A finished list can't be changed.
    expect((await client.patch(`/groceries/items/${eggs!.id}`, { actualPrice: '1' })).status).toBe(
      409,
    );

    const stock = (await client.get('/inventory')).body as InventoryListResponse;
    expect(stock.items.map((i) => [i.name, i.location, i.quantity, i.unit])).toEqual([
      ['Eggs', 'FRIDGE', '12', 'piece'],
      ['Rice', 'PANTRY', '2', 'kg'],
    ]);
  });

  it('can confirm a purchase without recording spending', async () => {
    const d = await newList([{ name: 'Bread', quantity: '1', unit: 'pack', estimatedPrice: '60' }]);
    await client.patch(`/groceries/items/${d.items[0]!.id}`, { purchased: true });
    const done = await client.post(`/groceries/lists/${d.list.id}/complete`, {
      date: DAY,
      recordExpense: false,
      addToInventory: false,
    });
    expect(done.body).toMatchObject({ transaction: null, inventoryUpdated: 0 });
    expect((await client.get('/finance/transactions?month=2026-12')).body.items).toHaveLength(0);
    const empty = await newList([{ name: 'Milk' }]);
    const refused = await client.post(`/groceries/lists/${empty.list.id}/complete`, {
      date: DAY,
      recordExpense: false,
      addToInventory: false,
    });
    expect(refused.status).toBe(400);
  });

  it('tracks stock, usage, low stock and expiry without going below zero', async () => {
    const created = await client.post('/inventory', {
      name: 'Cooking oil',
      location: 'PANTRY',
      quantity: '1',
      unit: 'l',
      lowStockAt: '0.25',
      expiresOn: '2026-12-17',
    });
    expect(created.status).toBe(201);
    const item = created.body.item as InventoryItemDTO;
    expect(item).toMatchObject({ lowStock: false });

    const used = await client.post(`/inventory/${item.id}/adjust`, {
      reason: 'USED',
      quantity: '0.8',
      date: DAY,
    });
    expect(used.body.item).toMatchObject({ quantity: '0.2', lowStock: true });
    const notes = (await client.get('/notifications?unreadOnly=false')).body.items;
    expect(notes.map((n: { title: string }) => n.title)).toContain('Running low: Cooking oil');

    const over = await client.post(`/inventory/${item.id}/adjust`, {
      reason: 'DISCARDED',
      quantity: '5',
      date: DAY,
    });
    expect(over.body.item.quantity).toBe('0');
    await client.patch(`/inventory/${item.id}`, { quantity: '2' });

    const usage = (await client.get(`/inventory/${item.id}/usage`)).body.items;
    expect(usage.map((u: { change: string; reason: string }) => [u.change, u.reason])).toEqual([
      ['2', 'ADJUSTED'],
      ['-0.2', 'DISCARDED'],
      ['-0.8', 'USED'],
      ['1', 'ADDED'],
    ]);

    // Expiry reminder at 8:00 Manila the day before (Dec 16, 00:00 UTC).
    const notices = await h.services.groceries.notices(
      (
        await h.prisma.user.findFirstOrThrow({
          where: { email: { not: { startsWith: 'other-' } } },
        })
      ).id,
      new Date('2026-12-15T23:00:00Z'),
      new Date('2026-12-16T01:00:00Z'),
    );
    expect(notices.map((n) => n.title)).toEqual(['Cooking oil expires tomorrow']);
  });

  it('builds a list from the meal plan, minus stock, and cooking deducts ingredients', async () => {
    const recipe = (
      await client.post('/recipes', {
        name: 'Tortang talong',
        category: 'main',
        servings: 2,
        ingredients: [
          { name: 'Eggplant', quantity: '2', unit: 'piece', estimatedCost: '40' },
          { name: 'Eggs', quantity: '3', unit: 'piece', estimatedCost: '27' },
          { name: 'Salt', quantity: null, unit: null },
        ],
        steps: [{ text: 'Grill, dip, fry.' }],
      })
    ).body.recipe;
    await client.post('/meal-plans', {
      date: DAY,
      meal: 'LUNCH',
      recipeId: recipe.id,
      servings: '4',
    });
    await client.post('/inventory', {
      name: 'eggs',
      location: 'FRIDGE',
      quantity: '4',
      unit: 'piece',
    });
    await client.post('/inventory', { name: 'Salt', location: 'PANTRY', quantity: '1' });

    const made = await client.post('/groceries/lists/from-plan', {
      name: 'For lunch',
      from: DAY,
      to: DAY,
    });
    expect(made.status).toBe(201);
    const items = (made.body as ShoppingListDetailResponse).items;
    // Needs 4 eggplant and 6 eggs; 4 eggs in stock → buy 2 (₱54 × 2/6 = ₱18). Salt is in stock.
    expect(items.map((i) => [i.name, i.quantity, i.estimatedPrice])).toEqual([
      ['Eggplant', '4', '80.00'],
      ['Eggs', '2', '18.00'],
    ]);

    const cooked = await client.post('/inventory/use-recipe', {
      recipeId: recipe.id,
      servings: '2',
      date: DAY,
    });
    expect(cooked.body.used).toEqual([expect.objectContaining({ name: 'eggs', quantity: '3' })]);
    expect(cooked.body.missing).toEqual([{ name: 'Eggplant', unit: 'piece', short: '2' }]);
    const eggs = ((await client.get('/inventory?q=egg')).body as InventoryListResponse).items[0]!;
    expect(eggs.quantity).toBe('1');
  });

  it('stays owner-scoped', async () => {
    const other = await createOtherUser(h.prisma);
    const theirs = await h.prisma.inventoryItem.create({
      data: { userId: other.id, name: 'Theirs', location: 'PANTRY', quantity: '1' },
    });
    expect(
      (
        await client.post(`/inventory/${theirs.id}/adjust`, {
          reason: 'USED',
          quantity: '1',
          date: DAY,
        })
      ).status,
    ).toBe(404);
    const list = await h.prisma.shoppingList.create({
      data: { userId: other.id, name: 'Theirs', items: { create: [{ position: 0, name: 'X' }] } },
      include: { items: true },
    });
    expect((await client.get(`/groceries/lists/${list.id}`)).status).toBe(404);
    expect(
      (await client.patch(`/groceries/items/${list.items[0]!.id}`, { purchased: true })).status,
    ).toBe(404);
  });
});
