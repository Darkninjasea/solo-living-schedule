/**
 * The Claude edition's in-page data layer (apps/web/src/local): the store and the services
 * ported from the server, run against an in-memory stand-in for Claude's storage.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { addDays, todayLocal, zonedTimeToUtc } from '@sls/shared';
import { scheduleInputSchema, type ScheduleInput } from '@sls/validation';
import { ApiError } from '../../apps/web/src/services/api-error';
import {
  COLLECTIONS,
  deepMerge,
  perCollection,
  StorageError,
  type CollectionName,
  type StorageBackend,
  type StorageListener,
  type WriteTarget,
} from '../../apps/web/src/local/backend';
import type { Json } from '../../apps/web/src/local/records';
import {
  CATEGORIES,
  DashboardService,
  NotificationService,
  ReminderService,
  ScheduleService,
  SettingsService,
  TaskService,
  stableId,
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
import {
  healthCheckSchema,
  healthReadingSchema,
  healthSymptomSchema,
  healthAppointmentSchema,
  healthMedicationSchema,
  sleepLogInputSchema,
  sleepReminderInputSchema,
  goalInputSchema,
  habitInputSchema,
  choreInputSchema,
  foodLogInputSchema,
  inventoryItemInputSchema,
  mealPlanInputSchema,
  recipeInputSchema,
  shoppingListInputSchema,
} from '@sls/validation';
import { LocalGroceryService } from '../../apps/web/src/local/groceries';
import { LocalHouseholdService } from '../../apps/web/src/local/household';
import { LocalHabitService } from '../../apps/web/src/local/habits';
import { LocalSleepService } from '../../apps/web/src/local/sleep';
import { LocalHealthService, type LocalHealthAi } from '../../apps/web/src/local/health';

const TZ = 'Asia/Manila';

/** In-memory storage that behaves like Claude's: echoes writes back through the listeners. */
class FakeBackend implements StorageBackend {
  readonly kind = 'browser' as const;
  profile: Json | null = null;
  docs: Record<CollectionName, Map<string, Json>> = perCollection(() => new Map<string, Json>());
  listener: StorageListener | null = null;
  failNextWrite: StorageError | null = null;
  confirmed = true;
  writes = 0;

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
    this.listener.profile(this.profile, this.confirmed);
    for (const name of COLLECTIONS) {
      this.listener.collection(name, [...this.docs[name].values()], this.confirmed);
    }
  }
  async merge(target: CollectionName, id: string, patch: Json) {
    if (this.failNextWrite) {
      const error = this.failNextWrite;
      this.failNextWrite = null;
      throw error;
    }
    this.writes++;
    this.docs[target].set(id, deepMerge(this.docs[target].get(id) ?? {}, structuredClone(patch)));
    this.deliver();
  }
  async write(target: WriteTarget, id: string, body: Json | null) {
    if (this.failNextWrite) {
      const error = this.failNextWrite;
      this.failNextWrite = null;
      throw error;
    }
    this.writes++;
    if (target === 'profile') this.profile = body;
    else if (body === null) this.docs[target].delete(id);
    else this.docs[target].set(id, structuredClone(body));
    this.deliver();
  }
}

async function setup() {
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
  return {
    finance,
    backend,
    store,
    schedules,
    tasks,
    notifications,
    settings,
    reminders: new ReminderService(store, notifications, finance),
    dashboard: new DashboardService(settings, schedules, tasks, finance),
  };
}

const event = (overrides: Partial<ScheduleInput> & Record<string, unknown>): ScheduleInput =>
  scheduleInputSchema.parse({
    title: 'Dentist',
    startDate: '2027-01-11',
    startTime: '10:00',
    endDate: '2027-01-11',
    endTime: '11:00',
    ...overrides,
  });

async function apiError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('Expected an ApiError');
}

describe('ids', () => {
  it('derives the same valid UUID from the same key, and different ones otherwise', () => {
    const a = stableId('schedule:abc:1700000000000:15');
    expect(stableId('schedule:abc:1700000000000:15')).toBe(a);
    expect(stableId('schedule:abc:1700000000000:30')).not.toBe(a);
    expect(z.uuid().safeParse(a).success).toBe(true);
  });

  it('gives the built-in categories valid, fixed UUIDs', () => {
    expect(CATEGORIES).toHaveLength(9);
    for (const c of CATEGORIES) expect(z.uuid().safeParse(c.id).success).toBe(true);
  });
});

