/**
 * The Cooking Guide's deterministic parts: which saved recipes can be made from what is in
 * stock, food-safety reference figures, and the prompts for the optional AI ideas and photo
 * estimates (whose answers are validated in @sls/validation and always labelled as estimates).
 */
import type { InventoryItemDTO, RecipeDTO } from './api-types.js';
import {
  RECIPE_CATEGORY_SLUGS,
  UNITS,
  formatQuantity,
  parseQuantity,
  type RecipeDifficulty,
} from './kitchen.js';
import { parseMoney, toMoneyString } from './money.js';
import { sameFood } from './recommendations.js';

/** Treated as usually on hand; listed separately, never counted as missing. */
export const PANTRY_STAPLES = [
  'salt',
  'pepper',
  'black pepper',
  'water',
  'oil',
  'cooking oil',
  'vegetable oil',
  'sugar',
  'ice',
];

const isStaple = (name: string) =>
  PANTRY_STAPLES.some((s) => sameFood(s, name) && sameFood(name, s));

export interface CookMatchDTO {
  recipeId: string;
  name: string;
  category: string;
  difficulty: RecipeDifficulty;
  servings: number;
  totalMinutes: number;
  /** Share of the main ingredients in stock, 0–100. */
  coverage: number;
  have: string[];
  missing: string[];
  /** Staples and "to taste" ingredients, not counted. */
  optional: string[];
  /** In-stock items used by the recipe that expire within 3 days. */
  usesExpiring: string[];
  /** Sum of the recipe's ingredient cost estimates ÷ servings; null when none are entered. */
  estimatedCostPerServing: string | null;
}

export function matchRecipesToStock(
  recipes: RecipeDTO[],
  inventory: InventoryItemDTO[],
): CookMatchDTO[] {
  const stock = inventory.filter(
    (i) => i.location !== 'HOUSEHOLD' && i.expiry !== 'EXPIRED' && parseQuantity(i.quantity) > 0,
  );
  return recipes
    .map((r) => {
      const have: string[] = [];
      const missing: string[] = [];
      const optional: string[] = [];
      const usesExpiring = new Set<string>();
      for (const ing of r.ingredients) {
        if (ing.quantity === null || isStaple(ing.name)) {
          optional.push(ing.name);
          continue;
        }
        const match = stock.find((s) => sameFood(ing.name, s.name));
        if (match) {
          have.push(ing.name);
          if (match.daysToExpiry !== null && match.daysToExpiry <= 3) usesExpiring.add(match.name);
        } else missing.push(ing.name);
      }
      const main = have.length + missing.length;
      const costs = r.ingredients.filter((i) => i.estimatedCost !== null);
      const total = costs.reduce((s, i) => s + parseMoney(i.estimatedCost!), 0);
      return {
        recipeId: r.id,
        name: r.name,
        category: r.category,
        difficulty: r.difficulty,
        servings: r.servings,
        totalMinutes: r.prepMinutes + r.cookMinutes,
        coverage: main === 0 ? 100 : Math.round((have.length / main) * 100),
        have,
        missing,
        optional,
        usesExpiring: [...usesExpiring],
        estimatedCostPerServing: costs.length
          ? toMoneyString(Math.round(total / Math.max(1, r.servings)))
          : null,
      };
    })
    .sort(
      (a, b) =>
        b.coverage - a.coverage ||
        b.usesExpiring.length - a.usesExpiring.length ||
        a.missing.length - b.missing.length ||
        a.name.localeCompare(b.name),
    );
}

/** Stock items to offer to an AI as ingredients on hand (never household supplies). */
export function stockForCooking(inventory: InventoryItemDTO[]) {
  return inventory
    .filter(
      (i) => i.location !== 'HOUSEHOLD' && i.expiry !== 'EXPIRED' && parseQuantity(i.quantity) > 0,
    )
    .slice(0, 60)
    .map((i) => ({
      name: i.name,
      quantity: `${formatQuantity(parseQuantity(i.quantity))}${i.unit ? ` ${i.unit}` : ''}`,
      expiresInDays: i.daysToExpiry,
    }));
}

// ── Food safety reference (USDA / FoodSafety.gov figures) ──────────────────

export const FOOD_SAFETY_SOURCE = {
  name: 'Safe minimum internal temperatures, FoodSafety.gov (USDA FSIS)',
  url: 'https://www.foodsafety.gov/food-safety-charts/safe-minimum-internal-temperatures',
};

