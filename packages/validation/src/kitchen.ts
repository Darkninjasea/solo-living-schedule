import { z } from 'zod';
import {
  FOOD_STATES,
  INVENTORY_LOCATIONS,
  MEAL_PLAN_MAX_DAYS,
  MEAL_SLOTS,
  diffDays,
  NUTRITION_SOURCES,
  RECIPE_CATEGORY_SLUGS,
  RECIPE_DIFFICULTIES,
  UNITS,
  formatQuantity,
  isQuantityString,
  parseQuantity,
} from '@sls/shared';
import { MEAL_FOR } from '@sls/shared';
import { amountSchema } from './finance.js';
import { localDateSchema } from './scheduling.js';

const text = (max: number, label: string) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const nullableText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional();

/** "1.5", "0.25", "3": up to 3 decimals, more than zero; normalised ("1.50" → "1.5"). */
export const quantitySchema = z
  .string({ message: 'Quantity is required' })
  .trim()
  .refine(isQuantityString, { message: 'Use a number like 2 or 0.25', abort: true })
  .refine((v) => parseQuantity(v) > 0, { message: 'Must be more than zero', abort: true })
  .transform((v) => (isQuantityString(v) ? formatQuantity(parseQuantity(v)) : v));

const grams = (label: string) =>
  z
    .number({ message: `${label} must be a number` })
    .min(0, `${label} can't be negative`)
    .max(2000, `${label} is too large`)
    .refine((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-6, `${label}: at most one decimal`);

export const nutritionSchema = z
  .object({
    kcal: z.number().int('Whole calories').min(0).max(20000),
    protein: grams('Protein'),
    carbs: grams('Carbohydrates'),
    fat: grams('Fat'),
    fiber: grams('Fiber'),
  })
  .strict();

const ingredientSchema = z
  .object({
    id: z.uuid().optional(),
    name: text(80, 'Ingredient'),
    quantity: quantitySchema.nullable().optional(),
    unit: z.enum(UNITS).nullable().optional(),
    note: nullableText(80, 'Note'),
    estimatedCost: amountSchema.nullable().optional(),
  })
  .strict();

const stepSchema = z
  .object({
    id: z.uuid().optional(),
    text: text(1000, 'Step'),
    timerMinutes: z.number().int().min(1, 'At least 1 minute').max(600).nullable().optional(),
  })
  .strict();

const recipeFields = {
  name: text(100, 'Name'),
  description: nullableText(1000, 'Description'),
  category: z.enum(RECIPE_CATEGORY_SLUGS, { message: 'Choose a category' }),
  difficulty: z.enum(RECIPE_DIFFICULTIES),
  servings: z.coerce.number().int('Whole servings').min(1, 'At least 1 serving').max(50),
  prepMinutes: z.coerce.number().int().min(0).max(1440),
  cookMinutes: z.coerce.number().int().min(0).max(1440),
  temperature: nullableText(40, 'Temperature'),
  equipment: z.array(text(60, 'Equipment')).max(20),
  safetyNotes: nullableText(1000, 'Safety notes'),
  favorite: z.boolean(),
  nutrition: nutritionSchema.nullable().optional(),
  nutritionSource: z.enum(NUTRITION_SOURCES).nullable().optional(),
  ingredients: z.array(ingredientSchema).min(1, 'Add at least one ingredient').max(60),
  steps: z.array(stepSchema).min(1, 'Add at least one step').max(60),
};

const sourceGivenWithNutrition = (r: { nutrition?: unknown; nutritionSource?: unknown }) =>
  !r.nutrition || Boolean(r.nutritionSource);

export const recipeInputSchema = z
  .object({
    ...recipeFields,
    difficulty: recipeFields.difficulty.default('BEGINNER'),
    prepMinutes: recipeFields.prepMinutes.default(0),
    cookMinutes: recipeFields.cookMinutes.default(0),
    equipment: recipeFields.equipment.default([]),
    favorite: recipeFields.favorite.default(false),
  })
  .strict()
  .refine(sourceGivenWithNutrition, {
    path: ['nutritionSource'],
    message: 'Say whether the nutrition is from a label or an estimate',
  });
export type RecipeInput = z.infer<typeof recipeInputSchema>;

export const recipePatchSchema = z
  .object({
    name: recipeFields.name.optional(),
    description: recipeFields.description,
    category: recipeFields.category.optional(),
    difficulty: recipeFields.difficulty.optional(),
    servings: recipeFields.servings.optional(),
    prepMinutes: recipeFields.prepMinutes.optional(),
    cookMinutes: recipeFields.cookMinutes.optional(),
    temperature: recipeFields.temperature,
    equipment: recipeFields.equipment.optional(),
    safetyNotes: recipeFields.safetyNotes,
    favorite: recipeFields.favorite.optional(),
    nutrition: recipeFields.nutrition,
    nutritionSource: recipeFields.nutritionSource,
    ingredients: recipeFields.ingredients.optional(),
    steps: recipeFields.steps.optional(),
  })
  .strict()
  .refine((r) => Object.keys(r).length > 0, 'Nothing to update')
  .refine(sourceGivenWithNutrition, {
    path: ['nutritionSource'],
    message: 'Say whether the nutrition is from a label or an estimate',
  });
export type RecipePatchInput = z.infer<typeof recipePatchSchema>;

export const recipeListQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  category: z.enum(RECIPE_CATEGORY_SLUGS).optional(),
  difficulty: z.enum(RECIPE_DIFFICULTIES).optional(),
  favorite: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});
