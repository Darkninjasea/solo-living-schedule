import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RecipeDTO } from '@sls/shared';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const adobo = {
  name: 'Chicken adobo',
  description: 'Soy, vinegar and garlic braise.',
  category: 'main',
  difficulty: 'BEGINNER',
  servings: 4,
  prepMinutes: 10,
  cookMinutes: 40,
  equipment: ['Pot with lid', 'Knife'],
  safetyNotes: 'Cook chicken until the juices run clear.',
  nutrition: { kcal: 420, protein: 32.5, carbs: 6, fat: 28.2, fiber: 0.5 },
  nutritionSource: 'ESTIMATE',
  ingredients: [
    { name: 'Chicken thighs', quantity: '1', unit: 'kg', estimatedCost: '280' },
    { name: 'Soy sauce', quantity: '0.50', unit: 'cup', estimatedCost: '25.50' },
    { name: 'Garlic', quantity: '6', unit: 'clove', note: 'crushed' },
    { name: 'Salt', quantity: null, unit: null, note: 'to taste' },
  ],
  steps: [
    { text: 'Combine everything in the pot.' },
    { text: 'Simmer, covered.', timerMinutes: 30 },
  ],
};

describe('recipes', () => {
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

  it('stores a recipe with exact quantities, estimated costs and per-serving nutrition', async () => {
    const res = await client.post('/recipes', adobo);
    expect(res.status).toBe(201);
    const r = res.body.recipe as RecipeDTO;
    expect(r.ingredients.map((i) => i.quantity)).toEqual(['1', '0.5', '6', null]);
    expect(r.estimatedCost).toBe('305.50');
    expect(r.nutrition).toEqual({ kcal: 420, protein: 32.5, carbs: 6, fat: 28.2, fiber: 0.5 });
    expect(r.nutritionSource).toBe('ESTIMATE');
    expect(r.steps[1]).toMatchObject({ text: 'Simmer, covered.', timerMinutes: 30, position: 1 });
    expect(r.equipment).toEqual(['Pot with lid', 'Knife']);
  });

  it('validates recipes', async () => {
    const noSource = await client.post('/recipes', { ...adobo, nutritionSource: undefined });
    expect(noSource.status).toBe(400);
    expect(noSource.body.error.details[0].path).toBe('nutritionSource');
    expect((await client.post('/recipes', { ...adobo, ingredients: [] })).status).toBe(400);
    expect((await client.post('/recipes', { ...adobo, servings: 0 })).status).toBe(400);
    const badQty = await client.post('/recipes', {
      ...adobo,
      ingredients: [{ name: 'Rice', quantity: '1.2345' }],
    });
    expect(badQty.status).toBe(400);
  });

  it('searches by name, description or ingredient, and filters favorites', async () => {
    await client.post('/recipes', adobo);
    await client.post('/recipes', {
      ...adobo,
      name: 'Sinigang na baboy',
      description: 'Sour tamarind soup.',
      category: 'soup',
      favorite: true,
      ingredients: [{ name: 'Pork ribs', quantity: '0.5', unit: 'kg' }],
    });
    expect(
      (await client.get('/recipes?q=garlic')).body.items.map((r: RecipeDTO) => r.name),
    ).toEqual(['Chicken adobo']);
    expect((await client.get('/recipes?q=tamarind')).body.items).toHaveLength(1);
    expect(
      (await client.get('/recipes?favorite=true')).body.items.map((r: RecipeDTO) => r.name),
    ).toEqual(['Sinigang na baboy']);
    // Favorites first.
    expect((await client.get('/recipes')).body.items[0].name).toBe('Sinigang na baboy');
  });

  it('replaces ingredients and steps as a whole, and stays owner-scoped', async () => {
    const { recipe } = (await client.post('/recipes', adobo)).body;
    const patched = await client.patch(`/recipes/${recipe.id}`, {
      favorite: true,
      ingredients: [{ name: 'Tofu', quantity: '2', unit: 'pack' }],
    });
    expect(patched.status).toBe(200);
    expect(patched.body.recipe.ingredients.map((i: { name: string }) => i.name)).toEqual(['Tofu']);
    expect(patched.body.recipe.steps).toHaveLength(2);
    expect(patched.body.recipe.favorite).toBe(true);

    const other = await createOtherUser(h.prisma);
    const foreign = await h.prisma.recipe.create({
      data: { userId: other.id, name: 'Theirs', category: 'main', servings: 1, equipment: [] },
    });
    expect((await client.get(`/recipes/${foreign.id}`)).status).toBe(404);
    expect((await client.delete(`/recipes/${recipe.id}`)).status).toBe(204);
    expect(await h.prisma.recipeIngredient.count()).toBe(0);
  });
});