export const SAFE_TEMPERATURES: ReadonlyArray<{
  food: string;
  temperature: string;
  note?: string;
}> = [
  { food: 'Chicken and all poultry, including ground', temperature: '74 °C (165 °F)' },
  { food: 'Ground pork, beef and other ground meat', temperature: '71 °C (160 °F)' },
  {
    food: 'Pork, beef, goat and lamb steaks, chops and roasts',
    temperature: '63 °C (145 °F)',
    note: 'Rest 3 minutes before cutting.',
  },
  { food: 'Fish', temperature: '63 °C (145 °F)', note: 'Or until the flesh is opaque and flakes.' },
  {
    food: 'Eggs',
    temperature: 'Until yolk and white are firm',
    note: 'Egg dishes: 71 °C (160 °F).',
  },
  {
    food: 'Leftovers and reheated dishes (adobo, sinigang, tinola)',
    temperature: '74 °C (165 °F)',
    note: 'Soups and stews: bring back to a boil.',
  },
];

export const FOOD_SAFETY_TIPS: readonly string[] = [
  'Wash hands, boards and knives after handling raw meat, chicken or fish, and keep raw food away from cooked food.',
  'Do not leave cooked or perishable food out for more than 2 hours, or 1 hour on a hot day above 32 °C.',
  'Keep the fridge at 4 °C (40 °F) or colder and the freezer at −18 °C (0 °F).',
  'Thaw meat in the fridge, in cold water changed every 30 minutes, or in the microwave, never on the counter.',
  'Colour is not a reliable sign that meat is cooked; a food thermometer is.',
  'Turn pan handles inward, never leave hot oil unattended, and keep a lid nearby to smother a pan fire. Never pour water on burning oil.',
];

// ── Prompts for the optional AI features ───────────────────────────────────

export interface CookingIdeasRequest {
  ingredients: string[];
  useStock: boolean;
  servings: number;
  budgetPerServing: string | null;
  difficulty: RecipeDifficulty | null;
  dish: string | null;
}

export function cookingIdeasPrompt(
  req: CookingIdeasRequest,
  stock: ReturnType<typeof stockForCooking>,
): { system: string; user: string } {
  const system = [
    'You are a patient cooking teacher for a beginner who lives alone in the Philippines.',
    'Suggest up to 3 practical recipes, Filipino dishes welcome (adobo, sinigang, tinola,',
    'sinangag, tortang talong, ginisang gulay, tuna, egg and chicken dishes).',
    'Prefer ingredients the cook already has. Steps must be short, numbered in order, and say',
    'what to look for (colour, texture, sound). Give a timer in minutes for any step that waits.',
    'Include substitutions for hard-to-find ingredients and food-safety notes: cook chicken to',
    '74 °C, ground meat to 71 °C, pork and beef cuts to 63 °C with a 3-minute rest.',
    'Nutrition per serving and ingredient costs in Philippine pesos are rough estimates; say so',
    'by giving them as estimates, never as exact figures. Do not give medical or diet advice.',
    `Units must be one of: ${UNITS.join(', ')}, or null. Quantity is a decimal string or null`,
    `("to taste"). Category is one of: ${RECIPE_CATEGORY_SLUGS.join(', ')}.`,
    'Difficulty: BEGINNER, INTERMEDIATE or ADVANCED. Answer only with JSON:',
    '{"recipes":[{"name":"","description":"","category":"","difficulty":"","servings":1,',
    '"prepMinutes":0,"cookMinutes":0,"temperature":null,"equipment":[""],',
    '"ingredients":[{"name":"","quantity":"1","unit":"piece","note":null,"estimatedCost":"20.00"}],',
    '"steps":[{"text":"","timerMinutes":null}],"substitutions":[""],"safetyNotes":"",',
    '"nutritionEstimate":{"kcal":0,"protein":0,"carbs":0,"fat":0,"fiber":0}}],"note":""}',
  ].join(' ');
  const user = JSON.stringify({
    request: {
      dish: req.dish,
      ingredientsToUse: req.ingredients,
      servings: req.servings,
      budgetPerServingPesos: req.budgetPerServing,
      difficulty: req.difficulty,
    },
    inStock: req.useStock ? stock : [],
  });
  return { system, user };
}

export function foodPhotoPrompt(meal: string): string {
  return [
    `Look at this photo of a ${meal.toLowerCase()} and estimate what is on the plate.`,
    'List each food you can see with a portion in everyday words (for example "1 cup rice",',
    '"2 pieces chicken adobo") and estimated grams, calories and macros for that portion.',
    'Philippine dishes are likely. Be honest about uncertainty: set confidence to "low" when',
    'the food or portion is hard to judge, and explain in notes what you could not see',
    '(oil, sauce, hidden items). These are estimates only. If there is no food in the photo,',
    'return an empty items list and say so in notes. Answer only with JSON:',
    '{"items":[{"name":"","portion":"","grams":0,"kcal":0,"protein":0,"carbs":0,"fat":0,',
    '"fiber":0,"confidence":"low"}],"notes":""}',
  ].join(' ');
}
