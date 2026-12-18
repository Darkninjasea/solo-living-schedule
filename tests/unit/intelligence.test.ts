import { describe, expect, it } from 'vitest';
import {
  AUTOMATIONS,
  automationForNotification,
  buildRecommendations,
  buildReport,
  createAssistantTools,
  dueAutomationRuns,
  keepSupportedSentences,
  matchRecipesToStock,
  nextAutomationRun,
  quickAnswer,
  reportNumbers,
  reportPeriod,
  resolveAutomationRules,
  runAutomation,
  sameFood,
  shiftReportPeriod,
  type AutomationRunState,
  type BillDTO,
  type BudgetResponse,
  type HabitDTO,
  type IntelligenceSource,
  type InventoryItemDTO,
  type RecipeDTO,
  type SleepLogDTO,
  type TaskDTO,
  type TransactionDTO,
} from '@sls/shared';
import { parseAiRecipeIdeas, parseAssistantAction, parseFoodPhotoResult } from '@sls/validation';

const TZ = 'Asia/Manila';
// Tuesday 15 December 2026, 10:00 in Manila
const NOW = new Date('2026-12-15T02:00:00Z');

const tx = (
  date: string,
  type: 'INCOME' | 'EXPENSE',
  amount: string,
  category: string,
  name = category,
) =>
  ({
    id: `${date}-${amount}`,
    type,
    amount,
    category,
    categoryName: name,
    date,
  }) as unknown as TransactionDTO;

const budget = (
  over: Partial<BudgetResponse['status']> = {},
  lines: BudgetResponse['lines'] = [],
) =>
  ({
    month: '2026-12',
    configured: true,
    lines,
    status: {
      remaining: '5000.00',
      percentUsed: 50,
      overspent: false,
      spentLiving: '5000.00',
      availableLiving: '10000.00',
      leftToday: '300.00',
      dailyAllowance: '300.00',
      ...over,
    },
  }) as unknown as BudgetResponse;

const sleep = (date: string, minutes: number, bedtime = '23:00', wakeTime = '06:30') =>
  ({
    id: date,
    date,
    bedtime,
    wakeTime,
    sleepMinutes: minutes,
    quality: 3,
  }) as unknown as SleepLogDTO;

const task = (over: Partial<TaskDTO>): TaskDTO =>
  ({
    id: over.title ?? 't',
    title: 't',
    priority: 'MEDIUM',
    dueDate: null,
    dueTime: null,
    completedAt: null,
    overdue: false,
    category: null,
    createdAt: '2026-12-01T00:00:00Z',
    ...over,
  }) as TaskDTO;

const habit = (over: Partial<HabitDTO>): HabitDTO =>
  ({
    id: over.name ?? 'h',
    name: 'Walk',
    target: 'DAILY',
    timesPerWeek: 7,
    today: 'OPEN',
    streak: { current: 0, best: 0, unit: 'day' },
    week: { done: 0, target: 7 },
    ruleText: 'Every day',
    ...over,
  }) as HabitDTO;

const stock = (name: string, over: Partial<InventoryItemDTO> = {}): InventoryItemDTO =>
  ({
    id: name,
    name,
    location: 'FRIDGE',
    quantity: '1',
    unit: null,
    lowStock: false,
    expiry: null,
    expiresOn: null,
    daysToExpiry: null,
    ...over,
  }) as InventoryItemDTO;

const recipe = (name: string, ingredients: Array<[string, string | null]>): RecipeDTO =>
  ({
    id: name,
    name,
    category: 'main',
    difficulty: 'BEGINNER',
    servings: 2,
    prepMinutes: 10,
    cookMinutes: 30,
    ingredients: ingredients.map(([n, q]) => ({
      name: n,
      quantity: q,
      unit: null,
      estimatedCost: q ? '20.00' : null,
    })),
  }) as unknown as RecipeDTO;

