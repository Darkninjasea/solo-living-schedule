import { AppError } from '../../utils/errors.ts';
import { can, getAccess } from '../partner/access.ts';
import { MEAL_SLOTS, type PartnerPermission } from '@sls/shared';
import { z } from 'zod';
import { Router } from 'express';
import {
  foodInputSchema,
  foodListQuerySchema,
  foodLogInputSchema,
  foodPatchSchema,
  completeListSchema,
  idParamSchema,
  inventoryAdjustSchema,
  inventoryItemInputSchema,
  inventoryItemPatchSchema,
  inventoryListQuerySchema,
  listFromPlanSchema,
  shoppingItemInputSchema,
  shoppingItemPatchSchema,
  shoppingListInputSchema,
  shoppingListPatchSchema,
  useRecipeSchema,
  mealEatenSchema,
  mealPlanInputSchema,
  mealPlanPatchSchema,
  mealPlanRangeQuerySchema,
  nutritionDayQuerySchema,
  nutritionTargetsSchema,
  recipeInputSchema,
  recipeListQuerySchema,
  recipePatchSchema,
  waterLogInputSchema,
  foodLogPatchSchema,
  localDateSchema,
} from '@sls/validation';
import { getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';

type Req = Parameters<typeof getAuth>[0];
// V2: the owner whose records this request works on (themselves, or the owner a partner helps).
const userId = (req: Req) => getAccess(req).ownerId;
/** V2: a step that reaches into another module needs that module's permission too. */
const alsoNeeds = (req: Req, permission: PartnerPermission, what: string) => {
  if (!can(req, permission)) {
    throw AppError.forbidden(
      `${getAccess(req).ownerName} hasn't given your account permission to ${what}.`,
    );
  }
};

/** /recipes: the recipe library. */
export function createRecipesRouter(services: Services): Router {
  const router = Router();
  router.get('/', async (req, res) => {
    res.json({
      items: await services.recipes.list(userId(req), parseWith(recipeListQuerySchema, req.query)),
    });
  });
  router.post('/', async (req, res) => {
    const recipe = await services.recipes.create(
      userId(req),
      parseWith(recipeInputSchema, req.body),
    );
    res.status(201).json({ recipe });
  });
  router.get('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ recipe: await services.recipes.get(userId(req), id) });
  });
  router.patch('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({
      recipe: await services.recipes.update(
        userId(req),
        id,
        parseWith(recipePatchSchema, req.body),
      ),
    });
  });
  router.delete('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await services.recipes.remove(userId(req), id);
    res.status(204).end();
  });
  return router;
}

/** /nutrition: foods, targets, daily log, water and the weekly report. */
export function createNutritionRouter(services: Services): Router {
  const router = Router();
  const n = services.nutrition;
  router.get('/foods', async (req, res) => {
    res.json({
      items: await n.listFoods(userId(req), parseWith(foodListQuerySchema, req.query).q),
    });
  });
  router.post('/foods', async (req, res) => {
    res
      .status(201)
      .json({ food: await n.createFood(userId(req), parseWith(foodInputSchema, req.body)) });
  });
  router.patch('/foods/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ food: await n.updateFood(userId(req), id, parseWith(foodPatchSchema, req.body)) });
  });
  router.delete('/foods/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await n.removeFood(userId(req), id);
    res.status(204).end();
  });
  router.get('/targets', async (req, res) => {
    res.json({ targets: await n.getTargets(userId(req)) });
  });
  router.put('/targets', async (req, res) => {
    res.json({
      targets: await n.setTargets(userId(req), parseWith(nutritionTargetsSchema, req.body)),
    });
  });
  router.get('/day', async (req, res) => {
    const { date } = parseWith(nutritionDayQuerySchema, req.query);
    res.json(await n.day(userId(req), date));
  });
  router.get('/week', async (req, res) => {
    const { date } = parseWith(nutritionDayQuerySchema, req.query);
    const settings = await services.settings.getSettings(getAuth(req).user.id);
    const day = date ?? (await n.day(userId(req))).date;
    res.json(await n.week(userId(req), day, settings.settings.weekStartsOn));
  });
  router.post('/logs', async (req, res) => {
    res
      .status(201)
      .json({ entry: await n.addLog(userId(req), parseWith(foodLogInputSchema, req.body)) });
  });
  router.patch('/logs/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({
      entry: await n.updateLog(userId(req), id, parseWith(foodLogPatchSchema, req.body)),
    });
  });
  router.delete('/logs/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await n.removeLog(userId(req), id);
    res.status(204).end();
  });
  router.post('/water', async (req, res) => {
    res
      .status(201)
      .json({ water: await n.addWater(userId(req), parseWith(waterLogInputSchema, req.body)) });
  });
  router.delete('/water/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await n.removeWater(userId(req), id);
    res.status(204).end();
  });
  return router;
}

