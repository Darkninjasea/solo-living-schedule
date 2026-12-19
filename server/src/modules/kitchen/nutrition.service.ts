import {
  ZERO_NUTRITION,
  addDays,
  addNutrition,
  nutritionFromDTO,
  nutritionToDTO,
  parseQuantity,
  remainingNutrition,
  scaleInt,
  scaleNutrition,
  startOfWeek,
  todayLocal,
  type FoodDTO,
  type FoodLogDTO,
  type Nutrition,
  type NutritionDayResponse,
  type NutritionTargets,
  type NutritionTargetsDTO,
  type NutritionTodayWidgetData,
  type NutritionWeekResponse,
} from '@sls/shared';
import type {
  FoodInput,
  FoodLogInput,
  FoodLogPatchInput,
  FoodPatchInput,
  NutritionTargetsInput,
  WaterLogInput,
} from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { AppError } from '../../utils/errors.ts';
import { dbDateToLocal, localDateToDb } from '../finance/finance-common.ts';

type FoodRow = Prisma.FoodGetPayload<object>;
type LogRow = Prisma.FoodLogGetPayload<object>;

const rowNutrition = (r: {
  kcal: number;
  proteinTenths: number;
  carbsTenths: number;
  fatTenths: number;
  fiberTenths: number;
}): Nutrition => ({
  kcal: r.kcal,
  protein: r.proteinTenths,
  carbs: r.carbsTenths,
  fat: r.fatTenths,
  fiber: r.fiberTenths,
});

const nutritionColumns = (n: Nutrition) => ({
  kcal: n.kcal,
  proteinTenths: n.protein,
  carbsTenths: n.carbs,
  fatTenths: n.fat,
  fiberTenths: n.fiber,
});

/** Targets: grams to and from tenths. */
const targetsToDTO = (t: NutritionTargets): NutritionTargetsDTO => ({
  kcal: t.kcal,
  protein: t.protein === null ? null : t.protein / 10,
  carbs: t.carbs === null ? null : t.carbs / 10,
  fat: t.fat === null ? null : t.fat / 10,
  fiber: t.fiber === null ? null : t.fiber / 10,
  waterMl: t.waterMl,
});
const tenths = (g: number | null) => (g === null ? null : Math.round(g * 10));

/** Servings × per-serving values, computed in thousandths of a serving. */
export const servingsTimes = (perServing: Nutrition, servings: string): Nutrition =>
  scaleNutrition(perServing, parseQuantity(servings), 1000);

export class NutritionService {
  constructor(private readonly ctx: AppContext) {}

  private today(now: Date) {
    return todayLocal(now, this.ctx.config.timezone);
  }

