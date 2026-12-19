import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  todayLocal,
  type AssistantMessageDTO,
  type AssistantTool,
  type DashboardResponse,
  type DayOptimization,
  type MealSuggestionsResponse,
  type RecommendationDTO,
} from '@sls/shared';
import type {
  AiChatResult,
  AiProvider,
} from '../../server/src/modules/intelligence/ai-provider.ts';
import {
  ApiClient,
  createHarness,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

type ChatScript = (opts: { tools: AssistantTool[] }) => Promise<AiChatResult>;
class StubAi implements AiProvider {
  readonly name = 'anthropic' as const;
  readonly images = false;
  script: ChatScript = async () => ({ text: 'Hello', used: [] });
  lastTools: string[] = [];
  async json() {
    return null;
  }
  async chat(opts: { tools: AssistantTool[] }) {
    this.lastTools = opts.tools.map((t) => t.name);
    return this.script(opts);
  }
}
const tool = (opts: { tools: AssistantTool[] }, name: string) => {
  const t = opts.tools.find((x) => x.name === name);
  if (!t) throw new Error(`missing tool ${name}`);
  return t;
};

const today = todayLocal();
const tomorrow = addDays(today, 1);
const PARTNER = { displayName: 'Bea', password: 'a different long passphrase' };
const tokenOf = (link: string) => link.slice(link.indexOf('#') + 1);

describe('V2 intelligence: optimiser, meal suggestions, dashboard and assistant', () => {
  let h: TestHarness;
  let owner: ApiClient;
  const ai = new StubAi();

  beforeAll(() => {
    h = createHarness({}, { ai });
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    owner = new ApiClient(h.app);
    await setupOwner(owner);
  });
  afterAll(() => h.close());

  const event = async (
    client: ApiClient,
    title: string,
    start: string,
    end: string,
    extra = {},
  ) => {
    const res = await client.post('/schedules', {
      title,
      startDate: tomorrow,
      startTime: start,
      endDate: tomorrow,
      endTime: end,
      confirmConflicts: true,
      ...extra,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.schedule as { id: string };
  };
  const optimize = async (client: ApiClient, date = tomorrow) => {
    const res = await client.get(`/schedules/optimize?date=${date}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as DayOptimization;
  };

  it('suggests a better day and applies a move only when asked', async () => {
    await event(owner, 'Market run', '10:00', '11:00');
    await event(owner, 'Call the plumber', '10:30', '11:00');
    await owner.post('/tasks', { title: 'Pay electric bill', dueDate: tomorrow, priority: 'HIGH' });

    let plan = await optimize(owner);
    expect(plan.summary.conflicts).toBe(1);
    const move = plan.suggestions.find((s) => s.kind === 'move')!;
    expect(move.move).toMatchObject({ startTime: '11:00', endTime: '11:30' });
    expect(plan.suggestions.find((s) => s.kind === 'task-time')?.task?.time).toBe('07:00');
    // Looking changed nothing.
    expect((await optimize(owner)).summary.conflicts).toBe(1);

    const applied = await owner.put(
      `/schedules/${move.move!.scheduleId}/occurrences/${move.move!.originalStart}`,
      {
        startDate: tomorrow,
        startTime: move.move!.startTime,
        endDate: tomorrow,
        endTime: move.move!.endTime,
      },
    );
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    plan = await optimize(owner);
    expect(plan.summary.conflicts).toBe(0);
    expect(plan.suggestions.map((s) => s.kind)).toEqual(['task-time']);
    expect((await owner.get('/schedules/optimize?date=nope')).status).toBe(400);
  });

  it('shows a partner only what is shared with them, and never moves without permission', async () => {
    const inv = await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    const partner = new ApiClient(h.app, 'workspace');
    await partner.post('/auth/accept-invitation', { token: tokenOf(inv.body.link), ...PARTNER });
    await event(owner, 'Doctor (private)', '15:00', '16:00', { visibility: 'PRIVATE' });
    await event(owner, 'Groceries together', '15:30', '16:00', { visibility: 'SHARED' });
    const mine = await optimize(owner);
    expect(mine.summary.conflicts).toBe(1);
    const hers = await optimize(partner);
    expect(hers.summary.conflicts).toBe(0);
    expect(JSON.stringify(hers)).not.toContain('Doctor');
  });

  it('suggests meals from the recipes, near the person’s own targets', async () => {
    const recipe = (body: Record<string, unknown>) =>
      owner.post('/recipes', {
        servings: 2,
        nutritionSource: 'LABEL',
        ingredients: [{ name: 'Rice', quantity: '1', unit: 'cup' }],
        steps: [{ text: 'Cook.' }],
        ...body,
      });
    await recipe({
      name: 'Tapsilog',
      category: 'breakfast',
      nutrition: { kcal: 550, protein: 30, carbs: 50, fat: 20, fiber: 1 },
    });
    await recipe({
      name: 'Adobo',
      category: 'main',
      nutrition: { kcal: 650, protein: 40, carbs: 10, fat: 45, fiber: 1 },
    });
    await recipe({
      name: 'Sinigang',
      category: 'soup',
      nutrition: { kcal: 420, protein: 30, carbs: 20, fat: 20, fiber: 4 },
    });
    await owner.put('/nutrition/targets', {
      kcal: 2000,
      protein: 90,
      carbs: null,
      fat: null,
      fiber: null,
      waterMl: null,
    });
    await owner.post('/meal-plans', {
      date: tomorrow,
      meal: 'DINNER',
      title: 'Out with friends',
      servings: '1',
    });

    const res = await owner.get(`/meal-plans/suggest?date=${tomorrow}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const r = res.body as MealSuggestionsResponse;
    expect(r.alreadyPlanned).toEqual(['DINNER']);
    expect(r.items.map((i) => [i.meal, i.title])).toEqual([
      ['BREAKFAST', 'Tapsilog'],
      ['LUNCH', 'Adobo'],
    ]);
    expect(r.targets).toEqual({ kcal: 2000, protein: 90 });
    expect(r.perPerson.kcal).toBe(1200);
    // Suggesting planned nothing.
    const plans = (await owner.get(`/meal-plans?from=${tomorrow}&to=${tomorrow}`)).body.items;
    expect(plans).toHaveLength(1);
    expect((await owner.get(`/meal-plans/suggest?date=${tomorrow}&people=3`)).status).toBe(400);
  });

  it('fills the new dashboard widgets and keeps a chosen size', async () => {
    const dash = (await owner.get('/dashboard')).body as DashboardResponse;
    const byId = new Map(dash.widgets.map((w) => [w.id, w]));
    expect(byId.get('daily-summary')).toMatchObject({ status: 'ready' });
    const summary = byId.get('daily-summary');
    if (summary?.status === 'ready' && summary.id === 'daily-summary') {
      expect(summary.data.text).toBe('Nothing is scheduled today.');
    }
    expect(byId.get('partner-activity')).toMatchObject({
      status: 'ready',
      data: { connected: false },
    });
    expect(byId.get('shared-expenses')).toMatchObject({
      status: 'ready',
      data: { connected: false },
    });
    expect(byId.get('wellness-week')).toMatchObject({
      status: 'ready',
      data: { activeMinutes: 0, goal: 150, checkedInToday: false },
    });

    const next = dash.layout.map((l) => (l.id === 'tasks-progress' ? { ...l, size: 'lg' } : l));
    const saved = await owner.put('/settings/dashboard-layout', { layout: next });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const again = (await owner.get('/dashboard')).body as DashboardResponse;
    expect(again.layout.find((l) => l.id === 'tasks-progress')).toMatchObject({ size: 'lg' });
    const bad = await owner.put('/settings/dashboard-layout', {
      layout: next.map((l) => ({ ...l, size: 'xl' })),
    });
    expect(bad.status).toBe(400);
  });

  it('gives the assistant planning tools whose changes wait for confirmation', async () => {
    await owner.put('/ai/settings', { enabled: true });
    await event(owner, 'Gym', '18:00', '19:00');
    await event(owner, 'Dinner with Mia', '18:30', '19:30', { priority: 'HIGH' });
    await owner.post('/recipes', {
      name: 'Adobo',
      category: 'main',
      servings: 2,
      nutrition: { kcal: 650, protein: 40, carbs: 10, fat: 45, fiber: 1 },
      nutritionSource: 'LABEL',
      ingredients: [{ name: 'Chicken', quantity: '1', unit: 'kg' }],
      steps: [{ text: 'Cook.' }],
    });
    ai.script = async (opts) => {
      const plan = (await tool(opts, 'suggest_schedule').execute({ date: tomorrow })) as {
        suggestions: Array<{ kind: string; move?: Record<string, unknown> }>;
      };
      const move = plan.suggestions.find((s) => s.kind === 'move')!.move!;
      await tool(opts, 'propose_move').execute(move);
      const meals = (await tool(opts, 'suggest_meals').execute({ date: tomorrow })) as {
        items: Array<{ meal: string; recipeId: string; servings: number }>;
      };
      await tool(opts, 'propose_meal_plan').execute({
        date: tomorrow,
        meals: meals.items.map((m) => ({
          meal: m.meal,
          recipeId: m.recipeId,
          servings: String(m.servings),
        })),
      });
      const shared = await tool(opts, 'get_shared').execute({});
      return {
        text: `ok ${JSON.stringify(shared).includes('No partner') ? 'alone' : 'pair'}`,
        used: [],
      };
    };
    const res = await owner.post('/ai/chat', { message: 'Fix tomorrow and plan my meals' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // Wellness is health data: not offered without the separate consent.
    expect(ai.lastTools).not.toContain('get_wellness');
    expect(ai.lastTools).toEqual(
      expect.arrayContaining(['suggest_schedule', 'suggest_meals', 'get_shared']),
    );
    const reply = (res.body.messages as AssistantMessageDTO[])[1]!;
    expect(reply.content).toBe('ok alone');
    const [moveAction, mealAction] = reply.actions;
    expect(moveAction).toMatchObject({ type: 'move_event', status: 'PROPOSED' });
    expect(moveAction!.summary).toMatch(/^Move “Gym” to 7:30 PM–8:30 PM/);
    expect(mealAction).toMatchObject({ type: 'plan_meals', status: 'PROPOSED' });

    // Nothing changed yet.
    expect((await optimize(owner)).summary.conflicts).toBe(1);
    expect(
      (await owner.get(`/meal-plans?from=${tomorrow}&to=${tomorrow}`)).body.items,
    ).toHaveLength(0);

    const confirm = (id: string) => owner.post(`/ai/messages/${reply.id}/actions/${id}/confirm`);
    const moved = await confirm(moveAction!.id);
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(moved.body.message.actions[0]).toMatchObject({
      status: 'CONFIRMED',
      result: 'Moved “Gym”.',
    });
    expect((await optimize(owner)).summary.conflicts).toBe(0);
    const planned = await confirm(mealAction!.id);
    expect(planned.body.message.actions[1]).toMatchObject({ status: 'CONFIRMED' });
    expect(
      (await owner.get(`/meal-plans?from=${tomorrow}&to=${tomorrow}`)).body.items.length,
    ).toBeGreaterThan(0);

    // With health consent, wellness becomes available to the assistant.
    await owner.post('/health/consents', { kind: 'AI_PROCESSING', granted: true });
    ai.script = async () => ({ text: 'fine', used: [] });
    await owner.post('/ai/chat', { message: 'How was my week?' });
    expect(ai.lastTools).toContain('get_wellness');
  });

  it('answers "how can today go better" without AI, and recommends fixing overlaps', async () => {
    const res = await owner.post('/schedules', {
      title: 'Late meeting',
      startDate: today,
      startTime: '23:00',
      endDate: today,
      endTime: '23:30',
    });
    expect(res.status).toBe(201);
    await owner.post('/schedules', {
      title: 'Late call',
      startDate: today,
      startTime: '23:00',
      endDate: today,
      endTime: '23:30',
      confirmConflicts: true,
    });
    const quick = await owner.get('/ai/quick/better');
    expect(quick.status, JSON.stringify(quick.body)).toBe(200);
    expect(quick.body.answer.lines[0]).toMatch(/overlap|works|free day/);
    const recs = (await owner.get('/reports/recommendations')).body.items as RecommendationDTO[];
    expect(Array.isArray(recs)).toBe(true);
  });
});
