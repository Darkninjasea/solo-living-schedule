/**
 * Phase 4 groceries and inventory for the Claude edition, ported from
 * server/src/modules/kitchen/groceries.service.ts with the same rules and response shapes.
 *
 * Claude's storage has no multi-document transactions. Confirming a purchase writes the expense
 * first, with an id derived from the list's, so confirming twice (two devices) can only make one
 * expense; then the list. A shopping list keeps its items inside it; an inventory item keeps its
 * most recent changes inside it.
 */
import {
  APP_TIMEZONE,
  addDays,
  aggregateIngredients,
  formatQuantity,
  inventoryStatus,
  parseMoney,
  parseQuantity,
  startOfLocalDay,
  stockKey,
  subtractStock,
  toMoneyString,
  todayLocal,
  type CompleteListResponse,
  type InventoryItemDTO,
  type InventoryListResponse,
  type InventoryUsageDTO,
  type ShoppingItemDTO,
  type ShoppingListDTO,
  type ShoppingListDetailResponse,
  type StockReason,
  type UseRecipeResponse,
} from '@sls/shared';
import type {
  CompleteListInput,
  InventoryAdjustInput,
  InventoryItemInput,
  InventoryItemPatchInput,
  InventoryListQuery,
  ListFromPlanInput,
  ShoppingItemInput,
  ShoppingItemPatchInput,
  ShoppingListInput,
  ShoppingListPatchInput,
  UseRecipeInput,
} from '@sls/validation';
import { ApiError } from '../services/api-error';
import type { LocalTransactionService } from './finance';
import type { LocalMealPlanService } from './kitchen';
import { KEEP_USAGE, type InventoryRow, type ShoppingListRow } from './records';
import { newId, stableId, type NewNotification, type NotificationService } from './services';
import type { LocalStore } from './store';

const TZ = APP_TIMEZONE;
const NOTICE_HOUR_MS = 8 * 60 * 60 * 1000;
const validation = (path: string, message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, [{ path, message }]);
const conflict = (message: string) => new ApiError(409, 'CONFLICT', message);
const notFound = (message: string) => new ApiError(404, 'NOT_FOUND', message);
const money = (v: string | null | undefined) => (v ? parseMoney(v) : null);
const qty = (v: string | null | undefined) => (v ? parseQuantity(v) : null);

type Item = ShoppingListRow['items'][number];

export class LocalGroceryService {
  constructor(
    private readonly store: LocalStore,
    private readonly transactions: LocalTransactionService,
    private readonly mealPlans: LocalMealPlanService,
    private readonly notifications: NotificationService,
  ) {}

  // ── Shopping lists ─────────────────────────────────────────────────────────

  private itemDTO(listId: string, i: Item, position: number): ShoppingItemDTO {
    return {
      id: i.id,
      listId,
      name: i.name,
      quantity: i.quantity === null ? null : formatQuantity(i.quantity),
      unit: i.unit,
      estimatedPrice: i.estimatedPrice === null ? null : toMoneyString(i.estimatedPrice),
      actualPrice: i.actualPrice === null ? null : toMoneyString(i.actualPrice),
      purchased: i.purchased,
      location: i.location,
      note: i.note,
      position,
    };
  }

