/**
 * Phase 6 in the Claude edition: reports, automations, assistant, cooking and photo estimates
 * running in the page against an in-memory stand-in for Claude's storage, with a scripted AI.
 */
import { describe, expect, it } from 'vitest';
import { addDays, todayLocal, zonedTimeToUtc, type AssistantTool } from '@sls/shared';
import { recipeInputSchema, taskInputSchema, inventoryItemInputSchema } from '@sls/validation';
import { ApiError } from '../../apps/web/src/services/api-error';
import {
  COLLECTIONS,
  deepMerge,
  perCollection,
  type CollectionName,
  type StorageBackend,
  type StorageListener,
  type WriteTarget,
} from '../../apps/web/src/local/backend';
import { LocalIntelligence, type LocalAi } from '../../apps/web/src/local/intelligence';
import type { Json } from '../../apps/web/src/local/records';
import type { LocalRuntime } from '../../apps/web/src/local/runtime';
import {
  DashboardService,
  NotificationService,
  ReminderService,
  ScheduleService,
  SettingsService,
  TaskService,
} from '../../apps/web/src/local/services';
import { LocalStore } from '../../apps/web/src/local/store';
import {
  LocalBillService,
  LocalBudgetService,
  LocalSavingsService,
  LocalTransactionService,
} from '../../apps/web/src/local/finance';
import {
  LocalMealPlanService,
  LocalNutritionService,
  LocalRecipeService,
} from '../../apps/web/src/local/kitchen';
import { LocalGroceryService } from '../../apps/web/src/local/groceries';
import { LocalHouseholdService } from '../../apps/web/src/local/household';
import { LocalHabitService } from '../../apps/web/src/local/habits';
import { LocalSleepService } from '../../apps/web/src/local/sleep';
import { LocalHealthService } from '../../apps/web/src/local/health';

class FakeBackend implements StorageBackend {
  readonly kind = 'browser' as const;
  profile: Json | null = null;
  docs: Record<CollectionName, Map<string, Json>> = perCollection(() => new Map<string, Json>());
  listener: StorageListener | null = null;
  async connect() {
    return { id: 'owner-1', name: 'Ana' };
  }
  listen(listener: StorageListener) {
    this.listener = listener;
    this.deliver();
    return () => (this.listener = null);
  }
  deliver() {
    if (!this.listener) return;
    this.listener.profile(this.profile, true);
    for (const name of COLLECTIONS)
      this.listener.collection(name, [...this.docs[name].values()], true);
  }
  async merge(target: CollectionName, id: string, patch: Json) {
    this.docs[target].set(id, deepMerge(this.docs[target].get(id) ?? {}, structuredClone(patch)));
    this.deliver();
  }
  async write(target: WriteTarget, id: string, body: Json | null) {
    if (target === 'profile') this.profile = body;
    else if (body === null) this.docs[target].delete(id);
    else this.docs[target].set(id, structuredClone(body));
    this.deliver();
  }
}

class ScriptedAi implements LocalAi {
  images = true;
  jsonAnswer: unknown = null;
  prompts: Array<{ system: string; user: string; images?: Blob[] }> = [];
  tools: string[] = [];
  script: (tools: AssistantTool[]) => Promise<{ text: string; used: string[] }> = async () => ({
    text: 'Hi',
    used: [],
  });
  async json(prompt: { system: string; user: string; images?: Blob[] }) {
    this.prompts.push(prompt);
    return this.jsonAnswer;
  }
  async chat(opts: { tools: AssistantTool[] }) {
    this.tools = opts.tools.map((t) => t.name);
    return this.script(opts.tools);
  }
}