/** /meal-plans: the meal planner. A plan only becomes a meal when the owner confirms it. */
const mealSuggestQuerySchema = z.object({
  date: localDateSchema,
  people: z.coerce.number().int().min(1).max(2).default(1),
  slots: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',') : undefined))
    .pipe(z.array(z.enum(MEAL_SLOTS)).optional()),
});

export function createMealPlansRouter(services: Services): Router {
  const router = Router();
  const plans = services.mealPlans;
  router.get('/', async (req, res) => {
    res.json(await plans.range(userId(req), parseWith(mealPlanRangeQuerySchema, req.query)));
  });
  router.get('/groceries', async (req, res) => {
    res.json(await plans.groceries(userId(req), parseWith(mealPlanRangeQuerySchema, req.query)));
  });
  // V2: a day of meals suggested from the recipes; planning them is a separate, confirmed step.
  router.get('/suggest', async (req, res) => {
    const q = parseWith(mealSuggestQuerySchema, req.query);
    res.json(
      await services.planning.suggestMeals(userId(req), q.date, {
        people: q.people,
        slots: q.slots,
        includeStock: can(req, 'groceries.manage'),
      }),
    );
  });
  router.post('/', async (req, res) => {
    res
      .status(201)
      .json({ plan: await plans.create(userId(req), parseWith(mealPlanInputSchema, req.body)) });
  });
  router.patch('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({
      plan: await plans.update(userId(req), id, parseWith(mealPlanPatchSchema, req.body)),
    });
  });
  router.delete('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await plans.remove(userId(req), id);
    res.status(204).end();
  });
  router.post('/:id/eaten', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const input = parseWith(mealEatenSchema, req.body);
    // V2: each person's portion goes to their own nutrition record, so no extra permission.
    res.json(await plans.markEaten(userId(req), id, input));
  });
  router.post('/:id/skip', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ plan: await plans.markSkipped(userId(req), id) });
  });
  router.post('/:id/undo', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ plan: await plans.undo(userId(req), id) });
  });
  return router;
}

/** /groceries: shopping lists. Estimated prices never count as spending. */
export function createGroceriesRouter(services: Services): Router {
  const router = Router();
  const g = services.groceries;
  router.get('/lists', async (req, res) => {
    res.json({ items: await g.lists(userId(req)) });
  });
  router.post('/lists', async (req, res) => {
    res
      .status(201)
      .json(await g.createList(userId(req), parseWith(shoppingListInputSchema, req.body)));
  });
  router.post('/lists/from-plan', async (req, res) => {
    alsoNeeds(req, 'meals.manage', 'read the meal plan');
    res
      .status(201)
      .json(await g.listFromPlan(userId(req), parseWith(listFromPlanSchema, req.body)));
  });
  router.get('/lists/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(await g.detail(userId(req), id));
  });
  router.patch('/lists/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(await g.updateList(userId(req), id, parseWith(shoppingListPatchSchema, req.body)));
  });
  router.delete('/lists/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await g.removeList(userId(req), id);
    res.status(204).end();
  });
  router.post('/lists/:id/items', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.status(201).json({
      item: await g.addItem(userId(req), id, parseWith(shoppingItemInputSchema, req.body)),
    });
  });
  router.post('/lists/:id/complete', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const input = parseWith(completeListSchema, req.body);
    if (input.recordExpense) alsoNeeds(req, 'finance.manage', 'record expenses');
    res.json(await g.complete(userId(req), id, input));
  });
  router.patch('/items/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({
      item: await g.updateItem(userId(req), id, parseWith(shoppingItemPatchSchema, req.body)),
    });
  });
  router.delete('/items/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await g.removeItem(userId(req), id);
    res.status(204).end();
  });
  return router;
}

/** /inventory: pantry, fridge, freezer and household stock, with its usage history. */
export function createInventoryRouter(services: Services): Router {
  const router = Router();
  const g = services.groceries;
  router.get('/', async (req, res) => {
    res.json(await g.inventory(userId(req), parseWith(inventoryListQuerySchema, req.query)));
  });
  router.post('/', async (req, res) => {
    res.status(201).json({
      item: await g.createStock(userId(req), parseWith(inventoryItemInputSchema, req.body)),
    });
  });
  router.post('/use-recipe', async (req, res) => {
    res.json(await g.useRecipe(userId(req), parseWith(useRecipeSchema, req.body)));
  });
  router.patch('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({
      item: await g.updateStock(userId(req), id, parseWith(inventoryItemPatchSchema, req.body)),
    });
  });
  router.delete('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await g.removeStock(userId(req), id);
    res.status(204).end();
  });
  router.post('/:id/adjust', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ item: await g.adjust(userId(req), id, parseWith(inventoryAdjustSchema, req.body)) });
  });
  router.get('/:id/usage', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ items: await g.usage(userId(req), id) });
  });
  return router;
}