export type RecipeListQuery = z.infer<typeof recipeListQuerySchema>;

// ── Nutrition tracker ───────────────────────────────────────────────────────

const foodFields = {
  name: text(100, 'Name'),
  brand: nullableText(80, 'Brand'),
  state: z.enum(FOOD_STATES, { message: 'Choose raw, cooked or packaged' }),
  servingLabel: text(80, 'Serving'),
  nutrition: nutritionSchema,
  source: z.enum(NUTRITION_SOURCES, { message: 'Say whether it is from a label or an estimate' }),
};

export const foodInputSchema = z.object(foodFields).strict();
export type FoodInput = z.infer<typeof foodInputSchema>;

export const foodPatchSchema = z
  .object({
    name: foodFields.name.optional(),
    brand: foodFields.brand,
    state: foodFields.state.optional(),
    servingLabel: foodFields.servingLabel.optional(),
    nutrition: foodFields.nutrition.optional(),
    source: foodFields.source.optional(),
  })
  .strict()
  .refine((f) => Object.keys(f).length > 0, 'Nothing to update');
export type FoodPatchInput = z.infer<typeof foodPatchSchema>;

const optionalTarget = (max: number) => z.number().min(0).max(max).nullable();

export const nutritionTargetsSchema = z
  .object({
    kcal: z.number().int().min(0).max(20000).nullable(),
    protein: optionalTarget(2000),
    carbs: optionalTarget(2000),
    fat: optionalTarget(2000),
    fiber: optionalTarget(2000),
    waterMl: z.number().int().min(0).max(20000).nullable(),
  })
  .strict();
export type NutritionTargetsInput = z.infer<typeof nutritionTargetsSchema>;

/** Servings with up to 3 decimals: "1", "0.5", "1.25". */
export const servingsSchema = quantitySchema;

export const foodLogInputSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('FOOD'),
      date: localDateSchema,
      meal: z.enum(MEAL_SLOTS),
      foodId: z.uuid({ message: 'Choose a food' }),
      servings: servingsSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('RECIPE'),
      date: localDateSchema,
      meal: z.enum(MEAL_SLOTS),
      recipeId: z.uuid({ message: 'Choose a recipe' }),
      servings: servingsSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('MANUAL'),
      date: localDateSchema,
      meal: z.enum(MEAL_SLOTS),
      name: text(100, 'Name'),
      state: z.enum(FOOD_STATES).nullable().optional(),
      servings: servingsSchema,
      nutrition: nutritionSchema,
      nutritionSource: z.enum(NUTRITION_SOURCES),
    })
    .strict(),
]);
export type FoodLogInput = z.infer<typeof foodLogInputSchema>;

