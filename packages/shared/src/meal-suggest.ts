/**
 * V2 phase 5: nutrition assistance. Suggests a day of meals from the person's own recipes:
 * dishes that suit each meal, use what's in stock (and what expires soon), weren't eaten in the
 * last few days, and add up close to the person's own calorie and protein targets. Rule-based, so
 * it works without AI; nothing is planned until the person confirms.
 */
import type { InventoryItemDTO, RecipeDTO } from './api-types.js';
import { matchRecipesToStock } from './cooking.js';
import type { MealSlot } from './kitchen.js';
import type { LocalDate } from './local-date.js';
import { diffDays } from './local-date.js';

/** Which recipe categories suit which meal, best first. */
const SLOT_CATEGORIES: Record<MealSlot, readonly string[]> = {
  BREAKFAST: ['breakfast', 'rice-noodles', 'drink', 'snack'],
  LUNCH: ['main', 'soup', 'rice-noodles', 'vegetables'],
  DINNER: ['main', 'soup', 'vegetables', 'rice-noodles'],
  SNACK: ['snack', 'dessert', 'drink'],
};
/** Each meal's usual share of the day's calories. */
const SLOT_SHARE: Record<MealSlot, number> = {
  BREAKFAST: 0.25,
  LUNCH: 0.35,
  DINNER: 0.3,
  SNACK: 0.1,
};
const REPEAT_DAYS = 3;

export interface MealSuggestionItem {
  meal: MealSlot;
  recipeId: string;
  title: string;
  /** Servings to plan (for one person, or for two). */
  servings: number;
  /** For the planned servings, when the recipe has numbers */
  kcal: number | null;
  protein: number | null;
  nutritionSource: 'LABEL' | 'ESTIMATE' | null;
  reason: string;
}

export interface MealSuggestionsResponse {
  date: LocalDate;
  items: MealSuggestionItem[];
  /** Meals already planned that day (not suggested again) */
  alreadyPlanned: MealSlot[];
  /** Per person, for the suggested meals: the share one person eats */
  perPerson: { kcal: number; protein: number; hasUnknown: boolean };
  targets: { kcal: number | null; protein: number | null };
  note: string;
}

export function suggestMeals(input: {
  date: LocalDate;
  slots: readonly MealSlot[];
  recipes: readonly RecipeDTO[];
  stock: readonly InventoryItemDTO[];
  /** Recently planned or eaten recipe ids, with their dates */
  recent: ReadonlyArray<{ date: LocalDate; recipeId: string | null }>;
  alreadyPlanned: readonly MealSlot[];
  targets: { kcal: number | null; protein: number | null };
  /** People eating: 1, or 2 for a meal for both */
  people: number;
}): MealSuggestionsResponse {
  const { date, targets } = input;
  const people = Math.max(1, Math.min(2, input.people));
  const matches = new Map(
    matchRecipesToStock([...input.recipes], [...input.stock]).map((m) => [m.recipeId, m]),
  );
  const recentlyHad = new Set(
    input.recent
      .filter((r) => r.recipeId && Math.abs(diffDays(r.date, date)) < REPEAT_DAYS)
      .map((r) => r.recipeId!),
  );
  const used = new Set<string>();
  const items: MealSuggestionItem[] = [];
  const wanted = input.slots.filter((s) => !input.alreadyPlanned.includes(s));

  for (const slot of wanted) {
    const fits = SLOT_CATEGORIES[slot];
    const target = targets.kcal ? targets.kcal * SLOT_SHARE[slot] : null;
    let best: { recipe: RecipeDTO; score: number; why: string[] } | null = null;
    for (const recipe of input.recipes) {
      if (used.has(recipe.id)) continue;
      const rank = fits.indexOf(recipe.category);
      if (rank < 0) continue;
      const why: string[] = [];
      let score = 40 - rank * 8;
      const match = matches.get(recipe.id);
      if (match && input.stock.length > 0) {
        score += match.coverage * 0.4;
        if (match.coverage >= 80) why.push('you have what it needs');
        else if (match.coverage >= 50) why.push(`${match.coverage}% of it is in stock`);
        if (match.usesExpiring.length) {
          score += 15;
          why.push(`uses ${match.usesExpiring.slice(0, 2).join(' and ')} before it expires`);
        }
      }
      if (recentlyHad.has(recipe.id)) score -= 35;
      if (recipe.favorite) {
        score += 8;
        why.push('a favourite');
      }
      if (recipe.nutrition && target) {
        const off = Math.abs(recipe.nutrition.kcal - target) / target;
        score += Math.max(0, 20 - off * 40);
        if (off <= 0.25) why.push(`about right for ${slot === 'SNACK' ? 'a snack' : 'this meal'}`);
      } else if (!recipe.nutrition) {
        score -= 5;
      }
      if (
        targets.protein &&
        recipe.nutrition &&
        recipe.nutrition.protein >= targets.protein * SLOT_SHARE[slot]
      ) {
        score += 6;
        why.push('good protein');
      }
      // Ties go to the name, so the same data always gives the same plan.
      if (!best || score > best.score || (score === best.score && recipe.name < best.recipe.name)) {
        best = { recipe, score, why };
      }
    }
    if (!best) continue;
    used.add(best.recipe.id);
    const n = best.recipe.nutrition;
    items.push({
      meal: slot,
      recipeId: best.recipe.id,
      title: best.recipe.name,
      servings: people,
      kcal: n ? n.kcal * people : null,
      protein: n ? Math.round(n.protein * people * 10) / 10 : null,
      nutritionSource: n ? (best.recipe.nutritionSource ?? 'ESTIMATE') : null,
      reason: best.why.length ? capitalise(best.why.join(', ')) : 'Suits this meal',
    });
  }

  const perPerson = items.reduce(
    (acc, i) => ({
      kcal: acc.kcal + (i.kcal !== null ? Math.round(i.kcal / people) : 0),
      protein: Math.round((acc.protein + (i.protein !== null ? i.protein / people : 0)) * 10) / 10,
      hasUnknown: acc.hasUnknown || i.kcal === null,
    }),
    { kcal: 0, protein: 0, hasUnknown: false },
  );
  const note =
    input.recipes.length === 0
      ? 'Add a few recipes first: suggestions come from your own recipe library.'
      : items.length === 0
        ? wanted.length === 0
          ? 'Every meal that day is already planned.'
          : 'None of your recipes suit the meals still open that day. Recipes need a category such as Breakfast or Main dish.'
        : `Calories and protein are ${items.some((i) => i.nutritionSource === 'ESTIMATE') ? 'partly estimates' : 'from your recipes’ labels'}${perPerson.hasUnknown ? ', and some recipes have none' : ''}.`;
  return {
    date,
    items,
    alreadyPlanned: [...input.alreadyPlanned],
    perPerson,
    targets,
    note,
  };
}

const capitalise = (s: string) => (s ? `${s[0]!.toUpperCase()}${s.slice(1)}` : s);