  private listDTO(r: ShoppingListRow): ShoppingListDTO {
    const sum = (pick: (i: Item) => number | null) =>
      toMoneyString(r.items.reduce((s, i) => s + (pick(i) ?? 0), 0));
    return {
      id: r.id,
      name: r.name,
      notes: r.notes,
      itemCount: r.items.length,
      purchasedCount: r.items.filter((i) => i.purchased).length,
      estimatedTotal: sum((i) => i.estimatedPrice),
      actualTotal: sum((i) => (i.purchased ? i.actualPrice : null)),
      completedAt: r.completedAt?.toISOString() ?? null,
      // Like the server's ON DELETE SET NULL: a deleted expense is no longer linked.
      transactionId:
        r.transactionId && this.store.rows.transactions.has(r.transactionId)
          ? r.transactionId
          : null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  lists(): ShoppingListDTO[] {
    return [...this.store.rows.shoppinglists.values()]
      .sort(
        (a, b) =>
          Number(a.completedAt !== null) - Number(b.completedAt !== null) ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      )
      .map((r) => this.listDTO(r));
  }

  private listRow(id: string): ShoppingListRow {
    const row = this.store.rows.shoppinglists.get(id);
    if (!row) throw notFound('Shopping list not found');
    return row;
  }

  detail(id: string): ShoppingListDetailResponse {
    const row = this.listRow(id);
    return { list: this.listDTO(row), items: row.items.map((i, n) => this.itemDTO(row.id, i, n)) };
  }

  private newItem(i: ShoppingItemInput): Item {
    return {
      id: newId(),
      name: i.name,
      quantity: qty(i.quantity),
      unit: i.unit ?? null,
      estimatedPrice: money(i.estimatedPrice),
      actualPrice: null,
      purchased: false,
      location: i.location,
      note: i.note ?? null,
    };
  }

  async createList(
    input: ShoppingListInput,
    now: Date = new Date(),
  ): Promise<ShoppingListDetailResponse> {
    const row: ShoppingListRow = {
      id: newId(),
      name: input.name,
      notes: input.notes ?? null,
      completedAt: null,
      transactionId: null,
      items: input.items.map((i) => this.newItem(i)),
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('shoppinglists', row);
    return this.detail(row.id);
  }

  async listFromPlan(input: ListFromPlanInput): Promise<ShoppingListDetailResponse> {
    const needed = this.mealPlans.groceries({ from: input.from, to: input.to });
    if (needed.items.length === 0) throw validation('to', 'No planned recipe meals in these dates');
    const aggregated = needed.items.map((i) => ({
      name: i.name,
      unit: i.unit,
      quantity: i.quantity === null ? null : parseQuantity(i.quantity),
      estimatedCost: i.estimatedCost === null ? null : parseMoney(i.estimatedCost),
      recipes: i.recipes,
    }));
    const stock = input.subtractStock
      ? [...this.store.rows.inventory.values()].map((s) => ({
          name: s.name,
          unit: s.unit,
          quantity: s.quantity,
        }))
      : [];
    const toBuy = subtractStock(aggregated, stock);
    if (toBuy.length === 0) {
      throw validation('to', 'Everything for these meals is already in stock');
    }
    return this.createList({
      name: input.name,
      notes: `For meals planned ${input.from} to ${input.to}`,
      items: toBuy.map((i) => ({
        name: i.name,
        quantity: i.quantity === null ? null : formatQuantity(i.quantity),
        unit: (i.unit ?? null) as ShoppingItemInput['unit'],
        estimatedPrice:
          i.estimatedCost && i.estimatedCost > 0 ? toMoneyString(i.estimatedCost) : null,
        location: 'PANTRY',
        note: i.recipes.join(', ').slice(0, 200),
      })),
    });
  }

  private assertOpen(row: ShoppingListRow) {
    if (row.completedAt) throw conflict('This list is done. Its purchase was confirmed.');
  }

  async updateList(id: string, patch: ShoppingListPatchInput, now: Date = new Date()) {
    const row = this.listRow(id);
    await this.store.put('shoppinglists', {
      ...row,
      ...(patch.name !== undefined && { name: patch.name }),
      ...(patch.notes !== undefined && { notes: patch.notes ?? null }),
      updatedAt: now,
    });
    return this.detail(id);
  }

  async removeList(id: string): Promise<void> {
    this.listRow(id);
    await this.store.remove('shoppinglists', id);
  }

  async addItem(listId: string, input: ShoppingItemInput, now: Date = new Date()) {
    const row = this.listRow(listId);
    this.assertOpen(row);
    const item = this.newItem(input);
    await this.store.put('shoppinglists', { ...row, items: [...row.items, item], updatedAt: now });
    return this.itemDTO(row.id, item, row.items.length);
  }

  private findItem(id: string): { list: ShoppingListRow; index: number } {
    for (const list of this.store.rows.shoppinglists.values()) {
      const index = list.items.findIndex((i) => i.id === id);
      if (index >= 0) return { list, index };
    }
    throw notFound('Item not found');
  }

  async updateItem(id: string, patch: ShoppingItemPatchInput, now: Date = new Date()) {
    const { list, index } = this.findItem(id);
    this.assertOpen(list);
    const item: Item = { ...list.items[index]! };
    if (patch.name !== undefined) item.name = patch.name;
    if (patch.quantity !== undefined) item.quantity = qty(patch.quantity);
    if (patch.unit !== undefined) item.unit = patch.unit ?? null;
    if (patch.estimatedPrice !== undefined) item.estimatedPrice = money(patch.estimatedPrice);
    if (patch.actualPrice !== undefined) item.actualPrice = money(patch.actualPrice);
    if (patch.purchased !== undefined) item.purchased = patch.purchased;
    if (patch.location !== undefined) item.location = patch.location;
    if (patch.note !== undefined) item.note = patch.note ?? null;
    const items = list.items.map((x, n) => (n === index ? item : x));
    await this.store.put('shoppinglists', { ...list, items, updatedAt: now });
    return this.itemDTO(list.id, item, index);
  }

  async removeItem(id: string, now: Date = new Date()): Promise<void> {
    const { list, index } = this.findItem(id);
    this.assertOpen(list);
    const items = list.items.filter((_, n) => n !== index);
    await this.store.put('shoppinglists', { ...list, items, updatedAt: now });
  }

  async complete(
    id: string,
    input: CompleteListInput,
    now: Date = new Date(),
  ): Promise<CompleteListResponse> {
    const list = this.listRow(id);
    this.assertOpen(list);
    const bought = list.items.filter((i) => i.purchased);
    if (bought.length === 0) throw validation('items', 'Tick the items you bought first');
    let transaction = null;
    if (input.recordExpense && input.amount) {
      transaction = await this.transactions.create(
        {
          type: 'EXPENSE',
          amount: input.amount,
          category: 'groceries',
          date: input.date,
          description: list.name.slice(0, 120),
          notes: `${bought.length} ${bought.length === 1 ? 'item' : 'items'} from a shopping list`,
          paymentMethodId: input.paymentMethodId ?? null,
        },
        now,
        stableId(`grocery:${list.id}`),
      );
    }
    try {
      await this.store.put('shoppinglists', {
        ...list,
        completedAt: now,
        transactionId: transaction?.id ?? null,
        updatedAt: now,
      });
    } catch (error) {
      if (transaction) await this.transactions.remove(transaction.id).catch(() => undefined);
      throw error;
    }
    let inventoryUpdated = 0;
    if (input.addToInventory) {
      for (const item of bought) {
        if (item.quantity === null) continue;
        await this.addStock(item, input.date, list.name, now);
        inventoryUpdated++;
      }
    }
    return { list: this.detail(id).list, transaction, inventoryUpdated };
  }

  // ── Inventory ──────────────────────────────────────────────────────────────

  private stockDTO(r: InventoryRow, today: string): InventoryItemDTO {
    return {
      id: r.id,
      name: r.name,
      location: r.location,
      quantity: formatQuantity(r.quantity),
      unit: r.unit,
      lowStockAt: r.lowStockAt === null ? null : formatQuantity(r.lowStockAt),
      expiresOn: r.expiresOn,
      notes: r.notes,
      ...inventoryStatus(r, today),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  inventory(q: InventoryListQuery, now: Date = new Date()): InventoryListResponse {
    const today = todayLocal(now, TZ);
    const needle = q.q?.toLowerCase();
    const items = [...this.store.rows.inventory.values()]
      .filter(
        (r) =>
          (!q.location || r.location === q.location) &&
          (!needle || r.name.toLowerCase().includes(needle)),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((r) => this.stockDTO(r, today));
    return {
      items,
      counts: {
        lowStock: items.filter((i) => i.lowStock).length,
        expiringSoon: items.filter((i) => i.expiry === 'SOON').length,
        expired: items.filter((i) => i.expiry === 'EXPIRED').length,
      },
    };
  }

  private stockRow(id: string): InventoryRow {
    const row = this.store.rows.inventory.get(id);
    if (!row) throw notFound('Item not found');
    return row;
  }

  private withChange(
    row: InventoryRow,
    change: number,
    reason: StockReason,
    date: string,
    note: string | null,
    now: Date,
  ): InventoryRow {
    if (change === 0) return { ...row, updatedAt: now };
    const entry = { id: newId(), change, reason, note, date, createdAt: now };
    return {
      ...row,
      quantity: row.quantity + change,
      usage: [entry, ...row.usage].slice(0, KEEP_USAGE),
      updatedAt: now,
    };
  }

  private async addStock(item: Item, date: string, note: string, now: Date) {
    const match = [...this.store.rows.inventory.values()].find(
      (r) => stockKey(r.name, r.unit) === stockKey(item.name, item.unit),
    );
    const base: InventoryRow = match ?? {
      id: newId(),
      name: item.name,
      location: item.location,
      quantity: 0,
      unit: item.unit,
      lowStockAt: null,
      expiresOn: null,
      notes: null,
      usage: [],
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put(
      'inventory',
      this.withChange(base, item.quantity!, 'PURCHASED', date, note, now),
    );
  }

  async createStock(input: InventoryItemInput, now: Date = new Date()): Promise<InventoryItemDTO> {
    const today = todayLocal(now, TZ);
    const base: InventoryRow = {
      id: newId(),
      name: input.name,
      location: input.location,
      quantity: 0,
      unit: input.unit ?? null,
      lowStockAt: qty(input.lowStockAt),
      expiresOn: input.expiresOn ?? null,
      notes: input.notes ?? null,
      usage: [],
      createdAt: now,
      updatedAt: now,
    };
    const row = this.withChange(base, parseQuantity(input.quantity), 'ADDED', today, null, now);
    await this.store.put('inventory', row);
    return this.stockDTO(row, today);
  }

  async updateStock(id: string, patch: InventoryItemPatchInput, now: Date = new Date()) {
    const today = todayLocal(now, TZ);
    const row = this.stockRow(id);
    let next: InventoryRow = { ...row, updatedAt: now };
    if (patch.name !== undefined) next.name = patch.name;
    if (patch.location !== undefined) next.location = patch.location;
    if (patch.unit !== undefined) next.unit = patch.unit ?? null;
    if (patch.lowStockAt !== undefined) next.lowStockAt = qty(patch.lowStockAt);
    if (patch.expiresOn !== undefined) next.expiresOn = patch.expiresOn ?? null;
    if (patch.notes !== undefined) next.notes = patch.notes ?? null;
    if (patch.quantity !== undefined) {
      next = this.withChange(
        next,
        parseQuantity(patch.quantity) - row.quantity,
        'ADJUSTED',
        today,
        null,
        now,
      );
    }
    await this.store.put('inventory', next);
    await this.lowStockNotice(row, next, today, now);
    return this.stockDTO(next, today);
  }

  async removeStock(id: string): Promise<void> {
    this.stockRow(id);
    await this.store.remove('inventory', id);
  }

  async adjust(id: string, input: InventoryAdjustInput, now: Date = new Date()) {
    const today = todayLocal(now, TZ);
    const row = this.stockRow(id);
    const amount = parseQuantity(input.quantity);
    const change = input.reason === 'ADDED' ? amount : -Math.min(row.quantity, amount);
    const next = this.withChange(row, change, input.reason, input.date, input.note ?? null, now);
    await this.store.put('inventory', next);
    await this.lowStockNotice(row, next, today, now);
    return this.stockDTO(next, today);
  }

  usage(id: string): InventoryUsageDTO[] {
    const row = this.stockRow(id);
    return row.usage.slice(0, 50).map((u) => ({
      id: u.id,
      itemId: row.id,
      change: (u.change < 0 ? '-' : '') + formatQuantity(Math.abs(u.change)),
      reason: u.reason,
      note: u.note,
      date: u.date,
      createdAt: u.createdAt.toISOString(),
    }));
  }

  async useRecipe(input: UseRecipeInput, now: Date = new Date()): Promise<UseRecipeResponse> {
    const today = todayLocal(now, TZ);
    const recipe = this.store.rows.recipes.get(input.recipeId);
    if (!recipe) throw notFound('Recipe not found');
    const needed = aggregateIngredients([
      {
        recipe: {
          name: recipe.name,
          servings: recipe.servings,
          ingredients: recipe.ingredients.map((i) => ({
            name: i.name,
            quantity: i.quantity,
            unit: i.unit,
            estimatedCost: i.estimatedCost,
          })),
        },
        servings: parseQuantity(input.servings),
      },
    ]).filter((i) => i.quantity !== null);
    const result: UseRecipeResponse = { used: [], missing: [] };
    for (const need of needed) {
      const match = [...this.store.rows.inventory.values()].find(
        (s) => stockKey(s.name, s.unit) === stockKey(need.name, need.unit),
      );
      const take = Math.min(match?.quantity ?? 0, need.quantity!);
      if (match && take > 0) {
        const next = this.withChange(match, -take, 'COOKED', input.date, recipe.name, now);
        await this.store.put('inventory', next);
        await this.lowStockNotice(match, next, today, now);
        result.used.push({
          itemId: match.id,
          name: match.name,
          unit: match.unit,
          quantity: formatQuantity(take),
        });
      }
      if (take < need.quantity!) {
        result.missing.push({
          name: need.name,
          unit: need.unit,
          short: formatQuantity(need.quantity! - take),
        });
      }
    }
    return result;
  }

  // ── Notices ────────────────────────────────────────────────────────────────

  private async lowStockNotice(
    before: InventoryRow,
    after: InventoryRow,
    today: string,
    now: Date,
  ) {
    if (after.lowStockAt === null) return;
    if (before.quantity <= after.lowStockAt || after.quantity > after.lowStockAt) return;
    await this.notifications.createMany(
      [
        {
          type: 'INVENTORY_ALERT',
          title: `Running low: ${after.name}`,
          body: `${formatQuantity(after.quantity)}${after.unit ? ` ${after.unit}` : ''} left`,
          link: '/groceries',
          dedupeKey: `low-stock:${after.id}:${today}`,
          scheduledFor: now,
        },
      ],
      now,
    );
  }

  /** Expiry reminders at 8:00 Manila time, the day before an item expires. */
  notices(from: Date, to: Date): NewNotification[] {
    const first = addDays(todayLocal(from, TZ), 1);
    const last = addDays(todayLocal(to, TZ), 1);
    const result: NewNotification[] = [];
    for (const r of this.store.rows.inventory.values()) {
      if (!r.expiresOn || r.quantity <= 0 || r.expiresOn < first || r.expiresOn > last) continue;
      const at = startOfLocalDay(addDays(r.expiresOn, -1), TZ).getTime() + NOTICE_HOUR_MS;
      if (at <= from.getTime() || at > to.getTime()) continue;
      result.push({
        type: 'INVENTORY_ALERT',
        title: `${r.name} expires tomorrow`,
        body: `${formatQuantity(r.quantity)}${r.unit ? ` ${r.unit}` : ''} in the ${r.location.toLowerCase()}`,
        link: '/groceries',
        dedupeKey: `expiry:${r.id}:${r.expiresOn}`,
        scheduledFor: new Date(at),
      });
    }
    return result;
  }
}
