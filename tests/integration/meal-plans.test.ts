import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  MealPlanDTO,
  MealPlanRangeResponse,
  NutritionDayResponse,
  PlannedGroceriesResponse,
} from '@sls/shared';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const MON = '2026-12-14';
const TUE = '2026-12-15';

const adobo = {
  name: 'Chicken adobo',
  category: 'main',
  servings: 4,
  nutrition: { kcal: 420, protein: 32.5, carbs: 6, fat: 28.2, fiber: 0.5 },
  nutritionSource: 'ESTIMATE',
  ingredients: [
    { name: 'Chicken thighs', quantity: '1', unit: 'kg', estimatedCost: '280' },
    { name: 'Garlic', quantity: '6', unit: 'clove', estimatedCost: '12' },
    { name: 'Salt', quantity: null, unit: null },
  ],
  steps: [{ text: 'Cook.' }],
};
const sinangag = {
  name: 'Sinangag',
  category: 'rice-noodles',
  servings: 2,
  ingredients: [
    { name: 'Cooked rice', quantity: '3', unit: 'cup', estimatedCost: '30' },
    { name: 'garlic', quantity: '4', unit: 'clove', estimatedCost: '8' },
  ],
  steps: [{ text: 'Fry.' }],
};

describe('meal planner', () => {
  let h: TestHarness;
  let client: ApiClient;
  let adoboId: string;
  let riceId: string;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    client = new ApiClient(h.app);
    await setupOwner(client);
    adoboId = (await client.post('/recipes', adobo)).body.recipe.id;
    riceId = (await client.post('/recipes', sinangag)).body.recipe.id;
  });
  afterAll(() => h.close());

  const plan = (body: Record<string, unknown>) => client.post('/meal-plans', body);

  it('plans recipes and free-text meals with estimated cost and nutrition for the servings', async () => {
    const res = await plan({ date: TUE, meal: 'DINNER', recipeId: adoboId, servings: '2' });
    expect(res.status).toBe(201);
    const p = res.body.plan as MealPlanDTO;
    expect(p).toMatchObject({ title: 'Chicken adobo', servings: '2', status: 'PLANNED' });
    // ₱292 for 4 servings → ₱146 for 2
    expect(p.estimatedCost).toBe('146.00');
    expect(p.nutrition).toEqual({ kcal: 840, protein: 65, carbs: 12, fat: 56.4, fiber: 1 });
    expect(p.nutritionSource).toBe('ESTIMATE');

    const text = await plan({
      date: TUE,
      meal: 'BREAKFAST',
      title: 'Pandesal and coffee',
      servings: '1',
    });
    expect(text.body.plan).toMatchObject({ recipeId: null, nutrition: null, estimatedCost: null });

    expect((await plan({ date: TUE, meal: 'LUNCH', servings: '1' })).status).toBe(400);
    expect((await plan({ date: TUE, meal: 'LUNCH', title: 'x', servings: '0' })).status).toBe(400);

    const range = (await client.get(`/meal-plans?from=${MON}&to=${TUE}`))
      .body as MealPlanRangeResponse;
    expect(range.items.map((i) => i.meal)).toEqual(['BREAKFAST', 'DINNER']);
    expect(range.days).toHaveLength(2);
    const tue = range.days[1]!;
    expect(tue).toMatchObject({ date: TUE, meals: 2, estimatedCost: '146.00', incomplete: true });
    expect(tue.nutrition.kcal).toBe(840);
    expect(range.days[0]).toMatchObject({ meals: 0, estimatedCost: '0.00', incomplete: false });

    expect((await client.get(`/meal-plans?from=${TUE}&to=${MON}`)).status).toBe(400);
    expect((await client.get(`/meal-plans?from=2026-12-01&to=2027-01-31`)).status).toBe(400);
  });

  it('never counts a plan as eaten until it is confirmed, and logs a snapshot only then', async () => {
    const { plan: p } = (
      await plan({ date: TUE, meal: 'DINNER', recipeId: adoboId, servings: '2' })
    ).body;
    let day = (await client.get(`/nutrition/day?date=${TUE}`)).body as NutritionDayResponse;
    expect(day.entries).toHaveLength(0);

    const eaten = await client.post(`/meal-plans/${p.id}/eaten`, {
      servings: '1.5',
      logNutrition: true,
    });
    expect(eaten.status).toBe(200);
    expect(eaten.body.plan).toMatchObject({ status: 'EATEN', servings: '1.5' });
    expect(eaten.body.entry).toMatchObject({
      kind: 'MEAL_PLAN',
      sourceId: p.id,
      nutrition: { kcal: 630 },
    });
    expect(eaten.body.plan.foodLogId).toBe(eaten.body.entry.id);

    // Once only.
    const again = await client.post(`/meal-plans/${p.id}/eaten`, {
      servings: '1',
      logNutrition: true,
    });
    expect(again.status).toBe(409);
    day = (await client.get(`/nutrition/day?date=${TUE}`)).body;
    expect(day.entries).toHaveLength(1);

    // A marked meal can't be edited until undone; undo removes the entry it made.
    expect((await client.patch(`/meal-plans/${p.id}`, { servings: '3' })).status).toBe(409);
    const undone = await client.post(`/meal-plans/${p.id}/undo`, {});
    expect(undone.body.plan).toMatchObject({ status: 'PLANNED', foodLogId: null });
    day = (await client.get(`/nutrition/day?date=${TUE}`)).body;
    expect(day.entries).toHaveLength(0);
  });

  it('marks meals eaten without logging, refuses logging with no numbers, and skips', async () => {
    const free = (
      await plan({ date: TUE, meal: 'LUNCH', title: 'Carinderia lunch', servings: '1' })
    ).body.plan;
    const refused = await client.post(`/meal-plans/${free.id}/eaten`, {
      servings: '1',
      logNutrition: true,
    });
    expect(refused.status).toBe(400);
    expect(refused.body.error.details[0].path).toBe('logNutrition');
    const ok = await client.post(`/meal-plans/${free.id}/eaten`, {
      servings: '1',
      logNutrition: false,
    });
    expect(ok.body).toMatchObject({ plan: { status: 'EATEN', foodLogId: null }, entry: null });

    const dinner = (await plan({ date: TUE, meal: 'DINNER', recipeId: adoboId, servings: '1' }))
      .body.plan;
    const skipped = await client.post(`/meal-plans/${dinner.id}/skip`, {});
    expect(skipped.body.plan.status).toBe('SKIPPED');
    const range = (await client.get(`/meal-plans?from=${TUE}&to=${TUE}`))
      .body as MealPlanRangeResponse;
    // Skipped meals are left out of the day's planned totals.
    expect(range.days[0]).toMatchObject({ meals: 1, estimatedCost: '0.00' });
  });

  it('builds a grocery list from planned recipe meals, scaled and merged by name and unit', async () => {
    await plan({ date: MON, meal: 'DINNER', recipeId: adoboId, servings: '2' });
    await plan({ date: TUE, meal: 'BREAKFAST', recipeId: riceId, servings: '1' });
    await plan({ date: TUE, meal: 'LUNCH', title: 'Leftovers', servings: '1' });
    const eaten = (await plan({ date: TUE, meal: 'DINNER', recipeId: adoboId, servings: '4' })).body
      .plan;
    await client.post(`/meal-plans/${eaten.id}/eaten`, { servings: '4', logNutrition: false });

    const g = (await client.get(`/meal-plans/groceries?from=${MON}&to=${TUE}`))
      .body as PlannedGroceriesResponse;
    expect(g.recipeMeals).toBe(2);
    expect(g.otherMeals).toBe(1);
    expect(g.items).toEqual([
      {
        name: 'Chicken thighs',
        unit: 'kg',
        quantity: '0.5',
        estimatedCost: '140.00',
        recipes: ['Chicken adobo'],
      },
      {
        name: 'Cooked rice',
        unit: 'cup',
        quantity: '1.5',
        estimatedCost: '15.00',
        recipes: ['Sinangag'],
      },
      // 6 × 2/4 = 3 cloves + 4 × 1/2 = 2 cloves; "Garlic" and "garlic" merge
      {
        name: 'Garlic',
        unit: 'clove',
        quantity: '5',
        estimatedCost: '10.00',
        recipes: ['Chicken adobo', 'Sinangag'],
      },
      { name: 'Salt', unit: null, quantity: null, estimatedCost: null, recipes: ['Chicken adobo'] },
    ]);
    expect(g.estimatedCost).toBe('165.00');
  });

  it('keeps the plan when its recipe is deleted, and stays owner-scoped', async () => {
    const p = (await plan({ date: TUE, meal: 'DINNER', recipeId: adoboId, servings: '1' })).body
      .plan;
    await client.delete(`/recipes/${adoboId}`);
    const range = (await client.get(`/meal-plans?from=${TUE}&to=${TUE}`))
      .body as MealPlanRangeResponse;
    expect(range.items[0]).toMatchObject({
      id: p.id,
      title: 'Chicken adobo',
      recipeId: null,
      nutrition: null,
    });

    const other = await createOtherUser(h.prisma);
    const theirs = await h.prisma.recipe.create({
      data: { userId: other.id, name: 'Theirs', category: 'main', servings: 1, equipment: [] },
    });
    const foreign = await plan({ date: TUE, meal: 'LUNCH', recipeId: theirs.id, servings: '1' });
    expect(foreign.status).toBe(400);
    expect((await client.delete(`/meal-plans/${p.id}`)).status).toBe(204);
    expect((await client.delete(`/meal-plans/${p.id}`)).status).toBe(404);
  });
});
