/**
 * Phase 4 recipe library for the Claude edition, ported from server/src/modules/kitchen with the
 * same rules and response shapes.
 */
import {
  APP_TIMEZONE,
  ZERO_NUTRITION,
  addDays,
  addNutrition,
  aggregateIngredients,
  diffDays,
  type MealEatenResponse,
  type MealPlanDTO,
  type MealPlanDaySummary,
  type MealPlanRangeResponse,
  type PlannedGroceriesResponse,
  type PlannedMealsWidgetData,
  type PlannedRecipe,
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
  type WaterLogDTO,
  formatQuantity,
  nutritionFromDTO,
  nutritionToDTO,
  parseMoney,
  parseQuantity,
  recipeCategoryName,
  toMoneyString,
  type RecipeCategory,
  type RecipeDTO,
} from '@sls/shared';
import type {
  MealEatenInput,
  MealPlanInput,
  MealPlanPatchInput,
  MealPlanRangeQuery,
  FoodInput,
  FoodLogInput,
  FoodPatchInput,
  NutritionTargetsInput,
  RecipeInput,
  RecipeListQuery,
  RecipePatchInput,
  WaterLogInput,
} from '@sls/validation';
import { ApiError } from '../services/api-error';
import type { FoodLogRow, FoodRow, MealPlanRow, RecipeRow, WaterLogRow } from './records';
import { newId, stableId } from './services';
import type { LocalStore } from './store';

type Lists = Pick<RecipeInput, 'ingredients' | 'steps'>;

const ingredientRows = (list: Lists['ingredients']): RecipeRow['ingredients'] =>
  list.map((i) => ({
    id: newId(),
    name: i.name,
    quantity: i.quantity ? parseQuantity(i.quantity) : null,
    unit: i.unit ?? null,
    note: i.note ?? null,
    estimatedCost: i.estimatedCost ? parseMoney(i.estimatedCost) : null,
  }));

const stepRows = (list: Lists['steps']): RecipeRow['steps'] =>
  list.map((s) => ({ id: newId(), text: s.text, timerMinutes: s.timerMinutes ?? null }));

export class LocalRecipeService {
  constructor(private readonly store: LocalStore) {}

  toDTO(row: RecipeRow): RecipeDTO {
    const costs = row.ingredients.filter((i) => i.estimatedCost !== null);
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      category: row.category as RecipeCategory,
      categoryName: recipeCategoryName(row.category),
      difficulty: row.difficulty,
      servings: row.servings,
      prepMinutes: row.prepMinutes,
      cookMinutes: row.cookMinutes,
      temperature: row.temperature,
      equipment: row.equipment,
      safetyNotes: row.safetyNotes,
      favorite: row.favorite,
      nutrition: row.nutrition ? nutritionToDTO(row.nutrition) : null,
      nutritionSource: row.nutrition ? row.nutritionSource : null,
      estimatedCost: costs.length
        ? toMoneyString(costs.reduce((s, i) => s + i.estimatedCost!, 0))
        : null,
      ingredients: row.ingredients.map((i, position) => ({
        id: i.id,
        name: i.name,
        quantity: i.quantity === null ? null : formatQuantity(i.quantity),
        unit: i.unit,
        note: i.note,
        estimatedCost: i.estimatedCost === null ? null : toMoneyString(i.estimatedCost),
        position,
      })),
      steps: row.steps.map((s, position) => ({ ...s, position })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private getRow(id: string): RecipeRow {
    const row = this.store.rows.recipes.get(id);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Recipe not found');
    return row;
  }

  get(id: string): RecipeDTO {
    return this.toDTO(this.getRow(id));
  }

  list(q: RecipeListQuery): RecipeDTO[] {
    const needle = q.q?.toLowerCase();
    return [...this.store.rows.recipes.values()]
      .filter(
        (r) =>
          (!q.category || r.category === q.category) &&
          (!q.difficulty || r.difficulty === q.difficulty) &&
          (q.favorite === undefined || r.favorite === q.favorite) &&
          (!needle ||
            r.name.toLowerCase().includes(needle) ||
            (r.description ?? '').toLowerCase().includes(needle) ||
            r.ingredients.some((i) => i.name.toLowerCase().includes(needle))),
      )
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name))
      .map((r) => this.toDTO(r));
  }

