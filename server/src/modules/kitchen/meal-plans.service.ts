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
  type MealEatenResponse,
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
import { AppError } from '../../utils/errors.ts';
import { dbDateToLocal, localDateToDb } from '../finance/finance-common.ts';
import type { NutritionService } from './nutrition.service.ts';
import type { NewNotification } from '../notifications/notifications.service.ts';

const planInclude = {
  recipe: { include: { ingredients: { orderBy: { position: 'asc' } } } },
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

export class MealPlanService {
  constructor(
    private readonly ctx: AppContext,
    private readonly nutrition: NutritionService,
  ) {}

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

  toDTO(row: PlanRow): MealPlanDTO {
    const { nutrition, cost } = this.figures(row);
    return {
      id: row.id,
      date: dbDateToLocal(row.date),
      meal: row.meal,
      recipeId: row.recipeId,
      title: row.title,
      servings: formatQuantity(thousandths(row.servings)),
      notes: row.notes,
      status: row.status,
      foodLogId: row.foodLogId,
      nutrition: nutrition ? nutritionToDTO(nutrition) : null,
      nutritionSource: nutrition ? (row.recipe?.nutritionSource ?? 'ESTIMATE') : null,
      estimatedCost: cost === null ? null : toMoneyString(cost),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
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
    return {
      from: q.from,
      to: q.to,
      items: rows.map((r) => this.toDTO(r)),
      days,
      totals: summarise(rows),
    };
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
      },
      include: planInclude,
    });
    return this.toDTO(row);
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
    if (patch.title !== undefined) {
      if (row.recipeId) throw AppError.invalidField('title', "A recipe's meal takes its name");
      data.title = patch.title;
    }
    const updated = await this.ctx.prisma.mealPlan.update({
      where: { id: row.id },
      data,
      include: planInclude,
    });
    return this.toDTO(updated);
  }

  /** Deleting a plan keeps any nutrition entry it made: that meal was still eaten. */
  async remove(userId: string, id: string): Promise<void> {
    const row = await this.get(userId, id);
    await this.ctx.prisma.mealPlan.deleteMany({ where: { id: row.id, userId } });
  }

  /**
   * The owner confirms the meal was eaten. Only then can a nutrition entry be made, as a
   * snapshot of the recipe's numbers for the servings actually eaten. Runs once: a second
   * confirmation (another tab, a double click) is refused.
   */
  async markEaten(userId: string, id: string, input: MealEatenInput): Promise<MealEatenResponse> {
    const row = await this.get(userId, id);
    if (row.status !== 'PLANNED') throw AppError.conflict('This meal is already marked');
    const per = row.recipe ? recipeNutrition(row.recipe) : null;
    if (input.logNutrition && !per) {
      throw AppError.invalidField(
        'logNutrition',
        "This meal has no nutrition per serving, so there's nothing to log",
      );
    }
    const claimed = await this.ctx.prisma.mealPlan.updateMany({
      where: { id: row.id, userId, status: 'PLANNED' },
      data: { status: 'EATEN', servings: input.servings },
    });
    if (claimed.count === 0) throw AppError.conflict('This meal is already marked');
    let entry = null;
    if (input.logNutrition && per && row.recipe) {
      try {
        entry = await this.nutrition.addSnapshot(userId, {
          date: dbDateToLocal(row.date),
          meal: row.meal,
          sourceId: row.id,
          name: row.title,
          servings: input.servings,
          perServing: per,
          source: row.recipe.nutritionSource ?? 'ESTIMATE',
        });
        await this.ctx.prisma.mealPlan.update({
          where: { id: row.id },
          data: { foodLogId: entry.id },
        });
      } catch (error) {
        // Put the plan back so the owner can try again.
        await this.ctx.prisma.mealPlan.update({
          where: { id: row.id },
          data: { status: 'PLANNED', servings: row.servings },
        });
        throw error;
      }
    }
    return { plan: this.toDTO(await this.get(userId, id)), entry };
  }

  async markSkipped(userId: string, id: string): Promise<MealPlanDTO> {
    const row = await this.get(userId, id);
    const claimed = await this.ctx.prisma.mealPlan.updateMany({
      where: { id: row.id, userId, status: 'PLANNED' },
      data: { status: 'SKIPPED' },
    });
    if (claimed.count === 0) throw AppError.conflict('This meal is already marked');
    return this.toDTO(await this.get(userId, id));
  }

  /** Back to planned. The nutrition entry made by "eaten" is removed with it. */
  async undo(userId: string, id: string): Promise<MealPlanDTO> {
    const row = await this.get(userId, id);
    await this.ctx.prisma.$transaction(async (tx) => {
      if (row.foodLogId) await tx.foodLog.deleteMany({ where: { id: row.foodLogId, userId } });
      await tx.mealPlan.update({
        where: { id: row.id },
        data: { status: 'PLANNED', foodLogId: null },
      });
    });
    return this.toDTO(await this.get(userId, id));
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
    const rows = await this.ctx.prisma.mealPlan.findMany({
      where: {
        userId,
        status: 'PLANNED',
        date: { gte: localDateToDb(first), lte: localDateToDb(last) },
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
        link: `/meals?date=${date}`,
        sourceType: 'meal_plan',
        sourceId: r.id,
        dedupeKey: `meal:${r.id}:${date}:${r.meal}`,
        scheduledFor: at,
      });
    }
    return result;
  }
}
