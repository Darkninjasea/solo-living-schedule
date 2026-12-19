import {
  ZERO_NUTRITION,
  addDays,
  addNutrition,
  aggregateIngredients,
  diffDays,
  formatQuantity,
  nutritionToDTO,
  parseMoney,
  parseQuantity,
  scaleInt,
  scaleNutrition,
  toMoneyString,
  todayLocal,
  zonedTimeToUtc,
  MEAL_REMINDER_MINUTES,
  MEAL_SLOT_LABELS,
  MEAL_TIMES,
  type MealEaterDTO,
  type MealEatenResponse,
  type MealFor,
  type MyPlannedNutrition,
  type MealPlanDTO,
  type MealPlanDaySummary,
  type MealPlanRangeResponse,
  type Nutrition,
  type PlannedGroceriesResponse,
  type PlannedMealsWidgetData,
  type PlannedRecipe,
} from '@sls/shared';
import type {
  MealEatenInput,
  MealPlanInput,
  MealPlanPatchInput,
  MealPlanRangeQuery,
} from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { currentScope } from '../../lib/request-scope.ts';
import { AppError } from '../../utils/errors.ts';
import { dbDateToLocal, localDateToDb } from '../finance/finance-common.ts';
import type { NutritionService } from './nutrition.service.ts';
import type { NewNotification } from '../notifications/notifications.service.ts';

const planInclude = {
  recipe: { include: { ingredients: { orderBy: { position: 'asc' } } } },
  portions: true,
} satisfies Prisma.MealPlanInclude;
type PlanRow = Prisma.MealPlanGetPayload<{ include: typeof planInclude }>;
type RecipeWithIngredients = NonNullable<PlanRow['recipe']>;

const thousandths = (d: Prisma.Decimal) => parseQuantity(d.toFixed(3));

/** Per-serving nutrition of a recipe, or null when it has none. */
function recipeNutrition(r: RecipeWithIngredients): Nutrition | null {
  if (r.kcal === null) return null;
  return {
    kcal: r.kcal,
    protein: r.proteinTenths ?? 0,
    carbs: r.carbsTenths ?? 0,
    fat: r.fatTenths ?? 0,
    fiber: r.fiberTenths ?? 0,
  };
}

/** Whole-recipe ingredient cost in centavos, or null when no ingredient has a cost. */
function recipeCost(r: RecipeWithIngredients): number | null {
  const costs = r.ingredients.filter((i) => i.estimatedCost !== null);
  if (costs.length === 0) return null;
  return costs.reduce((s, i) => s + parseMoney(i.estimatedCost!.toFixed(2)), 0);
}

export function plannedRecipe(r: RecipeWithIngredients): PlannedRecipe {
  return {
    name: r.name,
    servings: r.servings,
    ingredients: r.ingredients.map((i) => ({
      name: i.name,
      quantity: i.quantity === null ? null : thousandths(i.quantity),
      unit: i.unit,
      estimatedCost: i.estimatedCost === null ? null : parseMoney(i.estimatedCost.toFixed(2)),
    })),
  };
}

interface Person {
  id: string;
  displayName: string;
}
/** The two people a workspace's meals can be for (the partner only while there is one). */
interface People {
  owner: Person;
  partner: Person | null;
  viewerId: string;
}

export class MealPlanService {
  constructor(
    private readonly ctx: AppContext,
    private readonly nutrition: NutritionService,
  ) {}

  /** Who is looking (the partner, in the owner's workspace) and who the meals can be for. */
  private async people(ownerId: string): Promise<People> {
    const ws = await this.ctx.prisma.sharedWorkspace.findUnique({
      where: { ownerId },
      select: {
        owner: { select: { id: true, displayName: true } },
        members: {
          where: { status: 'ACTIVE' },
          select: { user: { select: { id: true, displayName: true } } },
          take: 1,
        },
      },
    });
    const owner =
      ws?.owner ??
      (await this.ctx.prisma.user.findUniqueOrThrow({
        where: { id: ownerId },
        select: { id: true, displayName: true },
      }));
    return {
      owner,
      partner: ws?.members[0]?.user ?? null,
      viewerId: currentScope()?.actorId ?? ownerId,
    };
  }