  foodDTO(r: FoodRow): FoodDTO {
    return {
      id: r.id,
      name: r.name,
      brand: r.brand,
      state: r.state,
      servingLabel: r.servingLabel,
      nutrition: nutritionToDTO(rowNutrition(r)),
      source: r.source,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  logDTO(r: LogRow): FoodLogDTO {
    return {
      id: r.id,
      date: dbDateToLocal(r.date),
      meal: r.meal,
      kind: r.kind,
      sourceId: r.sourceId,
      name: r.name,
      state: r.state,
      servings: r.servings.toFixed(3).replace(/\.?0+$/, ''),
      servingLabel: r.servingLabel,
      nutrition: nutritionToDTO(rowNutrition(r)),
      nutritionSource: r.nutritionSource,
      correctedAt: r.correctedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    };
  }

  // Foods

  async listFoods(userId: string, q?: string): Promise<FoodDTO[]> {
    const rows = await this.ctx.prisma.food.findMany({
      where: {
        userId,
        ...(q ? { OR: [{ name: { contains: q } }, { brand: { contains: q } }] } : {}),
      },
      orderBy: [{ name: 'asc' }],
    });
    return rows.map((r) => this.foodDTO(r));
  }

  private async getFood(userId: string, id: string): Promise<FoodRow> {
    const row = await this.ctx.prisma.food.findFirst({ where: { id, userId } });
    if (!row) throw AppError.notFound('Food not found');
    return row;
  }

  async createFood(userId: string, input: FoodInput): Promise<FoodDTO> {
    const row = await this.ctx.prisma.food.create({
      data: {
        userId,
        name: input.name,
        brand: input.brand ?? null,
        state: input.state,
        servingLabel: input.servingLabel,
        source: input.source,
        ...nutritionColumns(nutritionFromDTO(input.nutrition)),
      },
    });
    return this.foodDTO(row);
  }

  /** Changing a food affects future logs only: past entries keep their snapshot. */
  async updateFood(userId: string, id: string, patch: FoodPatchInput): Promise<FoodDTO> {
    const row = await this.getFood(userId, id);
    const data: Prisma.FoodUpdateInput = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.brand !== undefined) data.brand = patch.brand;
    if (patch.state !== undefined) data.state = patch.state;
    if (patch.servingLabel !== undefined) data.servingLabel = patch.servingLabel;
    if (patch.source !== undefined) data.source = patch.source;
    if (patch.nutrition !== undefined)
      Object.assign(data, nutritionColumns(nutritionFromDTO(patch.nutrition)));
    return this.foodDTO(await this.ctx.prisma.food.update({ where: { id: row.id }, data }));
  }

  async removeFood(userId: string, id: string): Promise<void> {
    const row = await this.getFood(userId, id);
    await this.ctx.prisma.food.deleteMany({ where: { id: row.id, userId } });
  }

  // Targets

  async targets(userId: string): Promise<NutritionTargets> {
    const t = await this.ctx.prisma.nutritionTarget.findUnique({ where: { userId } });
    return {
      kcal: t?.kcal ?? null,
      protein: t?.proteinTenths ?? null,
      carbs: t?.carbsTenths ?? null,
      fat: t?.fatTenths ?? null,
      fiber: t?.fiberTenths ?? null,
      waterMl: t?.waterMl ?? null,
    };
  }

  async getTargets(userId: string): Promise<NutritionTargetsDTO> {
    return targetsToDTO(await this.targets(userId));
  }

  async setTargets(userId: string, input: NutritionTargetsInput): Promise<NutritionTargetsDTO> {
    const data = {
      kcal: input.kcal,
      proteinTenths: tenths(input.protein),
      carbsTenths: tenths(input.carbs),
      fatTenths: tenths(input.fat),
      fiberTenths: tenths(input.fiber),
      waterMl: input.waterMl,
    };
    await this.ctx.prisma.nutritionTarget.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return this.getTargets(userId);
  }

  // Logging

  /** Copies the name and nutrition at this moment into the entry: a snapshot. */
  async addLog(userId: string, input: FoodLogInput): Promise<FoodLogDTO> {
    let snapshot: {
      sourceId: string | null;
      name: string;
      state: FoodLogDTO['state'];
      servingLabel: string | null;
      perServing: Nutrition;
      source: 'LABEL' | 'ESTIMATE';
    };
    if (input.kind === 'FOOD') {
      const food = await this.getFood(userId, input.foodId);
      snapshot = {
        sourceId: food.id,
        name: food.name,
        state: food.state,
        servingLabel: food.servingLabel,
        perServing: rowNutrition(food),
        source: food.source,
      };
    } else if (input.kind === 'RECIPE') {
      const recipe = await this.ctx.prisma.recipe.findFirst({
        where: { id: input.recipeId, userId },
      });
      if (!recipe) throw AppError.notFound('Recipe not found');
      if (recipe.kcal === null) {
        throw AppError.invalidField(
          'recipeId',
          'Add nutrition per serving to this recipe before logging it',
        );
      }
      snapshot = {
        sourceId: recipe.id,
        name: recipe.name,
        state: 'COOKED',
        servingLabel: '1 serving',
        perServing: {
          kcal: recipe.kcal,
          protein: recipe.proteinTenths ?? 0,
          carbs: recipe.carbsTenths ?? 0,
          fat: recipe.fatTenths ?? 0,
          fiber: recipe.fiberTenths ?? 0,
        },
        source: recipe.nutritionSource ?? 'ESTIMATE',
      };
    } else {
      snapshot = {
        sourceId: null,
        name: input.name,
        state: input.state ?? null,
        servingLabel: null,
        perServing: nutritionFromDTO(input.nutrition),
        source: input.nutritionSource,
      };
    }
    const row = await this.ctx.prisma.foodLog.create({
      data: {
        userId,
        date: localDateToDb(input.date),
        meal: input.meal,
        kind: input.kind,
        sourceId: snapshot.sourceId,
        name: snapshot.name,
        state: snapshot.state,
        servings: input.servings,
        servingLabel: snapshot.servingLabel,
        nutritionSource: snapshot.source,
        ...nutritionColumns(servingsTimes(snapshot.perServing, input.servings)),
      },
    });
    return this.logDTO(row);
  }

  /** Used by the meal planner when a planned meal is confirmed as eaten. */
  async addSnapshot(
    userId: string,
    entry: {
      date: string;
      meal: FoodLogDTO['meal'];
      sourceId: string;
      name: string;
      servings: string;
      perServing: Nutrition;
      source: 'LABEL' | 'ESTIMATE';
    },
  ): Promise<FoodLogDTO> {
    const row = await this.ctx.prisma.foodLog.create({
      data: {
        userId,
        date: localDateToDb(entry.date),
        meal: entry.meal,
        kind: 'MEAL_PLAN',
        sourceId: entry.sourceId,
        name: entry.name,
        state: 'COOKED',
        servings: entry.servings,
        servingLabel: '1 serving',
        nutritionSource: entry.source,
        ...nutritionColumns(servingsTimes(entry.perServing, entry.servings)),
      },
    });
    return this.logDTO(row);
  }

  /** A meal plan that made this entry stays eaten, without the link. */
  /**
   * V2: a hand correction. New totals replace the logged numbers and mark the entry corrected
   * (whatever its source was); a new servings amount alone rescales the numbers it had.
   */
  async updateLog(userId: string, id: string, patch: FoodLogPatchInput): Promise<FoodLogDTO> {
    const row = await this.ctx.prisma.foodLog.findFirst({ where: { id, userId } });
    if (!row) throw AppError.notFound('Entry not found');
    const data: Prisma.FoodLogUpdateInput = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.meal !== undefined) data.meal = patch.meal;
    if (patch.servings !== undefined) data.servings = patch.servings;
    if (patch.nutrition) {
      Object.assign(data, nutritionColumns(nutritionFromDTO(patch.nutrition)));
      data.correctedAt = new Date();
    } else if (patch.servings !== undefined) {
      const before = parseQuantity(row.servings.toFixed(3));
      const after = parseQuantity(patch.servings);
      if (before > 0)
        Object.assign(data, nutritionColumns(scaleNutrition(rowNutrition(row), after, before)));
    }
    const updated = await this.ctx.prisma.foodLog.update({ where: { id: row.id }, data });
    return this.logDTO(updated);
  }

