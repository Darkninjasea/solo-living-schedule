import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FoodDTO, NutritionDayResponse, NutritionWeekResponse } from '@sls/shared';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const DAY = '2026-12-15';

const rice = {
  name: 'White rice',
  brand: null,
  state: 'COOKED',
  servingLabel: '1 cup (158 g)',
  nutrition: { kcal: 205, protein: 4.3, carbs: 44.5, fat: 0.4, fiber: 0.6 },
  source: 'LABEL',
};

describe('nutrition', () => {
  let h: TestHarness;
  let client: ApiClient;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    client = new ApiClient(h.app);
    await setupOwner(client);
  });
  afterAll(() => h.close());

  it('keeps raw, cooked and packaged foods as separate records', async () => {
    const cooked = await client.post('/nutrition/foods', rice);
    expect(cooked.status).toBe(201);
    const raw = await client.post('/nutrition/foods', {
      ...rice,
      state: 'RAW',
      servingLabel: '1/4 cup dry (45 g)',
      nutrition: { kcal: 160, protein: 3, carbs: 36, fat: 0, fiber: 0.5 },
    });
    expect(raw.status).toBe(201);
    const items = (await client.get('/nutrition/foods?q=rice')).body.items as FoodDTO[];
    expect(items.map((f) => f.state).sort()).toEqual(['COOKED', 'RAW']);
    expect(cooked.body.food.nutrition).toEqual(rice.nutrition);

    const bad = await client.post('/nutrition/foods', { ...rice, source: undefined });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('source');
  });

  it('logs a snapshot that does not change when the food is edited or deleted', async () => {
    const { food } = (await client.post('/nutrition/foods', rice)).body;
    const log = await client.post('/nutrition/logs', {
      kind: 'FOOD',
      date: DAY,
      meal: 'LUNCH',
      foodId: food.id,
      servings: '1.5',
    });
    expect(log.status).toBe(201);
    // 205 × 1.5 = 307.5 → 308; 4.3 × 1.5 = 6.45 → 6.5
    expect(log.body.entry.nutrition).toEqual({
      kcal: 308,
      protein: 6.5,
      carbs: 66.8,
      fat: 0.6,
      fiber: 0.9,
    });
    expect(log.body.entry).toMatchObject({ name: 'White rice', state: 'COOKED', servings: '1.5' });

    await client.patch(`/nutrition/foods/${food.id}`, {
      name: 'Rice (changed)',
      nutrition: { kcal: 999, protein: 1, carbs: 1, fat: 1, fiber: 1 },
    });
    await client.delete(`/nutrition/foods/${food.id}`);
    const day = (await client.get(`/nutrition/day?date=${DAY}`)).body as NutritionDayResponse;
    expect(day.entries).toHaveLength(1);
    expect(day.entries[0]).toMatchObject({ name: 'White rice', nutrition: { kcal: 308 } });
  });

  it('logs recipes per serving and refuses recipes without nutrition', async () => {
    const recipe = await client.post('/recipes', {
      name: 'Chicken adobo',
      category: 'main',
      servings: 4,
      nutrition: { kcal: 420, protein: 32.5, carbs: 6, fat: 28.2, fiber: 0.5 },
      nutritionSource: 'ESTIMATE',
      ingredients: [{ name: 'Chicken', quantity: '1', unit: 'kg' }],
      steps: [{ text: 'Cook.' }],
    });
    const log = await client.post('/nutrition/logs', {
      kind: 'RECIPE',
      date: DAY,
      meal: 'DINNER',
      recipeId: recipe.body.recipe.id,
      servings: '1',
    });
    expect(log.status).toBe(201);
    expect(log.body.entry).toMatchObject({
      kind: 'RECIPE',
      nutritionSource: 'ESTIMATE',
      nutrition: { kcal: 420 },
    });

    const plain = await client.post('/recipes', {
      name: 'Plain',
      category: 'main',
      servings: 1,
      ingredients: [{ name: 'Egg' }],
      steps: [{ text: 'Boil.' }],
    });
    const refused = await client.post('/nutrition/logs', {
      kind: 'RECIPE',
      date: DAY,
      meal: 'DINNER',
      recipeId: plain.body.recipe.id,
      servings: '1',
    });
    expect(refused.status).toBe(400);
  });

  it('adds up the day against targets, with water and remaining amounts', async () => {
    const targets = await client.put('/nutrition/targets', {
      kcal: 2000,
      protein: 80,
      carbs: null,
      fat: 65,
      fiber: 25,
      waterMl: 2000,
    });
    expect(targets.status).toBe(200);
    expect(targets.body.targets).toEqual({
      kcal: 2000,
      protein: 80,
      carbs: null,
      fat: 65,
      fiber: 25,
      waterMl: 2000,
    });

    await client.post('/nutrition/logs', {
      kind: 'MANUAL',
      date: DAY,
      meal: 'BREAKFAST',
      name: 'Pandesal',
      state: 'PACKAGED',
      servings: '2',
      nutrition: { kcal: 120, protein: 3.5, carbs: 22, fat: 2, fiber: 1 },
      nutritionSource: 'ESTIMATE',
    });
    await client.post('/nutrition/water', { date: DAY, ml: 500 });
    await client.post('/nutrition/water', { date: DAY, ml: 250 });
    // A different day is not counted.
    await client.post('/nutrition/water', { date: '2026-12-16', ml: 999 });

    const day = (await client.get(`/nutrition/day?date=${DAY}`)).body as NutritionDayResponse;
    expect(day.totals).toEqual({ kcal: 240, protein: 7, carbs: 44, fat: 4, fiber: 2 });
    expect(day.waterMl).toBe(750);
    expect(day.remaining).toEqual({
      kcal: 1760,
      protein: 73,
      carbs: null,
      fat: 61,
      fiber: 23,
      waterMl: 1250,
    });
    expect(day.includesEstimates).toBe(true);

    expect((await client.post('/nutrition/water', { date: DAY, ml: 0 })).status).toBe(400);
    expect((await client.post('/nutrition/water', { date: '2026-02-30', ml: 100 })).status).toBe(
      400,
    );
  });

  it('builds a weekly report that averages only the days with entries', async () => {
    const manual = (date: string, kcal: number) =>
      client.post('/nutrition/logs', {
        kind: 'MANUAL',
        date,
        meal: 'LUNCH',
        name: 'Meal',
        servings: '1',
        nutrition: { kcal, protein: 10, carbs: 10, fat: 10, fiber: 1 },
        nutritionSource: 'LABEL',
      });
    await manual('2026-12-14', 1800); // Monday
    await manual('2026-12-16', 2100);
    await manual('2026-12-16', 100);
    const week = (await client.get(`/nutrition/week?date=${DAY}`)).body as NutritionWeekResponse;
    expect(week.days).toHaveLength(7);
    expect(week.daysLogged).toBe(2);
    expect(week.averages.kcal).toBe(2000);
    expect(week.days.find((d) => d.date === '2026-12-16')?.totals.kcal).toBe(2200);
  });

  it('keeps foods and entries owner-scoped and deletable', async () => {
    const other = await createOtherUser(h.prisma);
    const theirs = await h.prisma.food.create({
      data: {
        userId: other.id,
        name: 'Theirs',
        state: 'RAW',
        servingLabel: '1',
        kcal: 1,
        proteinTenths: 0,
        carbsTenths: 0,
        fatTenths: 0,
        fiberTenths: 0,
        source: 'LABEL',
      },
    });
    const foreign = await client.post('/nutrition/logs', {
      kind: 'FOOD',
      date: DAY,
      meal: 'LUNCH',
      foodId: theirs.id,
      servings: '1',
    });
    expect(foreign.status).toBe(404);
    expect((await client.delete(`/nutrition/foods/${theirs.id}`)).status).toBe(404);
    expect((await client.get('/nutrition/foods')).body.items).toHaveLength(0);

    const { water } = (await client.post('/nutrition/water', { date: DAY, ml: 300 })).body;
    expect((await client.delete(`/nutrition/water/${water.id}`)).status).toBe(204);
    expect((await client.delete(`/nutrition/water/${water.id}`)).status).toBe(404);
  });
});