function source(data: Partial<Record<keyof IntelligenceSource, unknown>> = {}): IntelligenceSource {
  const get =
    <T>(key: keyof IntelligenceSource, fallback: T) =>
    async () =>
      (key in data ? data[key] : fallback) as T;
  return {
    timeZone: TZ,
    weekStartsOn: 1,
    transactions: async (from: string, to: string) =>
      ((data.transactions as TransactionDTO[]) ?? []).filter((t) => t.date >= from && t.date <= to),
    budget: get('budget', budget()),
    bills: get('bills', []),
    billPayments: get('billPayments', []),
    savingsGoals: get('savingsGoals', []),
    savingsEntries: get('savingsEntries', []),
    sleepLogs: async (from: string, to: string) =>
      ((data.sleepLogs as SleepLogDTO[]) ?? []).filter((s) => s.date >= from && s.date <= to),
    sleepGoal: get('sleepGoal', {
      durationMinutes: 480,
      bedtime: '22:30',
      wakeTime: '06:30',
      windDownRoutineId: null,
      windDownRoutineTitle: null,
      wakeRoutineId: null,
      wakeRoutineTitle: null,
    }),
    nutritionDays: get('nutritionDays', []),
    nutritionTargets: get('nutritionTargets', { kcal: 2000, protein: 60 }),
    mealPlans: get('mealPlans', []),
    tasks: get('tasks', []),
    occurrences: get('occurrences', []),
    habits: get('habits', []),
    habitDays: get('habitDays', []),
    inventory: get('inventory', []),
    shoppingLists: get('shoppingLists', []),
    recipes: get('recipes', []),
  } as unknown as IntelligenceSource;
}

describe('report periods', () => {
  it('builds weeks from Monday and months by calendar', () => {
    expect(reportPeriod('weekly', '2026-12-15', 1)).toMatchObject({
      from: '2026-12-14',
      to: '2026-12-20',
      days: 7,
    });
    expect(reportPeriod('monthly', '2026-02-10')).toMatchObject({
      from: '2026-02-01',
      to: '2026-02-28',
      days: 28,
    });
    expect(reportPeriod('daily', '2026-12-15').label).toContain('December');
    const prev = shiftReportPeriod(reportPeriod('monthly', '2026-03-31'), -1);
    expect(prev).toMatchObject({ from: '2026-02-01', to: '2026-02-28' });
  });
});

describe('buildReport', () => {
  it('calculates from records only and lists what is missing', async () => {
    const src = source({
      transactions: [
        tx('2026-12-14', 'INCOME', '20000.00', 'salary'),
        tx('2026-12-14', 'EXPENSE', '1500.00', 'groceries', 'Groceries'),
        tx('2026-12-15', 'EXPENSE', '500.00', 'food', 'Food'),
        tx('2026-12-15', 'EXPENSE', '2000.00', 'electricity', 'Electricity'),
        tx('2026-12-01', 'EXPENSE', '999.00', 'food'), // outside the week
      ],
      sleepLogs: [sleep('2026-12-14', 420, '23:30'), sleep('2026-12-15', 480, '22:30')],
      tasks: [
        task({ title: 'a', dueDate: '2026-12-14', completedAt: '2026-12-14T03:00:00Z' }),
        task({ title: 'b', dueDate: '2026-12-15', overdue: false }),
        task({ title: 'c', overdue: true }),
      ],
    });
    const r = await buildReport(src, 'weekly', '2026-12-15', NOW);
    expect(r.finance).toMatchObject({
      income: '20000.00',
      expenses: '4000.00',
      net: '16000.00',
      groceries: '1500.00',
      eatingOut: '500.00',
      homeAndUtilities: '2000.00',
    });
    expect(r.finance.byCategory[0]).toMatchObject({ category: 'electricity', percent: 50 });
    expect(r.sleep).toMatchObject({
      nights: 2,
      avgSleepMinutes: 450,
      nightsMeetingGoal: 1,
      usualBedtime: '23:00',
    });
    expect(r.productivity).toMatchObject({
      tasksCompleted: 1,
      tasksDue: 2,
      tasksDueDoneOnTime: 1,
      overdueNow: 1,
    });
    expect(r.daysElapsed).toBe(2);
    expect(r.complete).toBe(false);
    expect(r.gaps).toContain('No food logged');
    expect(r.gaps).not.toContain('No sleep logged');
    expect(r.nutrition.avgKcal).toBeNull();
  });

  it('only keeps AI sentences whose numbers are in the report', async () => {
    const r = await buildReport(
      source({ transactions: [tx('2026-12-14', 'EXPENSE', '1500.00', 'food')] }),
      'weekly',
      '2026-12-15',
      NOW,
    );
    const allowed = reportNumbers(r);
    const out = keepSupportedSentences(
      'You spent ₱1,500.00 this week. That is 37% more than usual! Keep it up.',
      allowed,
    );
    expect(out.text).toBe('You spent ₱1,500.00 this week. Keep it up.');
    expect(out.dropped).toBe(1);
  });
});