  async removeLog(userId: string, id: string): Promise<void> {
    const { count } = await this.ctx.prisma.foodLog.deleteMany({ where: { id, userId } });
    if (count === 0) throw AppError.notFound('Entry not found');
    await this.ctx.prisma.mealPlan.updateMany({
      where: { userId, foodLogId: id },
      data: { foodLogId: null },
    });
    await this.ctx.prisma.mealPortion.updateMany({
      where: { userId, foodLogId: id },
      data: { foodLogId: null },
    });
  }

  async addWater(userId: string, input: WaterLogInput) {
    const row = await this.ctx.prisma.waterLog.create({
      data: { userId, date: localDateToDb(input.date), ml: input.ml },
    });
    return {
      id: row.id,
      date: dbDateToLocal(row.date),
      ml: row.ml,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async removeWater(userId: string, id: string): Promise<void> {
    const { count } = await this.ctx.prisma.waterLog.deleteMany({ where: { id, userId } });
    if (count === 0) throw AppError.notFound('Entry not found');
  }

  // Reading

  async day(userId: string, date: string = this.today(new Date())): Promise<NutritionDayResponse> {
    const [targets, logs, water] = await Promise.all([
      this.targets(userId),
      this.ctx.prisma.foodLog.findMany({
        where: { userId, date: localDateToDb(date) },
        orderBy: [{ createdAt: 'asc' }],
      }),
      this.ctx.prisma.waterLog.findMany({
        where: { userId, date: localDateToDb(date) },
        orderBy: [{ createdAt: 'asc' }],
      }),
    ]);
    const totals = logs.reduce((sum, r) => addNutrition(sum, rowNutrition(r)), ZERO_NUTRITION);
    const waterMl = water.reduce((s, w) => s + w.ml, 0);
    return {
      date,
      targets: targetsToDTO(targets),
      totals: nutritionToDTO(totals),
      waterMl,
      remaining: targetsToDTO(remainingNutrition(totals, waterMl, targets)),
      includesEstimates: logs.some((r) => r.nutritionSource === 'ESTIMATE'),
      entries: logs.map((r) => this.logDTO(r)),
      water: water.map((w) => ({
        id: w.id,
        date: dbDateToLocal(w.date),
        ml: w.ml,
        createdAt: w.createdAt.toISOString(),
      })),
    };
  }

  async week(userId: string, date: string, weekStartsOn: 0 | 1): Promise<NutritionWeekResponse> {
    const start = startOfWeek(date, weekStartsOn);
    const end = addDays(start, 6);
    const range = { gte: localDateToDb(start), lte: localDateToDb(end) };
    const [targets, logs, water] = await Promise.all([
      this.targets(userId),
      this.ctx.prisma.foodLog.findMany({ where: { userId, date: range } }),
      this.ctx.prisma.waterLog.findMany({ where: { userId, date: range } }),
    ]);
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(start, i);
      const dayLogs = logs.filter((r) => dbDateToLocal(r.date) === d);
      return {
        date: d,
        totals: dayLogs.reduce((sum, r) => addNutrition(sum, rowNutrition(r)), ZERO_NUTRITION),
        waterMl: water.filter((w) => dbDateToLocal(w.date) === d).reduce((s, w) => s + w.ml, 0),
        logged: dayLogs.length > 0,
      };
    });
    const logged = days.filter((d) => d.logged);
    const n = logged.length;
    const sum = logged.reduce((acc, d) => addNutrition(acc, d.totals), ZERO_NUTRITION);
    const avg = n === 0 ? ZERO_NUTRITION : scaleNutrition(sum, 1, n);
    return {
      start,
      end,
      targets: targetsToDTO(targets),
      days: days.map((d) => ({
        date: d.date,
        totals: nutritionToDTO(d.totals),
        waterMl: d.waterMl,
        logged: d.logged,
      })),
      averages: {
        ...nutritionToDTO(avg),
        waterMl:
          n === 0
            ? 0
            : scaleInt(
                logged.reduce((s, d) => s + d.waterMl, 0),
                1,
                n,
              ),
      },
      daysLogged: n,
    };
  }

  async todayWidget(userId: string, now: Date): Promise<NutritionTodayWidgetData> {
    const d = await this.day(userId, this.today(now));
    return {
      date: d.date,
      totals: d.totals,
      targets: d.targets,
      waterMl: d.waterMl,
      entries: d.entries.length,
    };
  }
}