describe('store', () => {
  it('refuses writes until storage has confirmed what it holds', async () => {
    const backend = new FakeBackend();
    backend.confirmed = false;
    const store = new LocalStore(backend);
    await store.ready();
    const tasks = new TaskService(store);
    await expect(tasks.create({ title: 'Too early', priority: 'MEDIUM' })).rejects.toBeInstanceOf(
      StorageError,
    );
    expect(backend.writes).toBe(0);
  });

  it('rolls a change back when storage refuses it', async () => {
    const { backend, tasks, store } = await setup();
    backend.failNextWrite = new StorageError('quota', 'Full');
    await expect(tasks.create({ title: 'Buy rice', priority: 'MEDIUM' })).rejects.toThrow('Full');
    expect(store.rows.tasks.size).toBe(0);
  });

  it('skips malformed documents instead of trusting them', async () => {
    const backend = new FakeBackend();
    backend.docs.tasks.set('bad', { id: 'bad', title: 42 });
    const store = new LocalStore(backend);
    await store.ready();
    expect(store.rows.tasks.size).toBe(0);
  });

  it('reports changes from another device but not echoes of its own writes', async () => {
    const { backend, store, tasks } = await setup();
    let changes = 0;
    store.onExternalChange(() => changes++);
    await tasks.create({ title: 'Mine', priority: 'MEDIUM' });
    backend.docs.tasks.set('other', {
      id: 'other',
      title: 'From my phone',
      notes: null,
      categoryId: null,
      priority: 'LOW',
      dueAt: null,
      dueHasTime: false,
      remindAt: null,
      completedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    backend.deliver();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(changes).toBe(1);
    expect(store.rows.tasks.get('other')?.title).toBe('From my phone');
  });
});

describe('schedules', () => {
  const now = new Date('2027-01-10T00:00:00Z');

  it('warns about overlaps and saves only when confirmed', async () => {
    const { schedules } = await setup();
    await schedules.create(event({}), now);
    const error = await apiError(
      schedules.create(event({ title: 'Call', startTime: '10:30', endTime: '11:30' }), now),
    );
    expect(error.status).toBe(409);
    expect(error.code).toBe('SCHEDULE_CONFLICT');
    expect(error.extra.conflicts?.[0]?.title).toBe('Dentist');

    const saved = await schedules.create(
      event({ title: 'Call', startTime: '10:30', endTime: '11:30', confirmConflicts: true }),
      now,
    );
    expect(saved.conflicts).toHaveLength(1);
    const { occurrences } = schedules.listOccurrences('2027-01-11', '2027-01-12');
    expect(occurrences.map((o) => o.conflictsWith.length)).toEqual([1, 1]);
  });

  it('refuses an identical repeating series and allows one after it ends', async () => {
    const { schedules } = await setup();
    const daily = { frequency: 'DAILY' as const, interval: 1, until: '2027-01-20' };
    await schedules.create(event({ title: 'Walk', recurrence: daily }), now);
    const error = await apiError(
      schedules.create(event({ title: 'walk ', recurrence: daily }), now),
    );
    expect(error.code).toBe('DUPLICATE_SCHEDULE');
    await expect(
      schedules.create(
        event({
          title: 'Walk',
          startDate: '2027-01-21',
          endDate: '2027-01-21',
          recurrence: { frequency: 'DAILY', interval: 1 },
        }),
        now,
      ),
    ).resolves.toBeTruthy();
  });

  it('moves one occurrence, then puts it back, without touching the series', async () => {
    const { schedules, store } = await setup();
    const { schedule } = await schedules.create(
      event({ title: 'Gym', recurrence: { frequency: 'DAILY', interval: 1 } }),
      now,
    );
    const original = zonedTimeToUtc('2027-01-12', '10:00', TZ).getTime();
    await schedules.moveOccurrence(schedule.id, original, {
      startDate: '2027-01-12',
      startTime: '15:00',
      endDate: '2027-01-12',
      endTime: '16:00',
    });
    let day = schedules.listOccurrences('2027-01-12', '2027-01-13').occurrences;
    expect(day[0]?.moved).toBe(true);
    expect(store.rows.schedules.get(schedule.id)?.exceptions).toHaveLength(1);

    await schedules.moveOccurrence(schedule.id, original, {
      startDate: '2027-01-12',
      startTime: '10:00',
      endDate: '2027-01-12',
      endTime: '11:00',
    });
    day = schedules.listOccurrences('2027-01-12', '2027-01-13').occurrences;
    expect(day[0]?.moved).toBe(false);
    expect(store.rows.schedules.get(schedule.id)?.exceptions).toHaveLength(0);

    await schedules.cancelOccurrence(schedule.id, original);
    expect(schedules.listOccurrences('2027-01-12', '2027-01-13').occurrences).toHaveLength(0);
    expect(schedules.listOccurrences('2027-01-13', '2027-01-14').occurrences).toHaveLength(1);
  });

  it('keeps routine check-offs per day and removes them with the routine', async () => {
    const { schedules, store } = await setup();
    const { schedule } = await schedules.create(
      event({
        kind: 'ROUTINE',
        routinePeriod: 'MORNING',
        title: 'Morning routine',
        startTime: '06:00',
        endTime: '06:30',
        recurrence: { frequency: 'DAILY', interval: 1 },
        steps: [{ title: 'Water' }, { title: 'Stretch' }],
      }),
      now,
    );
    const [water] = schedule.steps;
    const later = new Date('2027-02-01T00:00:00Z');
    const progress = await schedules.setStepCompletion(
      schedule.id,
      water!.id,
      '2027-01-11',
      true,
      later,
    );
    expect(progress.completedCount).toBe(1);
    // Idempotent.
    await schedules.setStepCompletion(schedule.id, water!.id, '2027-01-11', true, later);
    expect(schedules.stepsCompletedOn('2027-01-11')).toBe(1);
    expect(schedules.stepsCompletedOn('2027-01-12')).toBe(0);

    await expect(
      schedules.setStepCompletion(schedule.id, water!.id, '2027-03-01', true, later),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await schedules.remove(schedule.id);
    expect(store.rows.steplogs.size).toBe(0);
  });
});

describe('reminders', () => {
  it('creates each reminder once, even when windows overlap', async () => {
    const { schedules, reminders, notifications } = await setup();
    const now = new Date();
    const start = new Date(Math.ceil((now.getTime() + 10 * 60_000) / 60_000) * 60_000);
    const end = new Date(start.getTime() + 30 * 60_000);
    const local = (d: Date) => ({
      date: new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d),
      time: new Intl.DateTimeFormat('en-GB', {
        timeZone: TZ,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(d),
    });
    await schedules.create(
      event({
        title: 'Call Mama',
        startDate: local(start).date,
        startTime: local(start).time,
        endDate: local(end).date,
        endTime: local(end).time,
        reminderMinutes: 15,
      }),
      now,
    );
    const from = new Date(now.getTime() - 86_400_000);
    expect(await reminders.dispatch(from, now)).toBe(1);
    expect(await reminders.dispatch(from, new Date(now.getTime() + 1000))).toBe(0);
    const list = notifications.list({ unreadOnly: true, page: 1, pageSize: 20 });
    expect(list.items[0]?.title).toBe('Call Mama starts in 15 minutes');
    expect(list.unreadCount).toBe(1);
  });

  it('notices tasks that became overdue, once', async () => {
    const { tasks, reminders } = await setup();
    const now = new Date();
    const yesterday = addDays(todayLocal(now, TZ), -1);
    await tasks.create({ title: 'Pay rent', priority: 'HIGH', dueDate: yesterday }, now);
    const from = new Date(now.getTime() - 86_400_000);
    expect(await reminders.dispatch(from, now)).toBe(1);
    expect(await reminders.dispatch(from, now)).toBe(0);
  });
});

describe('dashboard and settings', () => {
  it('has no account-security widget, and real figures only', async () => {
    const { dashboard, tasks, settings } = await setup();
    const now = new Date();
    let result = dashboard.get(now);
    expect(result.layout.some((w) => w.id === 'account-security')).toBe(false);
    const progress = result.widgets.find((w) => w.id === 'tasks-progress');
    expect(
      progress?.status === 'ready' && progress.id === 'tasks-progress' && progress.data.percent,
    ).toBeNull();

    const task = await tasks.create(
      { title: 'Laundry', priority: 'MEDIUM', dueDate: todayLocal(now, TZ) },
      now,
    );
    await tasks.setCompleted(task.id, true, now);
    result = dashboard.get(now);
    const after = result.widgets.find((w) => w.id === 'tasks-progress');
    expect(after?.status === 'ready' && after.id === 'tasks-progress' && after.data.percent).toBe(
      100,
    );

    await settings.saveLayout([{ id: 'account-security', visible: true }]);
    expect(settings.layout().some((w) => w.id === 'account-security')).toBe(false);
  });

  it('uses the saved name, else the Claude name', async () => {
    const { settings } = await setup();
    expect(settings.get().profile.displayName).toBe('Ana');
    await settings.updateProfile({ displayName: 'Ana Reyes' });
    expect(settings.get().profile.displayName).toBe('Ana Reyes');
    await settings.updatePreferences({ weekStartsOn: 0 });
    expect(settings.get().settings.weekStartsOn).toBe(0);
  });
});

describe('finance in the Claude edition', () => {
  const day = (offset: number) => addDays(todayLocal(new Date(), TZ), offset);

  it('keeps transactions in one document per month, moving them when the date changes', async () => {
    const { finance, backend, store } = await setup();
    const tx = await finance.transactions.create({
      type: 'EXPENSE',
      amount: '150.00',
      category: 'food',
      date: '2027-01-31',
      description: 'Lunch',
    });
    expect([...backend.docs.transactions.keys()]).toEqual(['2027-01']);
    await finance.transactions.update(tx.id, { date: '2027-02-01' });
    const jan = backend.docs.transactions.get('2027-01')!.items as Record<string, unknown>;
    const feb = backend.docs.transactions.get('2027-02')!.items as Record<string, unknown>;
    expect(jan[tx.id]).toBeNull();
    expect(feb[tx.id]).toMatchObject({ amount: '150.00', date: '2027-02-01' });
    expect(store.rows.transactions.size).toBe(1);
    await finance.transactions.remove(tx.id);
    expect(store.rows.transactions.size).toBe(0);
  });

  it('makes a bill payment and its expense one document, so it can only happen once', async () => {
    const { finance, store } = await setup();
    const bill = await finance.bills.create({
      name: 'Rent',
      category: 'rent',
      amount: '8000.00',
      frequency: 'MONTHLY',
      firstDueDate: day(-3),
      reminderDaysBefore: 3,
    });
    const paid = await finance.bills.pay(bill.id, {});
    expect(paid.transaction).toMatchObject({
      source: 'BILL_PAYMENT',
      category: 'housing',
      amount: '8000.00',
    });
    expect(paid.payment.id).toBe(paid.transaction.id);
    expect(store.rows.transactions.size).toBe(1);
    const again = await apiError(finance.bills.pay(bill.id, { dueDate: day(-3) }));
    expect(again.code).toBe('BILL_ALREADY_PAID');
    expect((await apiError(finance.transactions.remove(paid.transaction.id))).code).toBe(
      'LINKED_RECORD',
    );
    expect((await apiError(finance.bills.remove(bill.id))).code).toBe('LINKED_RECORD');
    await finance.bills.undoPayment(bill.id, paid.payment.id);
    expect(store.rows.transactions.size).toBe(0);
  });

  it('computes the budget with bills reserved and sends each alert once', async () => {
    const { finance, reminders } = await setup();
    const month = day(0).slice(0, 7);
    await finance.bills.create({
      name: 'Internet',
      category: 'internet',
      amount: '1500.00',
      frequency: 'MONTHLY',
      firstDueDate: `${month}-01`,
      reminderDaysBefore: 3,
    });
    await finance.budgets.save({
      month,
      plannedIncome: '20000.00',
      plannedSavings: '3000.00',
      alertLevels: [50, 80, 100],
      lines: [{ category: 'food', limit: '1000.00', reserved: false }],
    });
    await finance.transactions.create({
      type: 'EXPENSE',
      amount: '900.00',
      category: 'food',
      date: day(0),
      description: 'Groceries',
    });
    const b = finance.budgets.get(month);
    expect(b.status.availableLiving).toBe('15500.00');
    expect(b.alerts.map((a) => a.level)).toEqual([50, 80]);
    const now = new Date();
    expect(await reminders.dispatch(new Date(now.getTime() - 60_000), now)).toBe(2);
    expect(await reminders.dispatch(new Date(now.getTime() - 60_000), now)).toBe(0);
  });

  it('never lets a withdrawal overdraw a goal, and notifies milestones once', async () => {
    const { finance, notifications } = await setup();
    const goal = await finance.savings.create({
      name: 'Laptop',
      targetAmount: '40000.00',
      isEmergencyFund: false,
    });
    await finance.savings.addEntry({
      goalId: goal.id,
      type: 'CONTRIBUTION',
      amount: '20000.00',
      date: day(0),
    });
    const over = await apiError(
      finance.savings.addEntry({
        goalId: goal.id,
        type: 'WITHDRAWAL',
        amount: '20000.01',
        date: day(0),
      }),
    );
    expect(over.code).toBe('INSUFFICIENT_SAVINGS');
    expect(
      notifications.list({ unreadOnly: false, page: 1, pageSize: 10 }).items.map((n) => n.title),
    ).toEqual(['Laptop: 50% of the goal saved']);
    expect(finance.savings.detail(goal.id).goal.balance).toBe('20000.00');
  });
});

describe('nutrition in the Claude edition', () => {
  const D = '2026-12-15';

  it('logs snapshots into month documents and adds up the day against targets', async () => {
    const { store, backend } = await setup();
    const nutrition = new LocalNutritionService(store);
    const food = await nutrition.createFood({
      name: 'White rice',
      brand: null,
      state: 'COOKED',
      servingLabel: '1 cup (158 g)',
      nutrition: { kcal: 205, protein: 4.3, carbs: 44.5, fat: 0.4, fiber: 0.6 },
      source: 'LABEL',
    });
    const entry = await nutrition.addLog(
      foodLogInputSchema.parse({
        kind: 'FOOD',
        date: D,
        meal: 'LUNCH',
        foodId: food.id,
        servings: '1.5',
      }),
    );
    expect(entry.nutrition).toEqual({ kcal: 308, protein: 6.5, carbs: 66.8, fat: 0.6, fiber: 0.9 });
    expect(entry.servings).toBe('1.5');
    // Stored in the month document, not one document per entry.
    expect([...backend.docs.foodlogs.keys()]).toEqual(['2026-12']);

    // Editing or deleting the food leaves the logged entry as it was.
    await nutrition.updateFood(food.id, {
      name: 'Changed',
      nutrition: { kcal: 1, protein: 0, carbs: 0, fat: 0, fiber: 0 },
    });
    await nutrition.removeFood(food.id);

    await nutrition.setTargets({
      kcal: 2000,
      protein: 80,
      carbs: null,
      fat: null,
      fiber: 25,
      waterMl: 2000,
    });
    await nutrition.addWater({ date: D, ml: 500 });
    const day = nutrition.day(D);
    expect(day.entries.map((e) => e.name)).toEqual(['White rice']);
    expect(day.totals.kcal).toBe(308);
    expect(day.remaining).toEqual({
      kcal: 1692,
      protein: 73.5,
      carbs: null,
      fat: null,
      fiber: 24.1,
      waterMl: 1500,
    });
    expect(day.includesEstimates).toBe(false);

    await nutrition.removeLog(entry.id);
    expect(nutrition.day(D).entries).toHaveLength(0);
    expect(
      (backend.docs.foodlogs.get('2026-12')!.items as Record<string, unknown>)[entry.id],
    ).toBeNull();
    expect((await apiError(nutrition.removeLog(entry.id))).status).toBe(404);
  });

  it('refuses recipes without nutrition and averages the week over logged days', async () => {
    const { store, settings } = await setup();
    const recipes = new LocalRecipeService(store);
    const nutrition = new LocalNutritionService(store);
    const plain = await recipes.create({
      name: 'Plain',
      category: 'main',
      difficulty: 'BEGINNER',
      servings: 1,
      prepMinutes: 0,
      cookMinutes: 0,
      equipment: [],
      favorite: false,
      ingredients: [{ name: 'Egg' }],
      steps: [{ text: 'Boil.' }],
    } as never);
    const refused = await apiError(
      nutrition.addLog(
        foodLogInputSchema.parse({
          kind: 'RECIPE',
          date: D,
          meal: 'DINNER',
          recipeId: plain.id,
          servings: '1',
        }),
      ),
    );
    expect(refused.code).toBe('VALIDATION_ERROR');

    const manual = (date: string, kcal: number) =>
      nutrition.addLog(
        foodLogInputSchema.parse({
          kind: 'MANUAL',
          date,
          meal: 'LUNCH',
          name: 'Meal',
          servings: '1',
          nutrition: { kcal, protein: 10, carbs: 10, fat: 10, fiber: 1 },
          nutritionSource: 'ESTIMATE',
        }),
      );
    await manual('2026-12-14', 1800);
    await manual('2026-12-16', 2100);
    await manual('2026-12-16', 100);
    const week = nutrition.week(D, settings.weekStartsOn());
    expect(week.start).toBe('2026-12-14');
    expect(week.daysLogged).toBe(2);
    expect(week.averages.kcal).toBe(2000);
    expect(nutrition.day('2026-12-16').includesEstimates).toBe(true);
  });
});

describe('meal planner in the Claude edition', () => {
  const D = '2026-12-15';
  const adobo = recipeInputSchema.parse({
    name: 'Chicken adobo',
    category: 'main',
    servings: 4,
    nutrition: { kcal: 420, protein: 32.5, carbs: 6, fat: 28.2, fiber: 0.5 },
    nutritionSource: 'ESTIMATE',
    ingredients: [
      { name: 'Chicken thighs', quantity: '1', unit: 'kg', estimatedCost: '280' },
      { name: 'Garlic', quantity: '6', unit: 'clove', estimatedCost: '12' },
    ],
    steps: [{ text: 'Cook.' }],
  });

  async function kitchen() {
    const base = await setup();
    const recipes = new LocalRecipeService(base.store);
    const nutrition = new LocalNutritionService(base.store);
    const plans = new LocalMealPlanService(base.store, nutrition);
    return { ...base, recipes, nutrition, plans };
  }

  it('plans with estimates, and logs nutrition only when confirmed, once', async () => {
    const { recipes, nutrition, plans, backend } = await kitchen();
    const recipe = await recipes.create(adobo);
    const plan = await plans.create(
      mealPlanInputSchema.parse({ date: D, meal: 'DINNER', recipeId: recipe.id, servings: '2' }),
    );
    expect(plan).toMatchObject({ estimatedCost: '146.00', nutrition: { kcal: 840 } });
    expect([...backend.docs.mealplans.keys()]).toEqual(['2026-12']);
    expect(nutrition.day(D).entries).toHaveLength(0);

    const { entry } = await plans.markEaten(plan.id, { servings: '1.5', logNutrition: true });
    expect(entry).toMatchObject({ kind: 'MEAL_PLAN', nutrition: { kcal: 630 } });
    expect(nutrition.day(D).totals.kcal).toBe(630);
    expect(
      (await apiError(plans.markEaten(plan.id, { servings: '1', logNutrition: true }))).status,
    ).toBe(409);
    expect(nutrition.day(D).entries).toHaveLength(1);

    await plans.undo(plan.id);
    expect(nutrition.day(D).entries).toHaveLength(0);
    expect(plans.range({ from: D, to: D }).items[0]).toMatchObject({
      status: 'PLANNED',
      foodLogId: null,
    });
  });

  it('builds the grocery list and keeps plans when a recipe is deleted', async () => {
    const { recipes, plans } = await kitchen();
    const recipe = await recipes.create(adobo);
    await plans.create(
      mealPlanInputSchema.parse({ date: D, meal: 'DINNER', recipeId: recipe.id, servings: '2' }),
    );
    await plans.create(
      mealPlanInputSchema.parse({ date: D, meal: 'LUNCH', title: 'Leftovers', servings: '1' }),
    );
    const g = plans.groceries({ from: D, to: D });
    expect(g.items.map((i) => [i.name, i.quantity, i.estimatedCost])).toEqual([
      ['Chicken thighs', '0.5', '140.00'],
      ['Garlic', '3', '6.00'],
    ]);
    expect(g).toMatchObject({ recipeMeals: 1, otherMeals: 1, estimatedCost: '146.00' });

    await recipes.remove(recipe.id);
    const items = plans.range({ from: D, to: D }).items;
    expect(items.find((i) => i.meal === 'DINNER')).toMatchObject({
      title: 'Chicken adobo',
      recipeId: null,
      nutrition: null,
    });
  });
});

describe('groceries in the Claude edition', () => {
  const D = '2026-12-15';

  async function groceries() {
    const base = await setup();
    const nutrition = new LocalNutritionService(base.store);
    const plans = new LocalMealPlanService(base.store, nutrition);
    const g = new LocalGroceryService(
      base.store,
      base.finance.transactions,
      plans,
      base.notifications,
    );
    return { ...base, g };
  }

  it('records one expense on confirmation, never from estimates, and fills inventory', async () => {
    const { g, finance, backend } = await groceries();
    const { list, items } = await g.createList(
      shoppingListInputSchema.parse({
        name: 'Market',
        items: [
          { name: 'Eggs', quantity: '12', unit: 'piece', estimatedPrice: '96', location: 'FRIDGE' },
          { name: 'Rice', quantity: '2', unit: 'kg', estimatedPrice: '110' },
        ],
      }),
    );
    expect(list.estimatedTotal).toBe('206.00');
    expect(
      finance.transactions.list({ month: '2026-12', page: 1, pageSize: 50 } as never).items,
    ).toHaveLength(0);
    await g.updateItem(items[0]!.id, { purchased: true, actualPrice: '102.50' });
    const res = await g.complete(list.id, {
      date: D,
      recordExpense: true,
      amount: '102.50',
      addToInventory: true,
    });
    expect(res.transaction).toMatchObject({ amount: '102.50', category: 'groceries' });
    expect(res.inventoryUpdated).toBe(1);
    expect(
      (
        await apiError(
          g.complete(list.id, {
            date: D,
            recordExpense: true,
            amount: '1.00',
            addToInventory: false,
          }),
        )
      ).status,
    ).toBe(409);
    expect(backend.docs.transactions.get('2026-12')).toBeDefined();
    expect(g.inventory({}).items.map((i) => [i.name, i.quantity, i.location])).toEqual([
      ['Eggs', '12', 'FRIDGE'],
    ]);
  });

  it('never lets stock go below zero, warns once when low, and deducts a cooked recipe', async () => {
    const { g, notifications, store } = await groceries();
    const oil = await g.createStock(
      inventoryItemInputSchema.parse({
        name: 'Cooking oil',
        location: 'PANTRY',
        quantity: '1',
        unit: 'l',
        lowStockAt: '0.25',
      }),
    );
    const used = await g.adjust(oil.id, { reason: 'USED', quantity: '0.8', date: D });
    expect(used).toMatchObject({ quantity: '0.2', lowStock: true });
    const after = await g.adjust(oil.id, { reason: 'DISCARDED', quantity: '9', date: D });
    expect(after.quantity).toBe('0');
    expect(
      notifications.list({ unreadOnly: false, page: 1, pageSize: 10 }).items.map((n) => n.title),
    ).toEqual(['Running low: Cooking oil']);
    expect(g.usage(oil.id).map((u) => u.change)).toEqual(['-0.2', '-0.8', '1']);

    const recipes = new LocalRecipeService(store);
    const recipe = await recipes.create(
      recipeInputSchema.parse({
        name: 'Fried rice',
        category: 'rice-noodles',
        servings: 2,
        ingredients: [
          { name: 'Cooking oil', quantity: '0.05', unit: 'l' },
          { name: 'Rice', quantity: '3', unit: 'cup' },
        ],
        steps: [{ text: 'Fry.' }],
      }),
    );
    await g.adjust(oil.id, { reason: 'ADDED', quantity: '1', date: D });
    const cooked = await g.useRecipe({ recipeId: recipe.id, servings: '2', date: D });
    expect(cooked.used.map((u) => [u.name, u.quantity])).toEqual([['Cooking oil', '0.05']]);
    expect(cooked.missing).toEqual([{ name: 'Rice', unit: 'cup', short: '3' }]);
  });
});

describe('household in the Claude edition', () => {
  it('ticks a due date once (one document per month), shows overdue, reminds unless done', async () => {
    const { store, backend } = await setup();
    const hh = new LocalHouseholdService(store);
    const now = new Date('2026-12-15T02:00:00Z'); // Tuesday 10:00 in Manila
    const chore = await hh.create(
      choreInputSchema.parse({
        title: 'Laundry',
        category: 'laundry',
        frequency: 'WEEKLY',
        weekdays: [1],
        startDate: '2026-12-01',
        reminderTime: '09:00',
      }),
      now,
    );
    expect(chore).toMatchObject({
      scheduleText: 'Every Monday',
      overdueSince: '2026-12-14',
      nextDue: '2026-12-21',
    });
    const agenda = hh.agenda({ from: '2026-12-15', to: '2026-12-21' }, now);
    expect(agenda.overdue.map((o) => o.date)).toEqual(['2026-12-14']);

    await hh.complete(chore.id, { date: '2026-12-14' }, now);
    expect([...backend.docs.chorelog.keys()]).toEqual(['2026-12']);
    expect((await apiError(hh.complete(chore.id, { date: '2026-12-14' }, now))).status).toBe(409);
    expect((await apiError(hh.complete(chore.id, { date: '2026-12-15' }, now))).status).toBe(400);
    expect(hh.list(now)[0]).toMatchObject({ overdueSince: null, lastDone: '2026-12-14' });

    // 09:00 Manila on Monday Dec 21 = 01:00 UTC.
    const window = [new Date('2026-12-21T00:30:00Z'), new Date('2026-12-21T01:30:00Z')] as const;
    expect(hh.notices(...window).map((n) => n.dedupeKey)).toEqual([`chore:${chore.id}:2026-12-21`]);
    await hh.complete(chore.id, { date: '2026-12-21' }, now);
    expect(hh.notices(...window)).toEqual([]);
    await hh.undo(chore.id, '2026-12-21', now);
    expect(hh.history(chore.id).map((h) => h.dueDate)).toEqual(['2026-12-14']);
  });
});

describe('habits and goals in the Claude edition', () => {
  it('keeps one check-in per day, computes streaks, and counts a linked habit in a goal', async () => {
    const { store, settings, backend } = await setup();
    const hb = new LocalHabitService(store, settings);
    const now = new Date('2026-12-15T02:00:00Z'); // Tuesday in Manila
    const habit = await hb.createHabit(
      habitInputSchema.parse({
        name: 'Walk',
        area: 'exercise',
        target: 'DAILY',
        startDate: '2026-12-01',
      }),
      now,
    );
    for (const d of ['2026-12-12', '2026-12-13', '2026-12-14']) {
      await hb.checkin(habit.id, { date: d, status: 'DONE' }, now);
    }
    await hb.checkin(habit.id, { date: '2026-12-14', status: 'DONE' }, now);
    expect([...backend.docs.habitlog.keys()]).toEqual(['2026-12']);
    expect(hb.habits(now)[0]).toMatchObject({ today: 'OPEN', streak: { current: 3, unit: 'day' } });
    expect(
      (await apiError(hb.checkin(habit.id, { date: '2026-12-16', status: 'DONE' }, now))).status,
    ).toBe(400);

    const goal = await hb.createGoal(
      goalInputSchema.parse({
        title: 'Walks',
        unit: 'walks',
        target: '5',
        period: 'WEEKLY',
        startDate: '2026-12-01',
        habitId: habit.id,
      }),
      now,
    );
    // Monday 14 counts this week; Saturday 12 and Sunday 13 were last week.
    expect(goal).toMatchObject({ progress: '1', percent: 20 });
    const detail = await hb.addEntry(goal.id, { date: '2026-12-15', amount: '1.5' }, now);
    expect(detail.goal.progress).toBe('2.5');
    expect(detail.history[1]).toMatchObject({ from: '2026-12-07', progress: '2' });
    expect(hb.calendar(habit.id, '2026-12', now).done).toBe(3);
  });
});

describe('sleep in the Claude edition', () => {
  const now = new Date('2026-12-15T02:00:00Z'); // Tuesday 10:00 in Manila
  const night = (date: string, bedtime: string, wakeTime: string, extra: object = {}) =>
    sleepLogInputSchema.parse({ date, bedtime, wakeTime, ...extra });

  it('records a night across midnight once per date, in a month document', async () => {
    const { store, backend } = await setup();
    const sl = new LocalSleepService(store);
    const log = await sl.create(
      night('2026-12-15', '23:30', '07:00', { asleepTime: '23:50', awakeMinutes: 10, notes: 'ok' }),
      now,
    );
    expect(log).toMatchObject({ inBedMinutes: 450, sleepMinutes: 420, notes: 'ok', stages: null });
    expect(log.bedAt).toBe('2026-12-14T15:30:00.000Z');
    expect([...backend.docs.sleeplogs.keys()]).toEqual(['2026-12']);
    expect((await apiError(sl.create(night('2026-12-15', '22:00', '06:00'), now))).status).toBe(
      409,
    );
    expect((await apiError(sl.create(night('2026-12-16', '22:00', '06:00'), now))).status).toBe(
      400,
    );

    // Moving the night to another month moves its document entry; the old date is free again.
    await sl.update(log.id, { date: '2026-11-30' }, now);
    expect(backend.docs.sleeplogs.get('2026-12')?.items).toEqual({ [log.id]: null });
    const again = await sl.create(night('2026-12-15', '22:00', '06:00'), now);
    expect(again.id).not.toBe(log.id);
    expect(sl.list({ from: '2026-11-01' }, now).map((l) => l.date)).toEqual([
      '2026-12-15',
      '2026-11-30',
    ]);
  });

  it('imports a file in one write per month, skips taken dates, and deletes the import', async () => {
    const { store, backend } = await setup();
    const sl = new LocalSleepService(store);
    await sl.create(night('2026-12-14', '23:00', '07:00'), now);
    const before = backend.writes;
    const result = await sl.importCsv(
      {
        sourceName: 'Watch',
        fileName: 'sleep.csv',
        content: [
          'date,bedtime,wake,rem_minutes',
          '2026-11-29,23:00,06:30,90',
          '2026-11-30,23:15,06:45,',
          '2026-12-13,22:45,06:15,80',
          '2026-12-14,23:00,07:00,',
          '2026-12-20,23:00,07:00,',
          'nope,23:00,07:00,',
        ].join('\n'),
      },
      now,
    );
    expect(result.created).toBe(3);
    expect(result.skipped.map((s) => s.reason)).toEqual([
      'The date must look like 2026-12-15',
      'A night is already recorded for this date',
      'The date is in the future',
    ]);
    // The import record, then November and December: three writes.
    expect(backend.writes - before).toBe(3);
    const imported = sl.list({ from: '2026-11-01' }, now).find((l) => l.date === '2026-11-29');
    expect(imported?.stages).toEqual({ remMinutes: 90, deepMinutes: null, lightMinutes: null });

    await sl.removeImport(result.import.id);
    expect(sl.list({ from: '2026-11-01' }, now).map((l) => l.date)).toEqual(['2026-12-14']);
    expect(sl.imports()).toEqual([]);
  });

  it('reminds at the set time on the chosen days, and feeds analytics and the widget', async () => {
    const { store, schedules } = await setup();
    const sl = new LocalSleepService(store);
    const r = await sl.createReminder(
      sleepReminderInputSchema.parse({ kind: 'BEDTIME', time: '22:30', weekdays: [2] }),
      now,
    );
    // 22:30 Manila on Tuesday Dec 15 = 14:30 UTC.
    const window = [new Date('2026-12-15T14:00:00Z'), new Date('2026-12-15T15:00:00Z')] as const;
    expect(sl.notices(...window).map((n) => n.dedupeKey)).toEqual([`sleep:${r.id}:2026-12-15`]);
    await sl.updateReminder(r.id, { enabled: false });
    expect(sl.notices(...window)).toEqual([]);

    for (const [date, wake] of [
      ['2026-12-13', '06:00'],
      ['2026-12-14', '07:00'],
      ['2026-12-15', '06:30'],
    ] as const) {
      await sl.create(night(date, '23:00', wake), now);
    }
    expect((await apiError(sl.setGoal({ windDownRoutineId: 'nope' }))).status).toBe(400);
    const routine = await schedules.create(
      event({
        kind: 'ROUTINE',
        routinePeriod: 'EVENING',
        title: 'Wind down',
        startTime: '22:00',
        endTime: '22:30',
        recurrence: { frequency: 'DAILY', interval: 1 },
      }),
      now,
    );
    const goal = await sl.setGoal({ durationMinutes: 450, windDownRoutineId: routine.schedule.id });
    expect(goal).toMatchObject({ durationMinutes: 450, windDownRoutineTitle: 'Wind down' });
    expect(sl.widget(now)).toMatchObject({
      lastNight: { sleepMinutes: 450 },
      nights: 3,
      goalMinutes: 450,
    });
  });
});

describe('health in the Claude edition', () => {
  const now = new Date('2026-12-15T02:00:00Z'); // Tuesday 10:00 in Manila
  const answer = {
    summary: 'A sore throat for two days.',
    followUpQuestions: ['Do you have a cough?'],
    possibleCauses: [{ name: 'A cold', explanation: 'Common and usually mild.' }],
    warningSigns: ['Trouble swallowing'],
    careLevel: 'ROUTINE',
    careAdvice: 'Rest. Take 2 tablets every 6 hours.',
    selfCare: ['Warm drinks'],
    appointmentSummary: 'Sore throat for two days.',
    uncertainty: 'This may be wrong.',
  };
  function withAi(ai: LocalHealthAi | null) {
    return async () => ai;
  }
  const check = (input: object, conversationId: string | null = null) =>
    healthCheckSchema.parse({ conversationId, input: { symptom: 'Sore throat', ...input } });

  it('keeps readings in month documents, refuses future ones, and deletes everything on request', async () => {
    const { store, backend } = await setup();
    const hl = new LocalHealthService(store, withAi(null));
    const r = await hl.create(
      'readings',
      healthReadingSchema.parse({
        type: 'TEMPERATURE',
        value: '38.4',
        date: '2026-12-14',
        time: '21:00',
      }),
      now,
    );
    expect(r.data).toMatchObject({ value: '38.4', takenAt: '2026-12-14T13:00:00.000Z' });
    expect([...backend.docs.healthreadings.keys()]).toEqual(['2026-12']);
    expect(
      (
        await apiError(
          hl.create(
            'readings',
            healthReadingSchema.parse({
              type: 'HEART_RATE',
              value: '70',
              date: '2026-12-16',
              time: '08:00',
            }),
            now,
          ),
        )
      ).status,
    ).toBe(400);
    await hl.create(
      'symptoms',
      healthSymptomSchema.parse({ name: 'Cough', startedOn: '2026-12-13' }),
      now,
    );
    await hl.create('medications', healthMedicationSchema.parse({ name: 'Inhaler' }), now);
    expect(hl.widget(now)).toMatchObject({ ongoingSymptoms: 1, activeMedications: 1 });
    expect(hl.report({ kinds: ['readings'], from: '2026-12-01', to: '2026-12-15' })).toContain(
      'Reading,2026-12-14,Temperature,38.4 °C,you',
    );
    await hl.removeEverything();
    expect(hl.list('readings')).toEqual([]);
    expect(hl.list('symptoms')).toEqual([]);
    expect(backend.docs.healthreadings.get('2026-12')?.items).toEqual({ [r.id]: null });
  });

  it('stops at emergency signs without asking Claude, and needs consent before using it', async () => {
    const { store } = await setup();
    const prompts: string[] = [];
    const hl = new LocalHealthService(
      store,
      withAi({
        async complete(p) {
          prompts.push(p.user);
          return answer;
        },
      }),
    );
    const emergency = await hl.check(check({ symptom: 'hirap huminga at sakit sa dibdib' }), now);
    expect(emergency).toMatchObject({ aiStatus: 'STOPPED_FOR_SAFETY', careLevel: 'EMERGENCY' });
    expect(emergency.emergency).toMatchObject({ number: '911' });
    expect((await hl.check(check({}), now)).aiStatus).toBe('NO_CONSENT');
    expect(prompts).toEqual([]);

    await hl.setConsent({ kind: 'AI_PROCESSING', granted: true }, now);
    const later = new Date(now.getTime() + 60_000);
    const first = await hl.check(check({ duration: { amount: 2, unit: 'DAYS' } }), later);
    expect(first).toMatchObject({ source: 'AI', careAdvice: 'Rest.', removedStatements: 1 });
    expect(prompts[0]).toContain('How long: 2 days');
    const second = await hl.check(
      check(
        { answers: [{ question: 'Do you have a cough?', answer: 'No' }] },
        first.conversationId,
      ),
      later,
    );
    expect(second.conversationId).toBe(first.conversationId);
    expect(hl.conversation(first.conversationId).messages).toHaveLength(4);
    expect(hl.conversations()[0]).toMatchObject({ title: 'Sore throat', lastCareLevel: 'ROUTINE' });
  });

  it('falls back to the rules when Claude refuses, and reminds about appointments without details', async () => {
    const { store } = await setup();
    const hl = new LocalHealthService(
      store,
      withAi({
        async complete() {
          throw Object.assign(new Error('no'), { code: 'not_granted' });
        },
      }),
    );
    await hl.setConsent({ kind: 'AI_PROCESSING', granted: true }, now);
    expect(await hl.check(check({}), now)).toMatchObject({
      source: 'RULES',
      aiStatus: 'UNAVAILABLE',
    });

    const appt = await hl.create(
      'appointments',
      healthAppointmentSchema.parse({
        title: 'Cardiology',
        date: '2026-12-16',
        time: '14:00',
        remindMinutesBefore: 60,
      }),
      now,
    );
    // 13:00 Manila on Dec 16 = 05:00 UTC.
    const notices = hl.notices(new Date('2026-12-16T04:30:00Z'), new Date('2026-12-16T05:30:00Z'));
    expect(notices.map((n) => n.dedupeKey)).toEqual([
      `health-appt:${appt.id}:2026-12-16T06:00:00.000Z:60`,
    ]);
    expect(JSON.stringify(notices)).not.toContain('Cardiology');
  });
});