export const waterLogInputSchema = z
  .object({
    date: localDateSchema,
    ml: z
      .number()
      .int('Whole millilitres')
      .min(1, 'At least 1 ml')
      .max(5000, 'At most 5,000 ml at once'),
  })
  .strict();
export type WaterLogInput = z.infer<typeof waterLogInputSchema>;

export const nutritionDayQuerySchema = z.object({
  date: localDateSchema.optional(),
});

export const foodListQuerySchema = z.object({ q: z.string().trim().max(80).optional() });

// ── Meal planner ────────────────────────────────────────────────────────────

export const mealPlanInputSchema = z
  .object({
    date: localDateSchema,
    meal: z.enum(MEAL_SLOTS, { message: 'Choose a meal' }),
    recipeId: z.uuid({ message: 'Choose a recipe' }).nullable().optional(),
    title: nullableText(100, 'Meal'),
    servings: quantitySchema,
    notes: nullableText(300, 'Notes'),
    forWhom: z.enum(MEAL_FOR, { message: 'Choose who it’s for' }).optional(),
  })
  .strict()
  .refine((p) => p.recipeId || p.title, {
    path: ['title'],
    message: 'Choose a recipe or describe the meal',
  });
export type MealPlanInput = z.infer<typeof mealPlanInputSchema>;