async function setup(ai: LocalAi | null = new ScriptedAi()) {
  const backend = new FakeBackend();
  const store = new LocalStore(backend);
  await store.ready();
  const schedules = new ScheduleService(store);
  const tasks = new TaskService(store);
  const notifications = new NotificationService(store);
  const settings = new SettingsService(store);
  const transactions = new LocalTransactionService(store);
  const bills = new LocalBillService(store, transactions);
  const finance = {
    transactions,
    bills,
    budgets: new LocalBudgetService(store, transactions, bills),
    savings: new LocalSavingsService(store, notifications),
  };
  const nutrition = new LocalNutritionService(store);
  const mealPlans = new LocalMealPlanService(store, nutrition);
  const groceries = new LocalGroceryService(store, transactions, mealPlans, notifications);
  const household = new LocalHouseholdService(store);
  const habits = new LocalHabitService(store, settings);
  const sleep = new LocalSleepService(store);
  const health = new LocalHealthService(store, async () => null);
  const base = {
    store,
    startedAt: new Date(),
    finance,
    recipes: new LocalRecipeService(store),
    nutrition,
    mealPlans,
    groceries,
    household,
    habits,
    sleep,
    health,
    schedules,
    tasks,
    notifications,
    settings,
    reminders: new ReminderService(store, notifications, finance, [
      groceries,
      household,
      sleep,
      health,
    ]),
    dashboard: new DashboardService(settings, schedules, tasks, finance, {
      nutrition,
      mealPlans,
      household,
      habits,
      sleep,
      health,
    }),
  } satisfies Omit<LocalRuntime, 'intelligence'>;
  const intelligence = new LocalIntelligence(base, async () => ai);
  base.reminders.setGate(() => intelligence.gate());
  base.dashboard.setSuggestions(async () => intelligence.recommendations());
  return { ...base, intelligence, backend };
}

const today = todayLocal();

