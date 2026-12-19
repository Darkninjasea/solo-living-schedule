import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  startOfWeek,
  todayLocal,
  type FoodLogDTO,
  type MealPlanDTO,
  type MealPlanRangeResponse,
  type WellnessWeekResponse,
} from '@sls/shared';
import {
  ApiClient,
  createHarness,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const today = todayLocal();
const PARTNER = { displayName: 'Bea', password: 'a different long passphrase' };
const tokenOf = (link: string) => link.slice(link.indexOf('#') + 1);
const adobo = {
  name: 'Chicken adobo',
  category: 'main',
  servings: 4,
  nutrition: { kcal: 400, protein: 30, carbs: 6, fat: 28, fiber: 0.5 },
  nutritionSource: 'LABEL',
  ingredients: [{ name: 'Chicken thighs', quantity: '1', unit: 'kg' }],
  steps: [{ text: 'Cook.' }],
};

describe('V2 personal management: shared meals, food corrections and wellness', () => {
  let h: TestHarness;
  let owner: ApiClient;
  let partner: ApiClient;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    owner = new ApiClient(h.app);
    await setupOwner(owner);
  });
  afterAll(() => h.close());

  const connect = async (permissions: Record<string, boolean> = {}) => {
    const inv = await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    partner = new ApiClient(h.app, 'workspace');
    await partner.post('/auth/accept-invitation', { token: tokenOf(inv.body.link), ...PARTNER });
    await owner.patch('/workspace/permissions', {
      permissions: { 'meals.manage': true, ...permissions },
    });
  };
  const plan = async (body: Record<string, unknown>) => {
    const recipe = (await owner.post('/recipes', adobo)).body.recipe;
    const res = await owner.post('/meal-plans', {
      date: today,
      meal: 'DINNER',
      recipeId: recipe.id,
      servings: '2',
      ...body,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.plan as MealPlanDTO;
  };
  const day = async (client: ApiClient) =>
    (await client.get(`/nutrition/day?date=${today}`)).body.entries as FoodLogDTO[];

  it('plans a meal for two; each person logs their own portion against their own targets', async () => {
    // Alone, a meal is only the owner's.
    const solo = await owner.post('/meal-plans', {
      date: today,
      meal: 'LUNCH',
      title: 'Leftovers',
      servings: '1',
      forWhom: 'BOTH',
    });
    expect(solo.status).toBe(400);

    await connect();
    await owner.put('/nutrition/targets', {
      kcal: 2200,
      protein: 120,
      carbs: null,
      fat: null,
      fiber: null,
      waterMl: 2500,
    });
    await partner.inSpace('personal').put('/nutrition/targets', {
      kcal: 1700,
      protein: 80,
      carbs: null,
      fat: null,
      fiber: null,
      waterMl: 2000,
    });
    const dinner = await plan({});
    expect(dinner.forWhom).toBe('BOTH');
    expect(dinner.eaters.map((e) => [e.displayName, e.plannedServings, e.isMe])).toEqual([
      ['Ana Reyes', '1', true],
      ['Bea', '1', false],
    ]);

    // Each sees their own planned share against their own targets only.
    const range = `/meal-plans?from=${today}&to=${today}`;
    const ownerView = (await owner.get(range)).body as MealPlanRangeResponse;
    expect(ownerView.mine.targets.kcal).toBe(2200);
    expect(ownerView.mine.days[0]!.nutrition.kcal).toBe(400);
    const herView = (await partner.get(range)).body as MealPlanRangeResponse;
    expect(herView.mine.targets.kcal).toBe(1700);
    expect(herView.items[0]!.mayMarkEaten).toBe(true);

    // Bea ate one and a half servings: it goes to her nutrition record, not the owner's.
    const eaten = await partner.post(`/meal-plans/${dinner.id}/eaten`, {
      servings: '1.5',
      logNutrition: true,
    });
    expect(eaten.status, JSON.stringify(eaten.body)).toBe(200);
    expect(eaten.body.entry).toMatchObject({ servings: '1.5', nutritionSource: 'LABEL' });
    expect(eaten.body.entry.nutrition.kcal).toBe(600);
    expect(await day(owner)).toEqual([]);
    expect((await day(partner.inSpace('personal'))).map((e) => e.nutrition.kcal)).toEqual([600]);
    expect(
      (await partner.post(`/meal-plans/${dinner.id}/eaten`, { servings: '1', logNutrition: true }))
        .status,
    ).toBe(409);

    // The owner can still mark his own portion; the plan says who has eaten, not their numbers.
    let mine = (await owner.get(range)).body.items[0] as MealPlanDTO;
    expect(mine).toMatchObject({ status: 'EATEN', mayMarkEaten: true, foodLogId: null });
    expect(mine.eaters.map((e) => [e.eaten, e.logged])).toEqual([
      [false, false],
      [true, true],
    ]);
    const his = await owner.post(`/meal-plans/${dinner.id}/eaten`, {
      servings: '1',
      logNutrition: true,
    });
    expect(his.body.entry.nutrition.kcal).toBe(400);
    mine = (await owner.get(range)).body.items[0] as MealPlanDTO;
    expect(mine.foodLogId).toBe(his.body.entry.id);

    // Undo is per person: Bea's undo removes only her entry; the meal stays eaten by the owner.
    const undone = await partner.post(`/meal-plans/${dinner.id}/undo`, {});
    expect(undone.body.plan.status).toBe('EATEN');
    expect(await day(partner.inSpace('personal'))).toEqual([]);
    expect((await day(owner)).length).toBe(1);
    await owner.post(`/meal-plans/${dinner.id}/undo`, {});
    expect((await owner.get(range)).body.items[0].status).toBe('PLANNED');

    // A meal only for the owner can't be marked by the partner.
    const forHim = await plan({ meal: 'LUNCH', forWhom: 'OWNER' });
    const refused = await partner.post(`/meal-plans/${forHim.id}/eaten`, {
      servings: '1',
      logNutrition: false,
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toContain('planned for Ana Reyes');
  });

  it('corrects a logged food by hand, and rescales it for new servings', async () => {
    const add = await owner.post('/nutrition/logs', {
      kind: 'MANUAL',
      date: today,
      meal: 'BREAKFAST',
      name: 'Pandesal',
      servings: '2',
      nutrition: { kcal: 240, protein: 8, carbs: 44, fat: 4, fiber: 2 },
      nutritionSource: 'ESTIMATE',
    });
    expect(add.status, JSON.stringify(add.body)).toBe(201);
    const id = add.body.entry.id as string;
    const scaled = await owner.patch(`/nutrition/logs/${id}`, { servings: '3' });
    expect(scaled.body.entry).toMatchObject({ servings: '3', correctedAt: null });
    // Logged as 2 × 240 kcal per serving; three servings rescale it.
    expect(scaled.body.entry.nutrition).toMatchObject({ kcal: 720, protein: 24 });
    const fixed = await owner.patch(`/nutrition/logs/${id}`, {
      nutrition: { kcal: 300, protein: 9, carbs: 50, fat: 6, fiber: 2 },
    });
    expect(fixed.body.entry.correctedAt).not.toBeNull();
    expect(fixed.body.entry.nutrition.kcal).toBe(300);
    expect((await owner.patch(`/nutrition/logs/${id}`, {})).status).toBe(400);
  });

  it('keeps wellness private, sums the week and gives general insights', async () => {
    await connect({ 'sleep.manage': true, 'nutrition.manage': true });
    const start = startOfWeek(today, 1);
    // Exercise: 40 moderate + 20 vigorous (counts double) + 30 light (doesn't count) = 80 active.
    const ex = async (body: Record<string, unknown>) => {
      const res = await owner.post('/wellness/exercise', {
        date: today,
        activity: 'walking',
        intensity: 'MODERATE',
        minutes: 30,
        ...body,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body.exercise;
    };
    await ex({ minutes: 40 });
    await ex({ activity: 'running', minutes: 20, intensity: 'VIGOROUS', name: 'Morning jog' });
    await ex({ activity: 'yoga', minutes: 30, intensity: 'LIGHT' });
    expect(
      (
        await owner.post('/wellness/exercise', {
          date: addDays(today, 1),
          activity: 'walking',
          intensity: 'MODERATE',
          minutes: 10,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await owner.post('/wellness/exercise', {
          date: today,
          activity: 'flying',
          intensity: 'MODERATE',
          minutes: 10,
        })
      ).status,
    ).toBe(400);

    const checkin = await owner.put('/wellness/checkins', {
      date: today,
      mood: 4,
      energy: 3,
      stress: 2,
      journal: 'Good talk with Bea.',
    });
    expect(checkin.status, JSON.stringify(checkin.body)).toBe(200);
    // Saving again replaces the day's check-in.
    const again = await owner.put('/wellness/checkins', {
      date: today,
      mood: 5,
      energy: 4,
      stress: 1,
    });
    expect(again.body.checkin).toMatchObject({ mood: 5, journal: null });
    await owner.put('/wellness/checkins', {
      date: today,
      mood: 5,
      energy: 4,
      stress: 1,
      journal: 'Private words.',
    });
    // The journal is stored sealed, never as plain text.
    const stored = await h.prisma.wellnessCheckin.findFirstOrThrow();
    expect(stored.journalSealed).not.toContain('Private words');

    await owner.post('/nutrition/water', { date: today, ml: 750 });
    await owner.put('/wellness/goals', {
      activeMinutesWeek: 150,
      activeDaysWeek: 4,
      checkinReminder: '20:30',
    });

    const week = (await owner.get(`/wellness/week?start=${today}`)).body as WellnessWeekResponse;
    expect(week.start).toBe(start);
    const todayRow = week.days.find((d) => d.date === today)!;
    expect(todayRow).toMatchObject({
      exerciseMinutes: 90,
      activeMinutes: 80,
      waterMl: 750,
      mood: 5,
      stress: 1,
    });
    expect(week.totals).toMatchObject({
      sessions: 3,
      activeMinutes: 80,
      activeDays: 1,
      checkins: 1,
    });
    expect(week.goals).toMatchObject({ activeMinutesWeek: 150, activeDaysWeek: 4, waterMl: null });
    expect(week.insights.length).toBeGreaterThan(0);
    expect(week.insights.map((i) => i.id)).toContain('activity-progress');
    expect(week.disclaimer).toContain('not medical advice');
    const todayView = (await owner.get('/wellness/today')).body;
    expect(todayView.checkin.journal).toBe('Private words.');
    expect(todayView.exercise).toHaveLength(3);

    // A partner in the owner's workspace can't open wellness at all, even with other modules on;
    // in her own space she has her own, empty, wellness.
    expect((await partner.get('/wellness/today')).status).toBe(403);
    expect((await partner.get('/wellness/week')).status).toBe(403);
    const hers = (await partner.inSpace('personal').get('/wellness/today')).body;
    expect(hers.checkin).toBeNull();
    expect(hers.exercise).toEqual([]);

    // The check-in reminder comes only on days without a check-in.
    await owner.delete(`/wellness/checkins/${today}`);
    const at = new Date(`${today}T12:31:00Z`); // 20:31 in Manila
    const n = await h.services.wellness.notices(
      (await h.prisma.user.findFirstOrThrow({ where: { email: 'ana@example.com' } })).id,
      new Date(at.getTime() - 5 * 60_000),
      at,
    );
    expect(n.map((x) => x.type)).toEqual(['WELLNESS_REMINDER']);
  });
});
