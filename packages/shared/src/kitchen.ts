/**
 * Kitchen rules shared by the server, the web client and the Claude edition (Phase 4):
 * recipe categories and difficulty, units, ingredient quantities and nutrition values.
 *
 * Like money, these are integers in code: quantities in thousandths of a unit, grams of
 * protein, carbohydrates, fat and fiber in tenths, energy in whole kcal, water in ml. So
 * scaling a recipe or adding up a day never drifts.
 */

import { diffDays, type LocalDate } from './local-date';
export const RECIPE_DIFFICULTIES = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const;
export type RecipeDifficulty = (typeof RECIPE_DIFFICULTIES)[number];
export const DIFFICULTY_LABELS: Record<RecipeDifficulty, string> = {
  BEGINNER: 'Beginner',
  INTERMEDIATE: 'Intermediate',
  ADVANCED: 'Advanced',
};

export const RECIPE_CATEGORIES = [
  { slug: 'breakfast', name: 'Breakfast' },
  { slug: 'main', name: 'Main dish' },
  { slug: 'soup', name: 'Soup' },
  { slug: 'rice-noodles', name: 'Rice and noodles' },
  { slug: 'vegetables', name: 'Vegetables' },
  { slug: 'snack', name: 'Snack' },
  { slug: 'dessert', name: 'Dessert' },
  { slug: 'drink', name: 'Drink' },
  { slug: 'other', name: 'Other' },
] as const;
export type RecipeCategory = (typeof RECIPE_CATEGORIES)[number]['slug'];
export const RECIPE_CATEGORY_SLUGS = RECIPE_CATEGORIES.map((c) => c.slug) as [
  RecipeCategory,
  ...RecipeCategory[],
];
export const recipeCategoryName = (slug: string): string =>
  RECIPE_CATEGORIES.find((c) => c.slug === slug)?.name ?? 'Other';

export const UNITS = [
  'g',
  'kg',
  'ml',
  'l',
  'tsp',
  'tbsp',
  'cup',
  'piece',
  'clove',
  'slice',
  'can',
  'pack',
  'bunch',
  'pinch',
] as const;
export type Unit = (typeof UNITS)[number];

/** Whether a food or ingredient is weighed raw, cooked, or as sold in its package. */
export const FOOD_STATES = ['RAW', 'COOKED', 'PACKAGED'] as const;
export type FoodState = (typeof FOOD_STATES)[number];

/** Where nutrition numbers came from: read off a label, or the owner's estimate. */
export const NUTRITION_SOURCES = ['LABEL', 'ESTIMATE'] as const;
export type NutritionSource = (typeof NUTRITION_SOURCES)[number];

// ── Quantities (thousandths) ────────────────────────────────────────────────

const QUANTITY_PATTERN = /^\d{1,7}(\.\d{1,3})?$/;

export const isQuantityString = (value: unknown): value is string =>
  typeof value === 'string' && QUANTITY_PATTERN.test(value);

/** "1.5" → 1500; "0.25" → 250. */
export function parseQuantity(value: string): number {
  const v = value.trim();
  if (!QUANTITY_PATTERN.test(v)) throw new Error(`Not a quantity: ${value}`);
  const [whole = '0', fraction = ''] = v.split('.');
  return Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
}