  async create(input: RecipeInput, now: Date = new Date()): Promise<RecipeDTO> {
    const row: RecipeRow = {
      id: newId(),
      name: input.name,
      description: input.description ?? null,
      category: input.category,
      difficulty: input.difficulty,
      servings: input.servings,
      prepMinutes: input.prepMinutes,
      cookMinutes: input.cookMinutes,
      temperature: input.temperature ?? null,
      equipment: input.equipment,
      safetyNotes: input.safetyNotes ?? null,
      favorite: input.favorite,
      nutrition: input.nutrition ? nutritionFromDTO(input.nutrition) : null,
      nutritionSource: input.nutrition ? (input.nutritionSource ?? 'ESTIMATE') : null,
      ingredients: ingredientRows(input.ingredients),
      steps: stepRows(input.steps),
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('recipes', row);
    return this.toDTO(row);
  }

  async update(id: string, patch: RecipePatchInput, now: Date = new Date()): Promise<RecipeDTO> {
    const row = this.getRow(id);
    const next: RecipeRow = { ...row, updatedAt: now };
    for (const key of [
      'name',
      'category',
      'difficulty',
      'servings',
      'prepMinutes',
      'cookMinutes',
      'favorite',
      'equipment',
    ] as const) {
      if (patch[key] !== undefined) (next as unknown as Record<string, unknown>)[key] = patch[key];
    }
    for (const key of ['description', 'temperature', 'safetyNotes'] as const) {
      if (patch[key] !== undefined) next[key] = patch[key] ?? null;
    }
    if (patch.nutrition !== undefined) {
      next.nutrition = patch.nutrition ? nutritionFromDTO(patch.nutrition) : null;
      next.nutritionSource = patch.nutrition ? (patch.nutritionSource ?? 'ESTIMATE') : null;
    }
    if (patch.ingredients) next.ingredients = ingredientRows(patch.ingredients);
    if (patch.steps) next.steps = stepRows(patch.steps);
    await this.store.put('recipes', next);
    return this.toDTO(next);
  }

  /** Planned meals keep their name but lose the link, as on the server. */
  async remove(id: string): Promise<void> {
    this.getRow(id);
    await this.store.remove('recipes', id);
    for (const plan of this.store.rows.mealplans.values()) {
      if (plan.recipeId === id) await this.store.put('mealplans', { ...plan, recipeId: null });
    }
  }
}

// ── Nutrition tracker ───────────────────────────────────────────────────────

const TZ = APP_TIMEZONE;
const validation = (path: string, message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, [{ path, message }]);

const targetsToDTO = (t: NutritionTargets): NutritionTargetsDTO => ({
  kcal: t.kcal,
  protein: t.protein === null ? null : t.protein / 10,
  carbs: t.carbs === null ? null : t.carbs / 10,
  fat: t.fat === null ? null : t.fat / 10,
  fiber: t.fiber === null ? null : t.fiber / 10,
  waterMl: t.waterMl,
});
const tenths = (g: number | null) => (g === null ? null : Math.round(g * 10));

export class LocalNutritionService {
  constructor(private readonly store: LocalStore) {}