describe('recommendations', () => {
  it('says what each one is based on', async () => {
    const recs = await buildRecommendations(
      source({
        bills: [
          {
            id: 'b1',
            name: 'Meralco',
            amount: '2500.00',
            overdue: [],
            nextDue: { date: '2026-12-16', amount: '2500.00', status: 'due-soon', paymentId: null },
          } as unknown as BillDTO,
        ],
        tasks: [task({ title: 'Renew ID', overdue: true })],
        inventory: [
          stock('Eggs', { daysToExpiry: 1, expiresOn: '2026-12-16' }),
          stock('Rice', { lowStock: true }),
        ],
        recipes: [
          recipe('Tortang talong', [
            ['Egg', '2'],
            ['Eggplant', '1'],
          ]),
        ],
        sleepLogs: [sleep('2026-12-12', 360), sleep('2026-12-13', 380), sleep('2026-12-14', 370)],
      }),
      NOW,
    );
    const titles = recs.map((r) => r.title);
    expect(titles).toContain('Meralco is due in 1 day');
    expect(titles).toContain('1 task is overdue');
    expect(recs.find((r) => r.area === 'kitchen' && r.title.startsWith('Use'))?.basis).toContain(
      'Tortang talong',
    );
    expect(recs.find((r) => r.id.startsWith('sleep-goal'))?.basis).toContain('3 logged nights');
    expect(recs[0]!.priority).toBeLessThanOrEqual(recs.at(-1)!.priority);
  });

  it('matches food names loosely but not wrongly', () => {
    expect(sameFood('Eggs', 'egg')).toBe(true);
    expect(sameFood('chicken thigh', 'Chicken')).toBe(true);
    expect(sameFood('tomatoes', 'Tomato')).toBe(true);
    expect(sameFood('rice', 'rice vinegar')).toBe(true);
    expect(sameFood('pork', 'chicken')).toBe(false);
  });
});