/** 1500 → "1.5"; 250 → "0.25"; 3000 → "3". */
export function formatQuantity(thousandths: number): string {
  const whole = Math.trunc(thousandths / 1000);
  const fraction = String(thousandths % 1000)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** Integer arithmetic, rounded half up: value × to / from. */
export function scaleInt(value: number, to: number, from: number): number {
  if (from <= 0) throw new Error('Cannot scale from zero');
  const n = BigInt(value) * BigInt(to) * 2n + BigInt(from);
  return Number(n / (BigInt(from) * 2n));
}

// ── Nutrition ───────────────────────────────────────────────────────────────

export interface Nutrition {
  /** kcal */
  kcal: number;
  /** grams × 10 */
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

export const NUTRIENT_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fiber'] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

export const ZERO_NUTRITION: Nutrition = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };

/** On the wire: kcal whole, grams with one decimal (12.5). */
export interface NutritionDTO {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

export const nutritionToDTO = (n: Nutrition): NutritionDTO => ({
  kcal: n.kcal,
  protein: n.protein / 10,
  carbs: n.carbs / 10,
  fat: n.fat / 10,
  fiber: n.fiber / 10,
});

/** Grams with at most one decimal → tenths (exact, no float drift). */
export function gramsToTenths(grams: number): number {
  return Math.round(grams * 10);
}

export const nutritionFromDTO = (n: NutritionDTO): Nutrition => ({
  kcal: Math.round(n.kcal),
  protein: gramsToTenths(n.protein),
  carbs: gramsToTenths(n.carbs),
  fat: gramsToTenths(n.fat),
  fiber: gramsToTenths(n.fiber),
});

export function addNutrition(a: Nutrition, b: Nutrition): Nutrition {
  return {
    kcal: a.kcal + b.kcal,
    protein: a.protein + b.protein,
    carbs: a.carbs + b.carbs,
    fat: a.fat + b.fat,
    fiber: a.fiber + b.fiber,
  };
}

export function scaleNutrition(n: Nutrition, to: number, from: number): Nutrition {
  return {
    kcal: scaleInt(n.kcal, to, from),
    protein: scaleInt(n.protein, to, from),
    carbs: scaleInt(n.carbs, to, from),
    fat: scaleInt(n.fat, to, from),
    fiber: scaleInt(n.fiber, to, from),
  };
}

/** Share of energy from each macro (4/4/9 kcal per gram), whole percents; null when empty. */
export function macroSplit(n: Nutrition): { protein: number; carbs: number; fat: number } | null {
  const p = n.protein * 4;
  const c = n.carbs * 4;
  const f = n.fat * 9;
  const total = p + c + f;
  if (total === 0) return null;
  const protein = Math.round((p * 100) / total);
  const fat = Math.round((f * 100) / total);
  return { protein, carbs: Math.max(0, 100 - protein - fat), fat };
}

// ── Nutrition tracker ───────────────────────────────────────────────────────

export const MEAL_SLOTS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];
export const MEAL_SLOT_LABELS: Record<MealSlot, string> = {
  BREAKFAST: 'Breakfast',
  LUNCH: 'Lunch',
  DINNER: 'Dinner',
  SNACK: 'Snacks',
};

export const FOOD_STATE_LABELS: Record<FoodState, string> = {
  RAW: 'Raw',
  COOKED: 'Cooked',
  PACKAGED: 'Packaged',
};

/** How a log entry was made. MEAL_PLAN entries come only from confirming a planned meal. */
export const FOOD_LOG_KINDS = ['FOOD', 'RECIPE', 'MANUAL', 'MEAL_PLAN'] as const;
export type FoodLogKind = (typeof FOOD_LOG_KINDS)[number];

export interface NutritionTargets {
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
  waterMl: number | null;
}

/** Target minus consumed for each value that has a target (negative = over). */
export function remainingNutrition(
  totals: Nutrition,
  waterMl: number,
  targets: NutritionTargets,
): NutritionTargets {
  const left = (target: number | null, used: number) => (target === null ? null : target - used);
  return {
    kcal: left(targets.kcal, totals.kcal),
    protein: left(targets.protein, totals.protein),
    carbs: left(targets.carbs, totals.carbs),
    fat: left(targets.fat, totals.fat),
    fiber: left(targets.fiber, totals.fiber),
    waterMl: left(targets.waterMl, waterMl),
  };
}

// ── Meal planner ────────────────────────────────────────────────────────────

/** PLANNED is only a plan: it never counts as eaten until the owner confirms it. */
export const MEAL_STATUSES = ['PLANNED', 'EATEN', 'SKIPPED'] as const;
export type MealStatus = (typeof MEAL_STATUSES)[number];

/** Longest range the planner reads at once (a month view with leading and trailing days). */
export const MEAL_PLAN_MAX_DAYS = 42;

export interface PlannedRecipe {
  name: string;
  /** Servings the recipe makes. */
  servings: number;
  ingredients: Array<{
    name: string;
    /** Thousandths of the unit, or null for "to taste". */
    quantity: number | null;
    unit: string | null;
    /** Centavos for the whole recipe, or null. */
    estimatedCost: number | null;
  }>;
}

export interface AggregatedIngredient {
  name: string;
  unit: string | null;
  /** Thousandths of the unit; null when every use is "to taste". */
  quantity: number | null;
  /** Centavos; null when no use has a cost. */
  estimatedCost: number | null;
  recipes: string[];
}

/**
 * Ingredients for a set of planned meals, each recipe scaled to the planned servings
 * (thousandths) and merged by name and unit. Different units are kept apart, never converted.
 */
export function aggregateIngredients(
  meals: Array<{ recipe: PlannedRecipe; servings: number }>,
): AggregatedIngredient[] {
  const merged = new Map<string, AggregatedIngredient>();
  for (const { recipe, servings } of meals) {
    const from = recipe.servings * 1000;
    for (const i of recipe.ingredients) {
      const key = `${i.name.trim().toLowerCase()}|${i.unit ?? ''}`;
      const entry = merged.get(key) ?? {
        name: i.name.trim(),
        unit: i.unit,
        quantity: null,
        estimatedCost: null,
        recipes: [],
      };
      if (i.quantity !== null)
        entry.quantity = (entry.quantity ?? 0) + scaleInt(i.quantity, servings, from);
      if (i.estimatedCost !== null) {
        entry.estimatedCost =
          (entry.estimatedCost ?? 0) + scaleInt(i.estimatedCost, servings, from);
      }
      if (!entry.recipes.includes(recipe.name)) entry.recipes.push(recipe.name);
      merged.set(key, entry);
    }
  }
  return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ── Groceries and inventory ─────────────────────────────────────────────────

export const INVENTORY_LOCATIONS = ['PANTRY', 'FRIDGE', 'FREEZER', 'HOUSEHOLD'] as const;
export type InventoryLocation = (typeof INVENTORY_LOCATIONS)[number];
export const INVENTORY_LOCATION_LABELS: Record<InventoryLocation, string> = {
  PANTRY: 'Pantry',
  FRIDGE: 'Fridge',
  FREEZER: 'Freezer',
  HOUSEHOLD: 'Household supplies',
};

/** Why stock changed. Decreases: USED, COOKED, DISCARDED. Increases: ADDED, PURCHASED. */
export const STOCK_REASONS = [
  'USED',
  'COOKED',
  'DISCARDED',
  'ADDED',
  'PURCHASED',
  'ADJUSTED',
] as const;
export type StockReason = (typeof STOCK_REASONS)[number];
export const STOCK_REASON_LABELS: Record<StockReason, string> = {
  USED: 'Used',
  COOKED: 'Cooked with',
  DISCARDED: 'Thrown away',
  ADDED: 'Added',
  PURCHASED: 'Bought',
  ADJUSTED: 'Corrected',
};

/** Items expiring within this many days are flagged. */
export const EXPIRY_SOON_DAYS = 3;

export type ExpiryState = 'EXPIRED' | 'SOON' | null;

export function inventoryStatus(
  item: { quantity: number; lowStockAt: number | null; expiresOn: string | null },
  today: LocalDate,
): { lowStock: boolean; expiry: ExpiryState; daysToExpiry: number | null } {
  const daysToExpiry = item.expiresOn ? diffDays(today, item.expiresOn) : null;
  return {
    lowStock: item.lowStockAt !== null && item.quantity <= item.lowStockAt,
    expiry:
      daysToExpiry === null
        ? null
        : daysToExpiry < 0
          ? 'EXPIRED'
          : daysToExpiry <= EXPIRY_SOON_DAYS
            ? 'SOON'
            : null,
    daysToExpiry,
  };
}

/** Ingredients and stock match on the name (any case) and the same unit; units are never converted. */
export const stockKey = (name: string, unit: string | null) =>
  `${name.trim().toLowerCase()}|${unit ?? ''}`;

/** What to buy: each needed amount minus what's in stock with the same name and unit. */
export function subtractStock(
  needed: AggregatedIngredient[],
  stock: Array<{ name: string; unit: string | null; quantity: number }>,
): Array<AggregatedIngredient & { inStock: number }> {
  const have = new Map<string, number>();
  for (const s of stock)
    have.set(stockKey(s.name, s.unit), (have.get(stockKey(s.name, s.unit)) ?? 0) + s.quantity);
  const result: Array<AggregatedIngredient & { inStock: number }> = [];
  for (const n of needed) {
    const inStock = have.get(stockKey(n.name, n.unit)) ?? 0;
    if (n.quantity === null) {
      // "To taste": only worth buying when there's none at all.
      if (inStock === 0) result.push({ ...n, inStock });
      continue;
    }
    const short = n.quantity - inStock;
    if (short <= 0) continue;
    result.push({
      ...n,
      inStock,
      quantity: short,
      estimatedCost: n.estimatedCost === null ? null : scaleInt(n.estimatedCost, short, n.quantity),
    });
  }
  return result;
}