export const mealPlanPatchSchema = z
  .object({
    date: localDateSchema.optional(),
    meal: z.enum(MEAL_SLOTS).optional(),
    title: text(100, 'Meal').optional(),
    servings: quantitySchema.optional(),
    notes: nullableText(300, 'Notes'),
    forWhom: z.enum(MEAL_FOR, { message: 'Choose who it’s for' }).optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type MealPlanPatchInput = z.infer<typeof mealPlanPatchSchema>;

export const mealPlanRangeQuerySchema = z
  .object({ from: localDateSchema, to: localDateSchema })
  .refine((q) => diffDays(q.from, q.to) >= 0, {
    path: ['to'],
    message: 'End before start',
    abort: true,
  })
  .refine((q) => diffDays(q.from, q.to) < MEAL_PLAN_MAX_DAYS, {
    path: ['to'],
    message: `At most ${MEAL_PLAN_MAX_DAYS} days at once`,
  });
export type MealPlanRangeQuery = z.infer<typeof mealPlanRangeQuerySchema>;

/** Confirming a planned meal as eaten: how much was eaten, and whether to log its nutrition. */
export const mealEatenSchema = z
  .object({ servings: quantitySchema, logNutrition: z.boolean() })
  .strict();
export type MealEatenInput = z.infer<typeof mealEatenSchema>;

/**
 * V2: correcting a logged food by hand. New totals replace the logged numbers (and mark the entry
 * corrected); a new servings amount alone rescales them.
 */
export const foodLogPatchSchema = z
  .object({
    name: text(100, 'Name').optional(),
    meal: z.enum(MEAL_SLOTS).optional(),
    servings: servingsSchema.optional(),
    nutrition: nutritionSchema.optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type FoodLogPatchInput = z.infer<typeof foodLogPatchSchema>;

// ── Groceries and inventory ─────────────────────────────────────────────────

const unitSchema = z.enum(UNITS, { message: 'Choose a unit' }).nullable().optional();
const locationSchema = z.enum(INVENTORY_LOCATIONS, { message: 'Choose where it is kept' });
/** Zero or more, up to 3 decimals ("0" allowed, unlike quantitySchema). */
const stockSchema = z
  .string({ message: 'Quantity is required' })
  .trim()
  .refine(isQuantityString, { message: 'Use a number like 2 or 0.25', abort: true })
  .transform((v) => formatQuantity(parseQuantity(v)));

export const shoppingItemInputSchema = z
  .object({
    name: text(100, 'Item'),
    quantity: quantitySchema.nullable().optional(),
    unit: unitSchema,
    estimatedPrice: amountSchema.nullable().optional(),
    location: locationSchema.default('PANTRY'),
    note: nullableText(200, 'Note'),
  })
  .strict();
export type ShoppingItemInput = z.infer<typeof shoppingItemInputSchema>;

export const shoppingItemPatchSchema = z
  .object({
    name: text(100, 'Item').optional(),
    quantity: quantitySchema.nullable().optional(),
    unit: unitSchema,
    estimatedPrice: amountSchema.nullable().optional(),
    actualPrice: amountSchema.nullable().optional(),
    purchased: z.boolean().optional(),
    location: locationSchema.optional(),
    note: nullableText(200, 'Note'),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type ShoppingItemPatchInput = z.infer<typeof shoppingItemPatchSchema>;

export const shoppingListInputSchema = z
  .object({
    name: text(80, 'List name'),
    notes: nullableText(300, 'Notes'),
    items: z.array(shoppingItemInputSchema).max(200).default([]),
  })
  .strict();
export type ShoppingListInput = z.infer<typeof shoppingListInputSchema>;

export const shoppingListPatchSchema = z
  .object({ name: text(80, 'List name').optional(), notes: nullableText(300, 'Notes') })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type ShoppingListPatchInput = z.infer<typeof shoppingListPatchSchema>;

export const listFromPlanSchema = z
  .object({
    name: text(80, 'List name'),
    from: localDateSchema,
    to: localDateSchema,
    /** Leave out what's already in stock (same name and unit). */
    subtractStock: z.boolean().default(true),
  })
  .strict()
  .refine((q) => diffDays(q.from, q.to) >= 0, {
    path: ['to'],
    message: 'End before start',
    abort: true,
  })
  .refine((q) => diffDays(q.from, q.to) < MEAL_PLAN_MAX_DAYS, {
    path: ['to'],
    message: `At most ${MEAL_PLAN_MAX_DAYS} days at once`,
  });
export type ListFromPlanInput = z.infer<typeof listFromPlanSchema>;

/**
 * Confirming a purchase. Spending is only recorded when the owner asks, for the amount they
 * paid (normally the sum of actual prices, or the receipt total).
 */
export const completeListSchema = z
  .object({
    date: localDateSchema,
    recordExpense: z.boolean(),
    amount: amountSchema.nullable().optional(),
    paymentMethodId: z.uuid().nullable().optional(),
    addToInventory: z.boolean(),
  })
  .strict()
  .refine((c) => !c.recordExpense || Boolean(c.amount), {
    path: ['amount'],
    message: 'Enter what you paid',
  });
export type CompleteListInput = z.infer<typeof completeListSchema>;

export const inventoryItemInputSchema = z
  .object({
    name: text(100, 'Item'),
    location: locationSchema,
    quantity: stockSchema,
    unit: unitSchema,
    lowStockAt: stockSchema.nullable().optional(),
    expiresOn: localDateSchema.nullable().optional(),
    notes: nullableText(300, 'Notes'),
  })
  .strict();
export type InventoryItemInput = z.infer<typeof inventoryItemInputSchema>;

export const inventoryItemPatchSchema = z
  .object({
    name: text(100, 'Item').optional(),
    location: locationSchema.optional(),
    quantity: stockSchema.optional(),
    unit: unitSchema,
    lowStockAt: stockSchema.nullable().optional(),
    expiresOn: localDateSchema.nullable().optional(),
    notes: nullableText(300, 'Notes'),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type InventoryItemPatchInput = z.infer<typeof inventoryItemPatchSchema>;

export const inventoryAdjustSchema = z
  .object({
    reason: z.enum(['USED', 'DISCARDED', 'ADDED'], { message: 'Choose what happened' }),
    quantity: quantitySchema,
    date: localDateSchema,
    note: nullableText(200, 'Note'),
  })
  .strict();
export type InventoryAdjustInput = z.infer<typeof inventoryAdjustSchema>;

export const inventoryListQuerySchema = z.object({
  location: z.enum(INVENTORY_LOCATIONS).optional(),
  q: z.string().trim().max(80).optional(),
});
export type InventoryListQuery = z.infer<typeof inventoryListQuerySchema>;

export const useRecipeSchema = z
  .object({
    recipeId: z.uuid({ message: 'Choose a recipe' }),
    servings: quantitySchema,
    date: localDateSchema,
  })
  .strict();
export type UseRecipeInput = z.infer<typeof useRecipeSchema>;