  /** Without a partner every meal is the owner's, whatever it was planned as. */
  private eatersOf(row: { forWhom: MealFor }, people: People): Person[] {
    if (!people.partner) return [people.owner];
    if (row.forWhom === 'OWNER') return [people.owner];
    if (row.forWhom === 'PARTNER') return [people.partner];
    return [people.owner, people.partner];
  }

  private eaterDTOs(row: PlanRow, people: People): MealEaterDTO[] {
    const eaters = this.eatersOf(row, people);
    const each = Math.round(thousandths(row.servings) / eaters.length);
    return eaters.map((p) => {
      const portion = row.portions.find((x) => x.userId === p.id);
      return {
        id: p.id,
        displayName: p.displayName,
        isMe: p.id === people.viewerId,
        plannedServings: formatQuantity(Math.max(1, each)),
        eaten: Boolean(portion),
        logged: Boolean(portion?.foodLogId),
      };
    });
  }

  /** Nutrition and cost for the planned servings, from the recipe as it is now. */
  private figures(row: PlanRow): { nutrition: Nutrition | null; cost: number | null } {
    if (!row.recipe) return { nutrition: null, cost: null };
    const servings = thousandths(row.servings);
    const per = recipeNutrition(row.recipe);
    const cost = recipeCost(row.recipe);
    return {
      nutrition: per ? scaleNutrition(per, servings, 1000) : null,
      cost: cost === null ? null : scaleInt(cost, servings, row.recipe.servings * 1000),
    };
  }

