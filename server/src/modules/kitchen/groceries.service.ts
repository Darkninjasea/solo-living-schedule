import {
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
  addDays,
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
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { AppError } from '../../utils/errors.ts';
import { dbDateToLocal, localDateToDb } from '../finance/finance-common.ts';
import type { PaymentMethodService } from '../finance/payment-methods.service.ts';
import { moneyVisibility, type TransactionService } from '../finance/transactions.service.ts';
import type { NewNotification } from '../notifications/notifications.service.ts';
import { plannedRecipe, type MealPlanService } from './meal-plans.service.ts';

type Tx = Prisma.TransactionClient;
type ListRow = Prisma.ShoppingListGetPayload<{ include: { items: true } }>;
type ItemRow = Prisma.ShoppingItemGetPayload<object>;
type StockRow = Prisma.InventoryItemGetPayload<object>;

const th = (d: Prisma.Decimal) => parseQuantity(d.toFixed(3));
const cents = (d: Prisma.Decimal) => parseMoney(d.toFixed(2));
const NOTICE_HOUR_MS = 8 * 60 * 60 * 1000;

export class GroceryService {
  constructor(
    private readonly ctx: AppContext,
    private readonly paymentMethods: PaymentMethodService,
    private readonly transactions: TransactionService,
    private readonly mealPlans: MealPlanService,
  ) {}

  private get tz() {
    return this.ctx.config.timezone;
  }

  // ── Shopping lists ─────────────────────────────────────────────────────────

  private itemDTO(r: ItemRow): ShoppingItemDTO {
    return {
      id: r.id,
      listId: r.listId,
      name: r.name,
      quantity: r.quantity === null ? null : formatQuantity(th(r.quantity)),
      unit: r.unit,
      estimatedPrice: r.estimatedPrice === null ? null : r.estimatedPrice.toFixed(2),
      actualPrice: r.actualPrice === null ? null : r.actualPrice.toFixed(2),
      purchased: r.purchased,
      location: r.location,
      note: r.note,
      position: r.position,
    };
  }

  private listDTO(r: ListRow): ShoppingListDTO {
    const sum = (pick: (i: ItemRow) => Prisma.Decimal | null) =>
      toMoneyString(r.items.reduce((s, i) => s + (pick(i) ? cents(pick(i)!) : 0), 0));
    return {
      id: r.id,
      name: r.name,
      notes: r.notes,
      itemCount: r.items.length,
      purchasedCount: r.items.filter((i) => i.purchased).length,
      estimatedTotal: sum((i) => i.estimatedPrice),
      actualTotal: sum((i) => (i.purchased ? i.actualPrice : null)),
      completedAt: r.completedAt?.toISOString() ?? null,
      transactionId: r.transactionId,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async lists(userId: string): Promise<ShoppingListDTO[]> {
    const rows = await this.ctx.prisma.shoppingList.findMany({
      where: { userId },
      include: { items: true },
      orderBy: [{ completedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }],
    });
    return rows.map((r) => this.listDTO(r));
  }

  private async listRow(userId: string, id: string): Promise<ListRow> {
    const row = await this.ctx.prisma.shoppingList.findFirst({
      where: { id, userId },
      include: { items: { orderBy: { position: 'asc' } } },
    });
    if (!row) throw AppError.notFound('Shopping list not found');
    return row;
  }

  async detail(userId: string, id: string): Promise<ShoppingListDetailResponse> {
    const row = await this.listRow(userId, id);
    return { list: this.listDTO(row), items: row.items.map((i) => this.itemDTO(i)) };
  }

  private itemData(i: ShoppingItemInput, position: number) {
    return {
      position,
      name: i.name,
      quantity: i.quantity ?? null,
      unit: i.unit ?? null,
      estimatedPrice: i.estimatedPrice ?? null,
      location: i.location,
      note: i.note ?? null,
    };
  }

  async createList(userId: string, input: ShoppingListInput): Promise<ShoppingListDetailResponse> {
    const row = await this.ctx.prisma.shoppingList.create({
      data: {
        userId,
        name: input.name,
        notes: input.notes ?? null,
        items: { create: input.items.map((i, n) => this.itemData(i, n)) },
      },
    });
    return this.detail(userId, row.id);
  }

  /** A list from the meal plan's ingredients, less what's already in stock. */
  async listFromPlan(
    userId: string,
    input: ListFromPlanInput,
  ): Promise<ShoppingListDetailResponse> {
    const needed = await this.mealPlans.groceries(userId, { from: input.from, to: input.to });
    if (needed.items.length === 0) {
      throw AppError.invalidField('to', 'No planned recipe meals in these dates');
    }
    const aggregated = needed.items.map((i) => ({
      name: i.name,
      unit: i.unit,
      quantity: i.quantity === null ? null : parseQuantity(i.quantity),
      estimatedCost: i.estimatedCost === null ? null : parseMoney(i.estimatedCost),
      recipes: i.recipes,
    }));
    const stock = input.subtractStock
      ? (await this.ctx.prisma.inventoryItem.findMany({ where: { userId } })).map((s) => ({
          name: s.name,
          unit: s.unit,
          quantity: th(s.quantity),
        }))
      : [];
    const toBuy = subtractStock(aggregated, stock);
    if (toBuy.length === 0) {
      throw AppError.invalidField('to', 'Everything for these meals is already in stock');
    }
    return this.createList(userId, {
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

  private assertOpen(row: { completedAt: Date | null }) {
    if (row.completedAt) throw AppError.conflict('This list is done. Its purchase was confirmed.');
  }

  async updateList(userId: string, id: string, patch: ShoppingListPatchInput) {
    const row = await this.listRow(userId, id);
    await this.ctx.prisma.shoppingList.update({
      where: { id: row.id },
      data: {
        ...(patch.name !== undefined && { name: patch.name }),
        ...(patch.notes !== undefined && { notes: patch.notes ?? null }),
      },
    });
    return this.detail(userId, id);
  }

  /** The Finance expense it recorded stays; delete it in Finance if it was wrong. */
  async removeList(userId: string, id: string): Promise<void> {
    const row = await this.listRow(userId, id);
    await this.ctx.prisma.shoppingList.deleteMany({ where: { id: row.id, userId } });
  }

  async addItem(
    userId: string,
    listId: string,
    input: ShoppingItemInput,
  ): Promise<ShoppingItemDTO> {
    const list = await this.listRow(userId, listId);
    this.assertOpen(list);
    const position = list.items.reduce((m, i) => Math.max(m, i.position + 1), 0);
    const row = await this.ctx.prisma.shoppingItem.create({
      data: { listId: list.id, ...this.itemData(input, position) },
    });
    return this.itemDTO(row);
  }

  private async itemRow(userId: string, id: string) {
    const row = await this.ctx.prisma.shoppingItem.findFirst({
      where: { id, list: { userId } },
      include: { list: true },
    });
    if (!row) throw AppError.notFound('Item not found');
    return row;
  }

  async updateItem(
    userId: string,
    id: string,
    patch: ShoppingItemPatchInput,
  ): Promise<ShoppingItemDTO> {
    const row = await this.itemRow(userId, id);
    this.assertOpen(row.list);
    const data: Prisma.ShoppingItemUpdateInput = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.quantity !== undefined) data.quantity = patch.quantity ?? null;
    if (patch.unit !== undefined) data.unit = patch.unit ?? null;
    if (patch.estimatedPrice !== undefined) data.estimatedPrice = patch.estimatedPrice ?? null;
    if (patch.actualPrice !== undefined) data.actualPrice = patch.actualPrice ?? null;
    if (patch.purchased !== undefined) data.purchased = patch.purchased;
    if (patch.location !== undefined) data.location = patch.location;
    if (patch.note !== undefined) data.note = patch.note ?? null;
    return this.itemDTO(await this.ctx.prisma.shoppingItem.update({ where: { id: row.id }, data }));
  }

  async removeItem(userId: string, id: string): Promise<void> {
    const row = await this.itemRow(userId, id);
    this.assertOpen(row.list);
    await this.ctx.prisma.shoppingItem.delete({ where: { id: row.id } });
  }

  /**
   * The owner confirms the shopping trip. Only now can spending be recorded: one Finance expense
   * (groceries) for the amount they paid. Bought items can be added to inventory. Runs once.
   */
  async complete(
    userId: string,
    id: string,
    input: CompleteListInput,
  ): Promise<CompleteListResponse> {
    const list = await this.listRow(userId, id);
    this.assertOpen(list);
    const bought = list.items.filter((i) => i.purchased);
    if (bought.length === 0) {
      throw AppError.invalidField('items', 'Tick the items you bought first');
    }
    const paymentMethodId = input.recordExpense
      ? await this.paymentMethods.resolve(userId, input.paymentMethodId)
      : null;
    let transactionId: string | null = null;
    let inventoryUpdated = 0;
    await this.ctx.prisma.$transaction(async (tx) => {
      const claimed = await tx.shoppingList.updateMany({
        where: { id: list.id, userId, completedAt: null },
        data: { completedAt: new Date() },
      });
      if (claimed.count === 0)
        throw AppError.conflict('This list is done. Its purchase was confirmed.');
      if (input.recordExpense && input.amount) {
        const t = await tx.transaction.create({
          data: {
            userId,
            type: 'EXPENSE',
            visibility: moneyVisibility(),
            amount: input.amount,
            category: 'groceries',
            occurredOn: localDateToDb(input.date),
            description: list.name.slice(0, 120),
            notes: `${bought.length} ${bought.length === 1 ? 'item' : 'items'} from a shopping list`,
            paymentMethodId: paymentMethodId ?? null,
            source: 'MANUAL',
          },
        });
        transactionId = t.id;
        await tx.shoppingList.update({ where: { id: list.id }, data: { transactionId: t.id } });
      }
      if (input.addToInventory) {
        for (const item of bought) {
          if (item.quantity === null) continue;
          await this.addStock(tx, userId, {
            name: item.name,
            unit: item.unit,
            location: item.location,
            quantity: th(item.quantity),
            reason: 'PURCHASED',
            date: input.date,
            note: list.name,
          });
          inventoryUpdated++;
        }
      }
    });
    return {
      list: (await this.detail(userId, id)).list,
      transaction: transactionId ? await this.transactions.get(userId, transactionId) : null,
      inventoryUpdated,
    };
  }

  // ── Inventory ──────────────────────────────────────────────────────────────

  private stockDTO(r: StockRow, today: string): InventoryItemDTO {
    const quantity = th(r.quantity);
    const lowStockAt = r.lowStockAt === null ? null : th(r.lowStockAt);
    const expiresOn = r.expiresOn ? dbDateToLocal(r.expiresOn) : null;
    return {
      id: r.id,
      name: r.name,
      location: r.location,
      quantity: formatQuantity(quantity),
      unit: r.unit,
      lowStockAt: lowStockAt === null ? null : formatQuantity(lowStockAt),
      expiresOn,
      notes: r.notes,
      ...inventoryStatus({ quantity, lowStockAt, expiresOn }, today),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async inventory(
    userId: string,
    q: InventoryListQuery,
    now = new Date(),
  ): Promise<InventoryListResponse> {
    const today = todayLocal(now, this.tz);
    const rows = await this.ctx.prisma.inventoryItem.findMany({
      where: {
        userId,
        ...(q.location && { location: q.location }),
        ...(q.q && { name: { contains: q.q } }),
      },
      orderBy: [{ name: 'asc' }],
    });
    const items = rows.map((r) => this.stockDTO(r, today));
    return {
      items,
      counts: {
        lowStock: items.filter((i) => i.lowStock).length,
        expiringSoon: items.filter((i) => i.expiry === 'SOON').length,
        expired: items.filter((i) => i.expiry === 'EXPIRED').length,
      },
    };
  }

  private async stockRow(userId: string, id: string): Promise<StockRow> {
    const row = await this.ctx.prisma.inventoryItem.findFirst({ where: { id, userId } });
    if (!row) throw AppError.notFound('Item not found');
    return row;
  }

  private async log(
    tx: Tx,
    userId: string,
    itemId: string,
    change: number,
    reason: StockReason,
    date: string,
    note: string | null,
  ) {
    if (change === 0) return;
    await tx.inventoryUsage.create({
      data: {
        userId,
        itemId,
        change: (change < 0 ? '-' : '') + formatQuantity(Math.abs(change)),
        reason,
        date: localDateToDb(date),
        note,
      },
    });
  }

  /** Tops up the item with the same name and unit, or creates it. */
  private async addStock(
    tx: Tx,
    userId: string,
    s: {
      name: string;
      unit: string | null;
      location: StockRow['location'];
      quantity: number;
      reason: StockReason;
      date: string;
      note: string | null;
    },
  ) {
    const all = await tx.inventoryItem.findMany({ where: { userId, name: s.name } });
    const match = all.find((r) => stockKey(r.name, r.unit) === stockKey(s.name, s.unit));
    let itemId: string;
    if (match) {
      itemId = match.id;
      await tx.inventoryItem.update({
        where: { id: match.id },
        data: { quantity: formatQuantity(th(match.quantity) + s.quantity) },
      });
    } else {
      const created = await tx.inventoryItem.create({
        data: {
          userId,
          name: s.name,
          unit: s.unit,
          location: s.location,
          quantity: formatQuantity(s.quantity),
        },
      });
      itemId = created.id;
    }
    await this.log(tx, userId, itemId, s.quantity, s.reason, s.date, s.note);
  }

  async createStock(
    userId: string,
    input: InventoryItemInput,
    now = new Date(),
  ): Promise<InventoryItemDTO> {
    const today = todayLocal(now, this.tz);
    const row = await this.ctx.prisma.$transaction(async (tx) => {
      const r = await tx.inventoryItem.create({
        data: {
          userId,
          name: input.name,
          location: input.location,
          quantity: input.quantity,
          unit: input.unit ?? null,
          lowStockAt: input.lowStockAt ?? null,
          expiresOn: input.expiresOn ? localDateToDb(input.expiresOn) : null,
          notes: input.notes ?? null,
        },
      });
      await this.log(tx, userId, r.id, parseQuantity(input.quantity), 'ADDED', today, null);
      return r;
    });
    return this.stockDTO(row, today);
  }

  /** A changed quantity is recorded as a correction, so the usage history adds up. */
  async updateStock(userId: string, id: string, patch: InventoryItemPatchInput, now = new Date()) {
    const today = todayLocal(now, this.tz);
    const row = await this.stockRow(userId, id);
    const data: Prisma.InventoryItemUpdateInput = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.location !== undefined) data.location = patch.location;
    if (patch.quantity !== undefined) data.quantity = patch.quantity;
    if (patch.unit !== undefined) data.unit = patch.unit ?? null;
    if (patch.lowStockAt !== undefined) data.lowStockAt = patch.lowStockAt ?? null;
    if (patch.expiresOn !== undefined)
      data.expiresOn = patch.expiresOn ? localDateToDb(patch.expiresOn) : null;
    if (patch.notes !== undefined) data.notes = patch.notes ?? null;
    const updated = await this.ctx.prisma.$transaction(async (tx) => {
      const u = await tx.inventoryItem.update({ where: { id: row.id }, data });
      if (patch.quantity !== undefined) {
        await this.log(
          tx,
          userId,
          row.id,
          parseQuantity(patch.quantity) - th(row.quantity),
          'ADJUSTED',
          today,
          null,
        );
      }
      return u;
    });
    await this.lowStockNotice(userId, row, updated, today);
    return this.stockDTO(updated, today);
  }

  async removeStock(userId: string, id: string): Promise<void> {
    const row = await this.stockRow(userId, id);
    await this.ctx.prisma.inventoryItem.deleteMany({ where: { id: row.id, userId } });
  }

  /** Use, throw away or add some. Stock never goes below zero; the change recorded is the real one. */
  async adjust(userId: string, id: string, input: InventoryAdjustInput, now = new Date()) {
    const today = todayLocal(now, this.tz);
    const row = await this.stockRow(userId, id);
    const updated = await this.ctx.prisma.$transaction(async (tx) => {
      const fresh = await tx.inventoryItem.findFirstOrThrow({ where: { id: row.id } });
      const have = th(fresh.quantity);
      const amount = parseQuantity(input.quantity);
      const change = input.reason === 'ADDED' ? amount : -Math.min(have, amount);
      const u = await tx.inventoryItem.update({
        where: { id: row.id },
        data: { quantity: formatQuantity(have + change) },
      });
      await this.log(tx, userId, row.id, change, input.reason, input.date, input.note ?? null);
      return u;
    });
    await this.lowStockNotice(userId, row, updated, today);
    return this.stockDTO(updated, today);
  }

  async usage(userId: string, id: string): Promise<InventoryUsageDTO[]> {
    const row = await this.stockRow(userId, id);
    const rows = await this.ctx.prisma.inventoryUsage.findMany({
      where: { itemId: row.id, userId },
      orderBy: [{ createdAt: 'desc' }],
      take: 50,
    });
    return rows.map((u) => ({
      id: u.id,
      itemId: u.itemId,
      change: (u.change.isNegative() ? '-' : '') + formatQuantity(th(u.change.abs())),
      reason: u.reason,
      note: u.note,
      date: dbDateToLocal(u.date),
      createdAt: u.createdAt.toISOString(),
    }));
  }

  /**
   * Takes a recipe's ingredients, scaled to the servings cooked, out of stock with the same
   * name and unit. Ingredients with no match, or not enough, are reported, never invented.
   */
  async useRecipe(
    userId: string,
    input: UseRecipeInput,
    now = new Date(),
  ): Promise<UseRecipeResponse> {
    const today = todayLocal(now, this.tz);
    const recipe = await this.ctx.prisma.recipe.findFirst({
      where: { id: input.recipeId, userId },
      include: { ingredients: { orderBy: { position: 'asc' } } },
    });
    if (!recipe) throw AppError.notFound('Recipe not found');
    const needed = aggregateIngredients([
      { recipe: plannedRecipe(recipe), servings: parseQuantity(input.servings) },
    ]).filter((i) => i.quantity !== null);
    const result: UseRecipeResponse = { used: [], missing: [] };
    const touched: Array<{ before: StockRow; after: StockRow }> = [];
    await this.ctx.prisma.$transaction(async (tx) => {
      const stock = await tx.inventoryItem.findMany({ where: { userId } });
      for (const need of needed) {
        const match = stock.find(
          (s) => stockKey(s.name, s.unit) === stockKey(need.name, need.unit),
        );
        const have = match ? th(match.quantity) : 0;
        const take = Math.min(have, need.quantity!);
        if (match && take > 0) {
          const after = await tx.inventoryItem.update({
            where: { id: match.id },
            data: { quantity: formatQuantity(have - take) },
          });
          await this.log(tx, userId, match.id, -take, 'COOKED', input.date, recipe.name);
          result.used.push({
            itemId: match.id,
            name: match.name,
            unit: match.unit,
            quantity: formatQuantity(take),
          });
          touched.push({ before: match, after });
        }
        if (take < need.quantity!) {
          result.missing.push({
            name: need.name,
            unit: need.unit,
            short: formatQuantity(need.quantity! - take),
          });
        }
      }
    });
    for (const t of touched) await this.lowStockNotice(userId, t.before, t.after, today);
    return result;
  }

  // ── Notices ────────────────────────────────────────────────────────────────

  /** When stock first drops to its low-stock level, one notification for that day. */
  private async lowStockNotice(userId: string, before: StockRow, after: StockRow, today: string) {
    if (after.lowStockAt === null) return;
    const level = th(after.lowStockAt);
    if (th(before.quantity) <= level || th(after.quantity) > level) return;
    await this.ctx.prisma.notification.createMany({
      data: [
        {
          userId,
          type: 'INVENTORY_ALERT',
          title: `Running low: ${after.name}`,
          body: `${formatQuantity(th(after.quantity))}${after.unit ? ` ${after.unit}` : ''} left`,
          link: '/groceries',
          sourceType: 'inventory',
          sourceId: after.id,
          dedupeKey: `low-stock:${after.id}:${today}`,
          scheduledFor: new Date(),
        },
      ],
      skipDuplicates: true,
    });
  }

  /** Expiry reminders at 8:00 Manila time, the day before an item expires. */
  async notices(userId: string, from: Date, to: Date): Promise<NewNotification[]> {
    const first = addDays(todayLocal(from, this.tz), 1);
    const last = addDays(todayLocal(to, this.tz), 1);
    const rows = await this.ctx.prisma.inventoryItem.findMany({
      where: {
        userId,
        expiresOn: { gte: localDateToDb(first), lte: localDateToDb(last) },
        quantity: { gt: 0 },
      },
    });
    const result: NewNotification[] = [];
    for (const r of rows) {
      const expiresOn = dbDateToLocal(r.expiresOn!);
      const at = startOfLocalDay(addDays(expiresOn, -1), this.tz).getTime() + NOTICE_HOUR_MS;
      if (at <= from.getTime() || at > to.getTime()) continue;
      result.push({
        userId,
        type: 'INVENTORY_ALERT',
        title: `${r.name} expires tomorrow`,
        body: `${formatQuantity(th(r.quantity))}${r.unit ? ` ${r.unit}` : ''} in the ${r.location.toLowerCase()}`,
        link: '/groceries',
        sourceType: 'inventory',
        sourceId: r.id,
        dedupeKey: `expiry:${r.id}:${expiresOn}`,
        scheduledFor: new Date(at),
      });
    }
    return result;
  }
}