  private foodDTO(r: FoodRow): FoodDTO {
    return {
      id: r.id,
      name: r.name,
      brand: r.brand,
      state: r.state,
      servingLabel: r.servingLabel,
      nutrition: nutritionToDTO(r.nutrition),
      source: r.source,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  private logDTO(r: FoodLogRow): FoodLogDTO {
    return {
      id: r.id,
      date: r.date,
      meal: r.meal,
      kind: r.kind,
      sourceId: r.sourceId,
      name: r.name,
      state: r.state,
      servings: formatQuantity(r.servings),
      servingLabel: r.servingLabel,
      nutrition: nutritionToDTO(r.nutrition),
      nutritionSource: r.nutritionSource,
      correctedAt: null,
      createdAt: r.createdAt.toISOString(),
    };
  }

  private waterDTO(w: WaterLogRow): WaterLogDTO {
    return { id: w.id, date: w.date, ml: w.ml, createdAt: w.createdAt.toISOString() };
  }

  // Foods

  listFoods(q?: string): FoodDTO[] {
    const needle = q?.toLowerCase();
    return [...this.store.rows.foods.values()]
      .filter(
        (f) =>
          !needle ||
          f.name.toLowerCase().includes(needle) ||
          (f.brand ?? '').toLowerCase().includes(needle),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => this.foodDTO(f));
  }

  private getFood(id: string): FoodRow {
    const row = this.store.rows.foods.get(id);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Food not found');
    return row;
  }

  async createFood(input: FoodInput, now: Date = new Date()): Promise<FoodDTO> {
    const row: FoodRow = {
      id: newId(),
      name: input.name,
      brand: input.brand ?? null,
      state: input.state,
      servingLabel: input.servingLabel,
      nutrition: nutritionFromDTO(input.nutrition),
      source: input.source,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('foods', row);
    return this.foodDTO(row);
  }

  /** Changing a food affects future logs only: past entries keep their snapshot. */
  async updateFood(id: string, patch: FoodPatchInput, now: Date = new Date()): Promise<FoodDTO> {
    const row = this.getFood(id);
    const next: FoodRow = { ...row, updatedAt: now };
    if (patch.name !== undefined) next.name = patch.name;
    if (patch.brand !== undefined) next.brand = patch.brand ?? null;
    if (patch.state !== undefined) next.state = patch.state;
    if (patch.servingLabel !== undefined) next.servingLabel = patch.servingLabel;
    if (patch.source !== undefined) next.source = patch.source;
    if (patch.nutrition !== undefined) next.nutrition = nutritionFromDTO(patch.nutrition);
    await this.store.put('foods', next);
    return this.foodDTO(next);
  }

  async removeFood(id: string): Promise<void> {
    this.getFood(id);
    await this.store.remove('foods', id);
  }

  // Targets

  private targets(): NutritionTargets {
    const t = this.store.rows.nutritiontargets.get('targets');
    return {
      kcal: t?.kcal ?? null,
      protein: t?.protein ?? null,
      carbs: t?.carbs ?? null,
      fat: t?.fat ?? null,
      fiber: t?.fiber ?? null,
      waterMl: t?.waterMl ?? null,
    };
  }

  getTargets(): NutritionTargetsDTO {
    return targetsToDTO(this.targets());
  }

  async setTargets(input: NutritionTargetsInput): Promise<NutritionTargetsDTO> {
    await this.store.put('nutritiontargets', {
      id: 'targets',
      kcal: input.kcal,
      protein: tenths(input.protein),
      carbs: tenths(input.carbs),
      fat: tenths(input.fat),
      fiber: tenths(input.fiber),
      waterMl: input.waterMl,
    });
    return this.getTargets();
  }

  // Logging

  /** Copies the name and nutrition at this moment into the entry: a snapshot. */
  async addLog(input: FoodLogInput, now: Date = new Date()): Promise<FoodLogDTO> {
    let snap: Pick<
      FoodLogRow,
      'sourceId' | 'name' | 'state' | 'servingLabel' | 'nutritionSource'
    > & {
      per: Nutrition;
    };
    if (input.kind === 'FOOD') {
      const f = this.getFood(input.foodId);
      snap = {
        sourceId: f.id,
        name: f.name,
        state: f.state,
        servingLabel: f.servingLabel,
        per: f.nutrition,
        nutritionSource: f.source,
      };
    } else if (input.kind === 'RECIPE') {
      const r = this.store.rows.recipes.get(input.recipeId);
      if (!r) throw new ApiError(404, 'NOT_FOUND', 'Recipe not found');
      if (!r.nutrition) {
        throw validation('recipeId', 'Add nutrition per serving to this recipe before logging it');
      }
      snap = {
        sourceId: r.id,
        name: r.name,
        state: 'COOKED',
        servingLabel: '1 serving',
        per: r.nutrition,
        nutritionSource: r.nutritionSource ?? 'ESTIMATE',
      };
    } else {
      snap = {
        sourceId: null,
        name: input.name,
        state: input.state ?? null,
        servingLabel: null,
        per: nutritionFromDTO(input.nutrition),
        nutritionSource: input.nutritionSource,
      };
    }
    return this.saveLog(
      { date: input.date, meal: input.meal, kind: input.kind, servings: input.servings, ...snap },
      now,
    );
  }

  /** Used by the meal planner when a planned meal is confirmed as eaten. */
  async addSnapshot(
    entry: {
      date: string;
      meal: FoodLogRow['meal'];
      sourceId: string;
      name: string;
      servings: string;
      per: Nutrition;
      nutritionSource: FoodLogRow['nutritionSource'];
    },
    now: Date = new Date(),
    id: string = newId(),
  ): Promise<FoodLogDTO> {
    return this.saveLog(
      { ...entry, kind: 'MEAL_PLAN', state: 'COOKED', servingLabel: '1 serving' },
      now,
      id,
    );
  }

  private async saveLog(
    e: Omit<FoodLogRow, 'id' | 'createdAt' | 'servings' | 'nutrition'> & {
      servings: string;
      per: Nutrition;
    },
    now: Date,
    id: string = newId(),
  ): Promise<FoodLogDTO> {
    const servings = parseQuantity(e.servings);
    const row: FoodLogRow = {
      id,
      date: e.date,
      meal: e.meal,
      kind: e.kind,
      sourceId: e.sourceId,
      name: e.name,
      state: e.state,
      servings,
      servingLabel: e.servingLabel,
      nutrition: scaleNutrition(e.per, servings, 1000),
      nutritionSource: e.nutritionSource,
      createdAt: now,
    };
    await this.store.put('foodlogs', row);
    return this.logDTO(row);
  }

  /** A meal plan that made this entry stays eaten, without the link. */
  async removeLog(id: string): Promise<void> {
    if (!this.store.rows.foodlogs.has(id)) throw new ApiError(404, 'NOT_FOUND', 'Entry not found');
    await this.store.remove('foodlogs', id);
    for (const plan of this.store.rows.mealplans.values()) {
      if (plan.foodLogId === id) await this.store.put('mealplans', { ...plan, foodLogId: null });
    }
  }

  async addWater(input: WaterLogInput, now: Date = new Date()): Promise<WaterLogDTO> {
    const row: WaterLogRow = { id: newId(), date: input.date, ml: input.ml, createdAt: now };
    await this.store.put('waterlogs', row);
    return this.waterDTO(row);
  }

  async removeWater(id: string): Promise<void> {
    if (!this.store.rows.waterlogs.has(id)) throw new ApiError(404, 'NOT_FOUND', 'Entry not found');
    await this.store.remove('waterlogs', id);
  }

  // Reading

  private logsOn(date: string) {
    const byTime = (a: { createdAt: Date }, b: { createdAt: Date }) =>
      a.createdAt.getTime() - b.createdAt.getTime();
    return {
      logs: [...this.store.rows.foodlogs.values()].filter((r) => r.date === date).sort(byTime),
      water: [...this.store.rows.waterlogs.values()].filter((w) => w.date === date).sort(byTime),
    };
  }

  day(date: string = todayLocal(new Date(), TZ)): NutritionDayResponse {
    const targets = this.targets();
    const { logs, water } = this.logsOn(date);
    const totals = logs.reduce((sum, r) => addNutrition(sum, r.nutrition), ZERO_NUTRITION);
    const waterMl = water.reduce((s, w) => s + w.ml, 0);
    return {
      date,
      targets: targetsToDTO(targets),
      totals: nutritionToDTO(totals),
      waterMl,
      remaining: targetsToDTO(remainingNutrition(totals, waterMl, targets)),
      includesEstimates: logs.some((r) => r.nutritionSource === 'ESTIMATE'),
      entries: logs.map((r) => this.logDTO(r)),
      water: water.map((w) => this.waterDTO(w)),
    };
  }

  week(date: string, weekStartsOn: 0 | 1): NutritionWeekResponse {
    const start = startOfWeek(date, weekStartsOn);
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(start, i);
      const { logs, water } = this.logsOn(d);
      return {
        date: d,
        totals: logs.reduce((sum, r) => addNutrition(sum, r.nutrition), ZERO_NUTRITION),
        waterMl: water.reduce((s, w) => s + w.ml, 0),
        logged: logs.length > 0,
      };
    });
    const logged = days.filter((d) => d.logged);
    const n = logged.length;
    const sum = logged.reduce((acc, d) => addNutrition(acc, d.totals), ZERO_NUTRITION);
    return {
      start,
      end: addDays(start, 6),
      targets: targetsToDTO(this.targets()),
      days: days.map((d) => ({ ...d, totals: nutritionToDTO(d.totals) })),
      averages: {
        ...nutritionToDTO(n === 0 ? ZERO_NUTRITION : scaleNutrition(sum, 1, n)),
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

  todayWidget(now: Date): NutritionTodayWidgetData {
    const d = this.day(todayLocal(now, TZ));
    return {
      date: d.date,
      totals: d.totals,
      targets: d.targets,
      waterMl: d.waterMl,
      entries: d.entries.length,
    };
  }
}

// ── Meal planner ────────────────────────────────────────────────────────────

const SLOT_ORDER = { BREAKFAST: 0, LUNCH: 1, DINNER: 2, SNACK: 3 } as const;

const plannedRecipe = (r: RecipeRow): PlannedRecipe => ({
  name: r.name,
  servings: r.servings,
  ingredients: r.ingredients.map((i) => ({
    name: i.name,
    quantity: i.quantity,
    unit: i.unit,
    estimatedCost: i.estimatedCost,
  })),
});

export class LocalMealPlanService {
  constructor(
    private readonly store: LocalStore,
    private readonly nutrition: LocalNutritionService,
  ) {}

  private recipeOf(row: MealPlanRow): RecipeRow | null {
    return row.recipeId ? (this.store.rows.recipes.get(row.recipeId) ?? null) : null;
  }

  private figures(row: MealPlanRow): { nutrition: Nutrition | null; cost: number | null } {
    const recipe = this.recipeOf(row);
    if (!recipe) return { nutrition: null, cost: null };
    const costs = recipe.ingredients.filter((i) => i.estimatedCost !== null);
    const cost = costs.length ? costs.reduce((s, i) => s + i.estimatedCost!, 0) : null;
    return {
      nutrition: recipe.nutrition ? scaleNutrition(recipe.nutrition, row.servings, 1000) : null,
      cost: cost === null ? null : scaleInt(cost, row.servings, recipe.servings * 1000),
    };
  }

  toDTO(row: MealPlanRow): MealPlanDTO {
    const { nutrition, cost } = this.figures(row);
    const recipe = this.recipeOf(row);
    return {
      id: row.id,
      date: row.date,
      meal: row.meal,
      recipeId: recipe ? row.recipeId : null,
      title: row.title,
      servings: formatQuantity(row.servings),
      notes: row.notes,
      status: row.status,
      foodLogId: row.foodLogId,
      nutrition: nutrition ? nutritionToDTO(nutrition) : null,
      nutritionSource: nutrition ? (recipe?.nutritionSource ?? 'ESTIMATE') : null,
      estimatedCost: cost === null ? null : toMoneyString(cost),
      // The Claude edition is for one person: every meal is theirs.
      forWhom: 'OWNER',
      eaters: [
        {
          id: 'me',
          displayName: '',
          isMe: true,
          plannedServings: formatQuantity(row.servings),
          eaten: row.status === 'EATEN',
          logged: row.foodLogId !== null,
        },
      ],
      mayMarkEaten: row.status === 'PLANNED',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private rows(from: string, to: string): MealPlanRow[] {
    return [...this.store.rows.mealplans.values()]
      .filter((r) => r.date >= from && r.date <= to)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          SLOT_ORDER[a.meal] - SLOT_ORDER[b.meal] ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      );
  }

  range(q: MealPlanRangeQuery): MealPlanRangeResponse {
    const rows = this.rows(q.from, q.to);
    const summarise = (list: MealPlanRow[]) => {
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
      days.push({ date, ...summarise(rows.filter((r) => r.date === date)) });
    }
    return {
      from: q.from,
      to: q.to,
      items: rows.map((r) => this.toDTO(r)),
      days,
      totals: summarise(rows),
      mine: {
        targets: this.nutrition.getTargets(),
        days: days.map((d) => {
          const list = rows.filter((r) => r.date === d.date && r.status !== 'SKIPPED');
          let total = ZERO_NUTRITION;
          let unknownMeals = 0;
          for (const r of list) {
            const f = this.figures(r).nutrition;
            if (f) total = addNutrition(total, f);
            else unknownMeals++;
          }
          return { date: d.date, nutrition: nutritionToDTO(total), unknownMeals };
        }),
      },
    };
  }

  private get(id: string): MealPlanRow {
    const row = this.store.rows.mealplans.get(id);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Planned meal not found');
    return row;
  }

  async create(input: MealPlanInput, now: Date = new Date()): Promise<MealPlanDTO> {
    let title = input.title ?? null;
    if (input.recipeId) {
      const recipe = this.store.rows.recipes.get(input.recipeId);
      if (!recipe) throw validation('recipeId', 'Choose one of your recipes');
      title = recipe.name;
    }
    const row: MealPlanRow = {
      id: newId(),
      date: input.date,
      meal: input.meal,
      recipeId: input.recipeId ?? null,
      title: title!,
      servings: parseQuantity(input.servings),
      notes: input.notes ?? null,
      status: 'PLANNED',
      foodLogId: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('mealplans', row);
    return this.toDTO(row);
  }

  async update(
    id: string,
    patch: MealPlanPatchInput,
    now: Date = new Date(),
  ): Promise<MealPlanDTO> {
    const row = this.get(id);
    if (row.status !== 'PLANNED') {
      throw new ApiError(409, 'CONFLICT', 'Undo "eaten" or "skipped" before changing this meal');
    }
    const next: MealPlanRow = { ...row, updatedAt: now };
    if (patch.date !== undefined) next.date = patch.date;
    if (patch.meal !== undefined) next.meal = patch.meal;
    if (patch.servings !== undefined) next.servings = parseQuantity(patch.servings);
    if (patch.notes !== undefined) next.notes = patch.notes ?? null;
    if (patch.title !== undefined) {
      if (this.recipeOf(row)) throw validation('title', "A recipe's meal takes its name");
      next.title = patch.title;
    }
    await this.store.put('mealplans', next);
    return this.toDTO(next);
  }

  async remove(id: string): Promise<void> {
    this.get(id);
    await this.store.remove('mealplans', id);
  }

  /**
   * The owner confirms the meal was eaten. The nutrition entry's id comes from the plan's, so
   * confirming on two devices at once can only make one entry.
   */
  async markEaten(
    id: string,
    input: MealEatenInput,
    now: Date = new Date(),
  ): Promise<MealEatenResponse> {
    const row = this.get(id);
    if (row.status !== 'PLANNED')
      throw new ApiError(409, 'CONFLICT', 'This meal is already marked');
    const recipe = this.recipeOf(row);
    if (input.logNutrition && !recipe?.nutrition) {
      throw validation(
        'logNutrition',
        "This meal has no nutrition per serving, so there's nothing to log",
      );
    }
    let entry: FoodLogDTO | null = null;
    if (input.logNutrition && recipe?.nutrition) {
      entry = await this.nutrition.addSnapshot(
        {
          date: row.date,
          meal: row.meal,
          sourceId: row.id,
          name: row.title,
          servings: input.servings,
          per: recipe.nutrition,
          nutritionSource: recipe.nutritionSource ?? 'ESTIMATE',
        },
        now,
        stableId(`mealplan:${row.id}`),
      );
    }
    const next: MealPlanRow = {
      ...row,
      status: 'EATEN',
      servings: parseQuantity(input.servings),
      foodLogId: entry?.id ?? null,
      updatedAt: now,
    };
    try {
      await this.store.put('mealplans', next);
    } catch (error) {
      if (entry) await this.nutrition.removeLog(entry.id).catch(() => undefined);
      throw error;
    }
    return { plan: this.toDTO(next), entry };
  }

  async markSkipped(id: string, now: Date = new Date()): Promise<MealPlanDTO> {
    const row = this.get(id);
    if (row.status !== 'PLANNED')
      throw new ApiError(409, 'CONFLICT', 'This meal is already marked');
    const next: MealPlanRow = { ...row, status: 'SKIPPED', updatedAt: now };
    await this.store.put('mealplans', next);
    return this.toDTO(next);
  }

  /** Back to planned. The nutrition entry made by "eaten" is removed with it. */
  async undo(id: string, now: Date = new Date()): Promise<MealPlanDTO> {
    const row = this.get(id);
    if (row.foodLogId && this.store.rows.foodlogs.has(row.foodLogId)) {
      await this.store.remove('foodlogs', row.foodLogId);
    }
    const next: MealPlanRow = { ...row, status: 'PLANNED', foodLogId: null, updatedAt: now };
    await this.store.put('mealplans', next);
    return this.toDTO(next);
  }

  groceries(q: MealPlanRangeQuery): PlannedGroceriesResponse {
    const rows = this.rows(q.from, q.to).filter((r) => r.status === 'PLANNED');
    const withRecipe = rows
      .map((r) => ({ row: r, recipe: this.recipeOf(r) }))
      .filter((x): x is { row: MealPlanRow; recipe: RecipeRow } => x.recipe !== null);
    const items = aggregateIngredients(
      withRecipe.map((x) => ({ recipe: plannedRecipe(x.recipe), servings: x.row.servings })),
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

  todayWidget(now: Date): PlannedMealsWidgetData {
    const date = todayLocal(now, TZ);
    return {
      date,
      meals: this.rows(date, date).map((r) => ({
        id: r.id,
        meal: r.meal,
        title: r.title,
        status: r.status,
        kcal: this.figures(r).nutrition?.kcal ?? null,
      })),
    };
  }
}