describe('automation engine', () => {
  const rules = resolveAutomationRules([]);

  it('gates each reminder family', () => {
    expect(automationForNotification('BILL_OVERDUE')).toBe('bill-reminders');
    expect(automationForNotification('SAVINGS_MILESTONE')).toBeNull();
    expect(AUTOMATIONS.filter((a) => a.trigger === 'time')).toHaveLength(6);
  });

  it('runs once per day, retries with backoff and catches up recent misses', () => {
    const briefing = rules.filter((r) => r.kind === 'morning-briefing');
    // 10:00: 07:00 was 3 hours ago, within catch-up; late.
    const due = dueAutomationRuns(briefing, new Map(), NOW, TZ);
    expect(due).toEqual([
      expect.objectContaining({ runKey: 'morning-briefing:2026-12-15', late: true }),
    ]);
    const ok = new Map<string, AutomationRunState>([
      ['morning-briefing:2026-12-15', { status: 'SUCCEEDED', attempts: 1, finishedAt: NOW }],
    ]);
    expect(dueAutomationRuns(briefing, ok, NOW, TZ)).toEqual([]);
    const failed = new Map<string, AutomationRunState>([
      [
        'morning-briefing:2026-12-15',
        { status: 'FAILED', attempts: 1, finishedAt: new Date(NOW.getTime() - 60_000) },
      ],
    ]);
    expect(dueAutomationRuns(briefing, failed, NOW, TZ)).toEqual([]);
    expect(
      dueAutomationRuns(briefing, failed, new Date(NOW.getTime() + 5 * 60_000), TZ),
    ).toHaveLength(1);
    const exhausted = new Map<string, AutomationRunState>([
      ['morning-briefing:2026-12-15', { status: 'FAILED', attempts: 3, finishedAt: new Date(0) }],
    ]);
    expect(dueAutomationRuns(briefing, exhausted, NOW, TZ)).toEqual([]);
    // Nothing from before the owner started is caught up.
    expect(
      dueAutomationRuns(briefing, new Map(), NOW, TZ, new Date('2026-12-15T01:00:00Z')),
    ).toEqual([]);
    // 14:00 is more than 6 hours after 07:00: no catch-up.
    expect(dueAutomationRuns(briefing, new Map(), new Date('2026-12-15T06:00:00Z'), TZ)).toEqual(
      [],
    );
  });

  it('respects weekdays, disabled rules and the next run time', () => {
    const weekly = rules.find((r) => r.kind === 'weekly-report')!;
    expect(dueAutomationRuns([weekly], new Map(), NOW, TZ)).toEqual([]); // Tuesday
    expect(nextAutomationRun(weekly, NOW, TZ)?.toISOString()).toBe('2026-12-20T23:30:00.000Z');
    const off = resolveAutomationRules([
      { kind: 'morning-briefing', enabled: false, time: null, weekdays: null },
    ]);
    expect(
      dueAutomationRuns(off, new Map(), NOW, TZ).some((d) => d.kind === 'morning-briefing'),
    ).toBe(false);
  });

  it('builds messages from records and skips when there is nothing to say', async () => {
    const src = source({
      habits: [
        habit({ name: 'Read', today: 'OPEN', streak: { current: 4, best: 4, unit: 'day' } }),
        habit({ name: 'Walk', today: 'DONE' }),
      ],
      tasks: [task({ title: 'Pay rent', dueDate: '2026-12-15' })],
    });
    const h = await runAutomation('habit-reminder', src, NOW);
    expect(h.status).toBe('SUCCEEDED');
    expect(h.notification?.body).toContain('Read');
    expect(h.notification?.body).not.toContain('Walk');
    const none = await runAutomation(
      'habit-reminder',
      source({ habits: [habit({ today: 'DONE' })] }),
      NOW,
    );
    expect(none.status).toBe('SKIPPED');
    const b = await runAutomation('morning-briefing', src, NOW);
    expect(b.notification?.body).toContain('1 task due today');
    expect(b.notification?.body).toContain('₱300.00 left to spend today');
    expect(b.notification!.body.length).toBeLessThanOrEqual(500);
    const sleepNone = await runAutomation('weekly-sleep-summary', src, NOW);
    expect(sleepNone.status).toBe('SKIPPED');
    const report = await runAutomation('weekly-report', src, new Date('2026-12-21T00:00:00Z'));
    expect(report.report?.from).toBe('2026-12-14');
  });
});