  toDTO(row: PlanRow, people?: People): MealPlanDTO {
    const { nutrition, cost } = this.figures(row);
    const who: People = people ?? {
      owner: { id: row.userId, displayName: '' },
      partner: null,
      viewerId: row.userId,
    };
    const eaters = this.eaterDTOs(row, who);
    const mine = row.portions.find((p) => p.userId === who.viewerId);
    return {
      id: row.id,
      date: dbDateToLocal(row.date),
      meal: row.meal,
      recipeId: row.recipeId,
      title: row.title,
      servings: formatQuantity(thousandths(row.servings)),
      notes: row.notes,
      status: row.status,
      // Only the viewer's own entry: the other person's nutrition record is theirs.
      foodLogId: mine?.foodLogId ?? null,
      nutrition: nutrition ? nutritionToDTO(nutrition) : null,
      nutritionSource: nutrition ? (row.recipe?.nutritionSource ?? 'ESTIMATE') : null,
      estimatedCost: cost === null ? null : toMoneyString(cost),
      forWhom: who.partner ? row.forWhom : 'OWNER',
      eaters,
      mayMarkEaten: row.status !== 'SKIPPED' && eaters.some((e) => e.isMe) && !mine,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** The viewer's own planned intake: their share of each meal they eat, or what they ate. */
  private async mine(
    rows: PlanRow[],
    people: People,
    from: string,
    to: string,
  ): Promise<MyPlannedNutrition> {
    const targets = await this.nutrition.getTargets(people.viewerId);
    const days: MyPlannedNutrition['days'] = [];
    for (let i = 0; i <= diffDays(from, to); i++) {
      const date = addDays(from, i);
      let total = ZERO_NUTRITION;
      let unknownMeals = 0;
      for (const r of rows) {
        if (dbDateToLocal(r.date) !== date || r.status === 'SKIPPED') continue;
        const eaters = this.eatersOf(r, people);
        if (!eaters.some((e) => e.id === people.viewerId)) continue;
        const per = r.recipe ? recipeNutrition(r.recipe) : null;
        if (!per) {
          unknownMeals++;
          continue;
        }
        const portion = r.portions.find((p) => p.userId === people.viewerId);
        const servings = portion
          ? thousandths(portion.servings)
          : Math.round(thousandths(r.servings) / eaters.length);
        total = addNutrition(total, scaleNutrition(per, servings, 1000));
      }
      days.push({ date, nutrition: nutritionToDTO(total), unknownMeals });
    }
    return { targets, days };
  }

  private async rows(userId: string, from: string, to: string): Promise<PlanRow[]> {
    const order = { BREAKFAST: 0, LUNCH: 1, DINNER: 2, SNACK: 3 } as const;
    const rows = await this.ctx.prisma.mealPlan.findMany({
      where: { userId, date: { gte: localDateToDb(from), lte: localDateToDb(to) } },
      include: planInclude,
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.sort(
      (a, b) =>
        a.date.getTime() - b.date.getTime() ||
        order[a.meal] - order[b.meal] ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    );
  }

  async range(userId: string, q: MealPlanRangeQuery): Promise<MealPlanRangeResponse> {
    const rows = await this.rows(userId, q.from, q.to);
    const summarise = (list: PlanRow[]) => {
      let nutrition = ZERO_NUTRITION;
      let cost = 0;
      let incomplete = false;
      const counted = list.filter((r) => r.status !== 'SKIPPED');
      for (const r of counted) {
        const f = this.figures(r);
        if (f.nutrition) nutrition = addNutrition(nutrition, f.nutrition);
        if (f.cost !== null) cost += f.cost;
        if (!f.nutrition || f.cost === null) incomplete = true;
      }
      return {
        meals: counted.length,
        nutrition: nutritionToDTO(nutrition),
        estimatedCost: toMoneyString(cost),
        incomplete,
      };
    };
    const days: MealPlanDaySummary[] = [];
    for (let i = 0; i <= diffDays(q.from, q.to); i++) {
      const date = addDays(q.from, i);
      days.push({ date, ...summarise(rows.filter((r) => dbDateToLocal(r.date) === date)) });
    }
    const people = await this.people(userId);
    return {
      from: q.from,
      to: q.to,
      items: rows.map((r) => this.toDTO(r, people)),
      days,
      totals: summarise(rows),
      mine: await this.mine(rows, people, q.from, q.to),
    };
  }

  private async forWhom(ownerId: string, requested: MealFor | undefined, people?: People) {
    const who = people ?? (await this.people(ownerId));
    if (!who.partner) {
      if (requested && requested !== 'OWNER') {
        throw AppError.invalidField('forWhom', 'Meals are only for you until a partner joins');
      }
      return 'OWNER' as const;
    }
    return requested ?? 'BOTH';
  }

  private async get(userId: string, id: string): Promise<PlanRow> {
    const row = await this.ctx.prisma.mealPlan.findFirst({
      where: { id, userId },
      include: planInclude,
    });
    if (!row) throw AppError.notFound('Planned meal not found');
    return row;
  }

  async create(userId: string, input: MealPlanInput): Promise<MealPlanDTO> {
    let title = input.title ?? null;
    if (input.recipeId) {
      const recipe = await this.ctx.prisma.recipe.findFirst({
        where: { id: input.recipeId, userId },
      });
      if (!recipe) throw AppError.invalidField('recipeId', 'Choose one of your recipes');
      title = recipe.name;
    }
    const row = await this.ctx.prisma.mealPlan.create({
      data: {
        userId,
        date: localDateToDb(input.date),
        meal: input.meal,
        recipeId: input.recipeId ?? null,
        title: title!,
        servings: input.servings,
        notes: input.notes ?? null,
        forWhom: await this.forWhom(userId, input.forWhom),
      },
      include: planInclude,
    });
    return this.toDTO(row, await this.people(userId));
  }

  async update(userId: string, id: string, patch: MealPlanPatchInput): Promise<MealPlanDTO> {
    const row = await this.get(userId, id);
    if (row.status !== 'PLANNED') {
      throw AppError.conflict('Undo "eaten" or "skipped" before changing this meal');
    }
    const data: Prisma.MealPlanUpdateInput = {};
    if (patch.date !== undefined) data.date = localDateToDb(patch.date);
    if (patch.meal !== undefined) data.meal = patch.meal;
    if (patch.servings !== undefined) data.servings = patch.servings;
    if (patch.notes !== undefined) data.notes = patch.notes ?? null;
    if (patch.forWhom !== undefined) data.forWhom = await this.forWhom(userId, patch.forWhom);
    if (patch.title !== undefined) {
      if (row.recipeId) throw AppError.invalidField('title', "A recipe's meal takes its name");
      data.title = patch.title;
    }
    const updated = await this.ctx.prisma.mealPlan.update({
      where: { id: row.id },
      data,
      include: planInclude,
    });
    return this.toDTO(updated, await this.people(userId));
  }

  /** Deleting a plan keeps any nutrition entry it made: that meal was still eaten. */
  async remove(userId: string, id: string): Promise<void> {
    const row = await this.get(userId, id);
    await this.ctx.prisma.mealPlan.deleteMany({ where: { id: row.id, userId } });
  }

  /**
   * One eater confirms the meal was eaten, for themselves. Only then can a nutrition entry be
   * made, in that person's own record, as a snapshot of the recipe's numbers for the servings
   * they actually ate. Runs once per person: a second confirmation is refused.
   */
  async markEaten(userId: string, id: string, input: MealEatenInput): Promise<MealEatenResponse> {
    const row = await this.get(userId, id);
    const people = await this.people(userId);
    const actorId = people.viewerId;
    if (row.status === 'SKIPPED') throw AppError.conflict('This meal is already marked');
    const eaters = this.eatersOf(row, people);
    if (!eaters.some((e) => e.id === actorId)) {
      throw AppError.conflict(
        `This meal is planned for ${eaters.map((e) => e.displayName).join(' and ')}. Change who it’s for first.`,
      );
    }
    if (row.portions.some((p) => p.userId === actorId)) {
      throw AppError.conflict('This meal is already marked');
    }
    const per = row.recipe ? recipeNutrition(row.recipe) : null;
    if (input.logNutrition && !per) {
      throw AppError.invalidField(
        'logNutrition',
        "This meal has no nutrition per serving, so there's nothing to log",
      );
    }
    try {
      await this.ctx.prisma.$transaction([
        this.ctx.prisma.mealPortion.create({
          data: { mealPlanId: row.id, userId: actorId, servings: input.servings },
        }),
        this.ctx.prisma.mealPlan.update({
          where: { id: row.id },
          // A meal for one person keeps the servings they ate, as before.
          data: { status: 'EATEN', ...(eaters.length === 1 ? { servings: input.servings } : {}) },
        }),
      ]);
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        throw AppError.conflict('This meal is already marked');
      }
      throw error;
    }
    let entry = null;
    if (input.logNutrition && per && row.recipe) {
      try {
        entry = await this.nutrition.addSnapshot(actorId, {
          date: dbDateToLocal(row.date),
          meal: row.meal,
          sourceId: row.id,
          name: row.title,
          servings: input.servings,
          perServing: per,
          source: row.recipe.nutritionSource ?? 'ESTIMATE',
        });
        await this.ctx.prisma.mealPortion.update({
          where: { mealPlanId_userId: { mealPlanId: row.id, userId: actorId } },
          data: { foodLogId: entry.id },
        });
        if (actorId === row.userId) {
          await this.ctx.prisma.mealPlan.update({
            where: { id: row.id },
            data: { foodLogId: entry.id },
          });
        }
      } catch (error) {
        // Put the plan back so they can try again.
        await this.dropPortion(row, actorId);
        throw error;
      }
    }
    return { plan: this.toDTO(await this.get(userId, id), people), entry };
  }

  /** Removes one eater's confirmation; the meal is planned again once nobody has eaten it. */
  private async dropPortion(row: PlanRow, actorId: string) {
    await this.ctx.prisma.$transaction(async (tx) => {
      await tx.mealPortion.deleteMany({ where: { mealPlanId: row.id, userId: actorId } });
      const left = await tx.mealPortion.count({ where: { mealPlanId: row.id } });
      await tx.mealPlan.update({
        where: { id: row.id },
        data: {
          ...(left === 0 ? { status: 'PLANNED' as const, servings: row.servings } : {}),
          ...(actorId === row.userId ? { foodLogId: null } : {}),
        },
      });
    });
  }

  async markSkipped(userId: string, id: string): Promise<MealPlanDTO> {
    const row = await this.get(userId, id);
    const claimed = await this.ctx.prisma.mealPlan.updateMany({
      where: { id: row.id, userId, status: 'PLANNED' },
      data: { status: 'SKIPPED' },
    });
    if (claimed.count === 0) throw AppError.conflict('This meal is already marked');
    return this.toDTO(await this.get(userId, id), await this.people(userId));
  }

  /**
   * Back to planned for the person undoing it: their own nutrition entry from "eaten" goes with
   * it. A skipped meal is planned again for everyone.
   */
  async undo(userId: string, id: string): Promise<MealPlanDTO> {
    const row = await this.get(userId, id);
    const people = await this.people(userId);
    const actorId = people.viewerId;
    if (row.status === 'SKIPPED') {
      await this.ctx.prisma.mealPlan.update({ where: { id: row.id }, data: { status: 'PLANNED' } });
    } else {
      const portion = row.portions.find((p) => p.userId === actorId);
      if (!portion) {
        if (row.status === 'PLANNED') return this.toDTO(row, people);
        throw AppError.conflict('Only the person who marked it can undo their part');
      }
      if (portion.foodLogId) {
        await this.ctx.prisma.foodLog.deleteMany({
          where: { id: portion.foodLogId, userId: actorId },
        });
      }
      await this.dropPortion(row, actorId);
    }
    return this.toDTO(await this.get(userId, id), people);
  }

  /** Ingredients for the still-planned recipe meals in a range, scaled and merged. */
  async groceries(userId: string, q: MealPlanRangeQuery): Promise<PlannedGroceriesResponse> {
    const rows = (await this.rows(userId, q.from, q.to)).filter((r) => r.status === 'PLANNED');
    const withRecipe = rows.filter((r) => r.recipe);
    const items = aggregateIngredients(
      withRecipe.map((r) => ({
        recipe: plannedRecipe(r.recipe!),
        servings: thousandths(r.servings),
      })),
    );
    const costs = items.filter((i) => i.estimatedCost !== null);
    return {
      from: q.from,
      to: q.to,
      items: items.map((i) => ({
        name: i.name,
        unit: i.unit,
        quantity: i.quantity === null ? null : formatQuantity(i.quantity),
        estimatedCost: i.estimatedCost === null ? null : toMoneyString(i.estimatedCost),
        recipes: i.recipes,
      })),
      recipeMeals: withRecipe.length,
      otherMeals: rows.length - withRecipe.length,
      estimatedCost: costs.length
        ? toMoneyString(costs.reduce((s, i) => s + i.estimatedCost!, 0))
        : null,
    };
  }

  async todayWidget(userId: string, now: Date): Promise<PlannedMealsWidgetData> {
    const date = todayLocal(now, this.ctx.config.timezone);
    const rows = await this.rows(userId, date, date);
    return {
      date,
      meals: rows.map((r) => ({
        id: r.id,
        meal: r.meal,
        title: r.title,
        status: r.status,
        kcal: this.figures(r).nutrition?.kcal ?? null,
      })),
    };
  }

  /**
   * V2: half an hour before each usual meal time, a reminder of the meal planned for it (while
   * it's still planned: not eaten, not skipped).
   */
  async notices(userId: string, from: Date, to: Date): Promise<NewNotification[]> {
    const tz = this.ctx.config.timezone;
    const first = todayLocal(from, tz);
    const last = todayLocal(to, tz);
    // Their own meals, and in a workspace where they're the partner, the meals planned for them.
    const membership = await this.ctx.prisma.workspaceMember.findFirst({
      where: { userId, status: 'ACTIVE' },
      select: { workspace: { select: { ownerId: true } } },
    });
    const range = { gte: localDateToDb(first), lte: localDateToDb(last) };
    const rows = await this.ctx.prisma.mealPlan.findMany({
      where: {
        OR: [
          { userId, forWhom: { in: ['OWNER', 'BOTH'] } },
          ...(membership
            ? [
                {
                  userId: membership.workspace.ownerId,
                  forWhom: { in: ['PARTNER', 'BOTH'] as MealFor[] },
                },
              ]
            : []),
        ],
        status: { not: 'SKIPPED' },
        date: range,
        portions: { none: { userId } },
      },
      orderBy: [{ date: 'asc' }, { meal: 'asc' }],
    });
    const result: NewNotification[] = [];
    for (const r of rows) {
      const date = dbDateToLocal(r.date);
      const mealAt = zonedTimeToUtc(date, MEAL_TIMES[r.meal], tz);
      const at = new Date(mealAt.getTime() - MEAL_REMINDER_MINUTES * 60_000);
      if (at <= from || at > to) continue;
      result.push({
        userId,
        type: 'MEAL_REMINDER',
        title: `${MEAL_SLOT_LABELS[r.meal]} in ${MEAL_REMINDER_MINUTES} minutes: ${r.title}`,
        body: `${formatQuantity(parseQuantity(r.servings.toString()))} serving${
          parseQuantity(r.servings.toString()) === 1000 ? '' : 's'
        } planned`,
        link: `/meals?date=${date}${r.userId === userId ? '' : '&space=workspace'}`,
        sourceType: 'meal_plan',
        sourceId: r.id,
        dedupeKey: `meal:${r.id}:${date}:${r.meal}`,
        scheduledFor: at,
      });
    }
    return result;
  }
}