describe('Phase 6 in the Claude edition', () => {
  it('builds reports and suggestions from local records', async () => {
    const rt = await setup();
    await rt.finance.transactions.create({
      type: 'EXPENSE',
      amount: '250.00',
      category: 'groceries',
      date: today,
      description: 'Palengke',
    } as never);
    await rt.tasks.create(taskInputSchema.parse({ title: 'Late', dueDate: addDays(today, -2) }));
    const r = await rt.intelligence.report('weekly', undefined);
    expect(r.finance).toMatchObject({ expenses: '250.00', groceries: '250.00' });
    expect(r.productivity.overdueNow).toBe(1);
    const dash = await rt.dashboard.getWithSuggestions();
    const w = dash.widgets.find((x) => x.id === 'smart-suggestions');
    expect(w).toMatchObject({ status: 'ready', data: { total: 1 } });
  });

  it('is honest about AI: off until turned on, unavailable without Claude', async () => {
    const rt = await setup(null);
    expect(await rt.intelligence.status()).toMatchObject({
      available: false,
      enabled: false,
      provider: null,
    });
    await expect(rt.intelligence.chat({ message: 'Hi' })).rejects.toMatchObject({ status: 403 });
    await rt.intelligence.setEnabled(true);
    await expect(rt.intelligence.chat({ message: 'Hi' })).rejects.toMatchObject({ status: 503 });
    const q = await rt.intelligence.quick('suggestions');
    expect(q.lines).toEqual(['Nothing needs attention right now.']);
  });

  it('runs the assistant with tools and confirmed proposals', async () => {
    const ai = new ScriptedAi();
    const rt = await setup(ai);
    await rt.intelligence.setEnabled(true);
    ai.script = async (tools) => {
      await tools
        .find((t) => t.name === 'propose_task')!
        .execute({ title: 'Water plants', dueDate: today });
      return { text: 'I proposed a task.', used: ['Proposed a task'] };
    };
    const res = await rt.intelligence.chat({ message: 'Remind me to water plants' });
    expect(ai.tools).not.toContain('get_sleep');
    const reply = res.messages[1]!;
    expect(reply.actions[0]).toMatchObject({
      status: 'PROPOSED',
      summary: 'Add task “Water plants”, due ' + today,
    });
    expect(rt.tasks.list({ status: 'all', page: 1, pageSize: 50 }).items).toHaveLength(0);
    const confirmed = await rt.intelligence.confirm(reply.id, reply.actions[0]!.id);
    expect(confirmed.actions[0]!.status).toBe('CONFIRMED');
    expect(rt.tasks.list({ status: 'all', page: 1, pageSize: 50 }).items[0]!.title).toBe(
      'Water plants',
    );
    await expect(rt.intelligence.confirm(reply.id, reply.actions[0]!.id)).rejects.toBeInstanceOf(
      ApiError,
    );
    const again = await rt.intelligence.chat({
      conversationId: res.conversation.id,
      message: 'Thanks',
    });
    expect(rt.intelligence.conversation(again.conversation.id).messages).toHaveLength(4);
  });

  it('runs automations once per day, saves the weekly report and gates reminder families', async () => {
    const rt = await setup();
    // A brand-new page catches up nothing; this one has been in use for a while.
    expect(await rt.intelligence.runDue(zonedTimeToUtc(today, '21:05'))).toBe(0);
    await rt.store.put('aistate', {
      id: 'engine',
      enabled: true,
      decidedAt: '2020-01-01T00:00:00.000Z',
    });
    await rt.intelligence.updateRule('morning-briefing', { enabled: false });
    const at = zonedTimeToUtc(today, '21:05');
    expect(await rt.intelligence.runDue(at)).toBeGreaterThan(0);
    expect(await rt.intelligence.runDue(new Date(at.getTime() + 60_000))).toBe(0);
    const list = rt.intelligence.automations(at);
    expect(list.recent.some((l) => l.kind === 'evening-review' && l.status === 'SUCCEEDED')).toBe(
      true,
    );
    expect(list.rules.find((r) => r.kind === 'morning-briefing')!.enabled).toBe(false);
    const notes = rt.notifications.list({ unreadOnly: false, page: 1, pageSize: 20 });
    expect(notes.items.some((n) => n.type === 'AUTOMATION')).toBe(true);

    const monday = (() => {
      let d = today;
      while (new Date(`${d}T12:00:00Z`).getUTCDay() !== 1) d = addDays(d, 1);
      return d;
    })();
    await rt.intelligence.runDue(zonedTimeToUtc(monday, '07:35'));
    expect(rt.intelligence.history()[0]!.weekStart).toBe(addDays(monday, -7));

    await rt.intelligence.updateRule('task-reminders', { enabled: false });
    const remindAt = new Date(Date.now() + 60_000);
    await rt.tasks.create(
      taskInputSchema.parse({ title: 'Quiet', remindAt: remindAt.toISOString() }),
    );
    const created = await rt.reminders.dispatch(
      new Date(Date.now() - 60_000),
      new Date(remindAt.getTime() + 60_000),
    );
    expect(created).toBe(0);
    await expect(
      rt.intelligence.updateRule('bill-reminders', { time: '08:00' }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('cooks from stock, suggests AI recipes and confirms photo estimates', async () => {
    const ai = new ScriptedAi();
    const rt = await setup(ai);
    await rt.groceries.createStock(
      inventoryItemInputSchema.parse({ name: 'Eggs', location: 'FRIDGE', quantity: '6' }),
    );
    await rt.recipes.create(
      recipeInputSchema.parse({
        name: 'Tortang talong',
        category: 'main',
        servings: 1,
        ingredients: [
          { name: 'Egg', quantity: '2' },
          { name: 'Eggplant', quantity: '1' },
        ],
        steps: [{ text: 'Grill the eggplant.' }],
      }),
    );
    expect(rt.intelligence.matches()[0]).toMatchObject({ coverage: 50, missing: ['Eggplant'] });
    await rt.intelligence.setEnabled(true);
    ai.jsonAnswer = {
      items: [{ name: 'Sinangag', portion: '1 cup', kcal: 240, confidence: 'medium' }],
      notes: '',
    };
    const photo = await rt.intelligence.analyzePhoto({
      meal: 'BREAKFAST',
      image: btoa('fake-image-bytes'),
      mediaType: 'image/jpeg',
    });
    expect(ai.prompts.at(-1)!.images![0]).toBeInstanceOf(Blob);
    const done = await rt.intelligence.confirmPhoto(photo.id, {
      date: today,
      meal: 'BREAKFAST',
      items: [
        { name: 'Sinangag', nutrition: { kcal: 240, protein: 5, carbs: 40, fat: 6, fiber: 1 } },
      ],
    });
    expect(done).toEqual({ logged: 1 });
    expect(rt.nutrition.day(today).entries[0]).toMatchObject({ nutritionSource: 'ESTIMATE' });
    await expect(rt.intelligence.discardPhoto(photo.id)).rejects.toMatchObject({ status: 409 });
  });
});