describe('cooking guide', () => {
  it('ranks saved recipes by what is in stock and ignores staples', () => {
    const matches = matchRecipesToStock(
      [
        recipe('Adobo', [
          ['Chicken', '500'],
          ['Soy sauce', '60'],
          ['Vinegar', '60'],
          ['Salt', null],
          ['Garlic', '6'],
        ]),
        recipe('Sinigang', [
          ['Pork', '500'],
          ['Tamarind mix', '1'],
        ]),
      ],
      [
        stock('Chicken thighs', { daysToExpiry: 2 }),
        stock('Soy sauce'),
        stock('Garlic'),
        stock('Vinegar', { expiry: 'EXPIRED' }),
      ],
    );
    expect(matches[0]).toMatchObject({
      name: 'Adobo',
      coverage: 75,
      missing: ['Vinegar'],
      optional: ['Salt'],
      usesExpiring: ['Chicken thighs'],
    });
    expect(matches[0]!.estimatedCostPerServing).toBe('40.00');
    expect(matches[1]!.coverage).toBe(0);
  });

  it('accepts only AI recipes the library would accept, as estimates', () => {
    const { ideas } = parseAiRecipeIdeas({
      recipes: [
        {
          name: 'Ginisang sayote',
          category: 'vegetables',
          difficulty: 'BEGINNER',
          servings: 2,
          ingredients: [{ name: 'Sayote', quantity: 1, unit: 'pc', estimatedCost: 25 }],
          steps: [{ text: 'Sauté garlic.', timerMinutes: 2 }, 'Add sayote and simmer.'],
          nutritionEstimate: { kcal: 180.4, protein: 3.25 },
        },
        { name: 'Broken', ingredients: [], steps: [] },
      ],
    });
    expect(ideas).toHaveLength(1);
    const r = ideas[0]!.recipe;
    expect(r.nutritionSource).toBe('ESTIMATE');
    expect(r.nutrition).toMatchObject({ kcal: 180, protein: 3.3 });
    expect(r.ingredients[0]).toMatchObject({ unit: null, note: 'pc', estimatedCost: '25.00' });
    expect(r.steps).toHaveLength(2);
  });

  it('parses photo estimates with uncertainty kept', () => {
    const p = parseFoodPhotoResult({
      items: [
        { name: 'Rice', portion: '1 cup', grams: 158, kcal: 205, confidence: 'certain' },
        { kcal: 1 },
      ],
      notes: 'Oil not visible',
    });
    expect(p.items).toHaveLength(1);
    expect(p.items[0]).toMatchObject({ confidence: 'low', grams: 158 });
    expect(p.notes).toBe('Oil not visible');
  });
});

describe('assistant', () => {
  it('reads records through tools and only proposes changes', async () => {
    const proposals: unknown[] = [];
    const tools = createAssistantTools({
      src: source({ tasks: [task({ title: 'Call landlord', dueDate: '2026-12-15' })] }),
      now: NOW,
      includeHealth: false,
      async propose(type, input) {
        const parsed = parseAssistantAction(type, input);
        proposals.push(parsed);
        return { id: 'p1', summary: parsed.summary };
      },
    });
    const names = tools.map((t) => t.name);
    expect(names).not.toContain('get_sleep');
    expect(names.some((n) => /pay|delete|transaction|health/.test(n))).toBe(false);
    const today = (await tools.find((t) => t.name === 'get_today')!.execute({})) as {
      tasksDueToday: string[];
    };
    expect(today.tasksDueToday).toEqual(['Call landlord']);
    const ok = await tools
      .find((t) => t.name === 'propose_task')!
      .execute({ title: 'Buy bulbs', dueDate: '2026-12-16', notes: '' });
    expect(ok).toMatchObject({
      status: 'proposed',
      summary: 'Add task “Buy bulbs”, due 2026-12-16',
    });
    const bad = await tools
      .find((t) => t.name === 'propose_event')!
      .execute({ title: 'X', date: '2026-12-16', startTime: '10:00', endTime: '09:00' });
    expect(bad).toMatchObject({ status: 'invalid' });
    expect(proposals).toHaveLength(1);
    const report = (await tools
      .find((t) => t.name === 'get_report')!
      .execute({ kind: 'weekly' })) as Record<string, unknown>;
    expect(report).not.toHaveProperty('sleep');
  });

  it('answers quick questions without AI', async () => {
    const a = await quickAnswer('cook', source({ recipes: [] }), NOW);
    expect(a.lines).toEqual(['No recipes saved yet.']);
    const b = await quickAnswer('budget', source(), NOW);
    expect(b.lines[0]).toContain('₱5,000.00 left');
  });
});
