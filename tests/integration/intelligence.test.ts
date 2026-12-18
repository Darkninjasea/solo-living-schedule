import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  startOfWeek,
  todayLocal,
  zonedTimeToUtc,
  type AssistantMessageDTO,
  type AssistantTool,
  type ReportDTO,
} from '@sls/shared';
import {
  createAiProvider,
  type AiChatResult,
  type AiProvider,
} from '../../server/src/modules/intelligence/ai-provider.ts';
import { runAutomationsOnce } from '../../server/src/jobs/automations.job.ts';
import { runRemindersOnce } from '../../server/src/jobs/reminders.job.ts';
import {
  ApiClient,
  createHarness,
  login,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

type ChatScript = (opts: {
  system: string;
  messages: Array<{ role: string; content: string }>;
  tools: AssistantTool[];
}) => Promise<AiChatResult>;

/** A stand-in AI: JSON answers are set per test; chat runs a script that calls the real tools. */
class StubAi implements AiProvider {
  readonly name = 'anthropic' as const;
  readonly images = true;
  json_: unknown = null;
  prompts: Array<{ system: string; user: string; images?: unknown[] }> = [];
  script: ChatScript = async () => ({ text: 'Hello', used: [] });
  lastTools: string[] = [];
  async json(prompt: { system: string; user: string; images?: unknown[] }) {
    this.prompts.push(prompt);
    return this.json_;
  }
  async chat(opts: Parameters<ChatScript>[0]) {
    this.lastTools = opts.tools.map((t) => t.name);
    return this.script(opts);
  }
}

const tool = (opts: { tools: AssistantTool[] }, name: string) => {
  const t = opts.tools.find((x) => x.name === name);
  if (!t) throw new Error(`missing tool ${name}`);
  return t;
};

describe('Phase 6: reports, automations, assistant, cooking and photo estimates', () => {
  let h: TestHarness;
  let client: ApiClient;
  const ai = new StubAi();
  const today = todayLocal();

  beforeAll(() => {
    h = createHarness({}, { ai });
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    ai.json_ = null;
    ai.prompts = [];
    ai.script = async () => ({ text: 'Hello', used: [] });
    client = new ApiClient(h.app);
    await setupOwner(client);
  });
  afterAll(() => h.close());

  const enableAi = () => client.put('/ai/settings', { enabled: true });

  it('calculates reports from records and says what is missing', async () => {
    await client.post('/finance/transactions', {
      type: 'EXPENSE',
      amount: '350.00',
      category: 'groceries',
      date: today,
      description: 'Market',
    });
    await client.post('/tasks', { title: 'Done thing', dueDate: today });
    const res = await client.get('/reports/weekly');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const r = res.body.report as ReportDTO;
    expect(r.from).toBe(startOfWeek(today, 1));
    expect(r.finance).toMatchObject({ expenses: '350.00', groceries: '350.00', transactions: 1 });
    expect(r.productivity.tasksDue).toBe(1);
    expect(r.gaps).toEqual(expect.arrayContaining(['No sleep logged', 'No food logged']));
    const monthly = await client.get(`/reports?kind=monthly&date=${today}`);
    expect(monthly.body.report.kind).toBe('monthly');
    // A future date is treated as today.
    const future = await client.get(`/reports/daily?date=${addDays(today, 30)}`);
    expect(future.body.report.from).toBe(today);
    expect((await client.get('/reports/weekly?date=nope')).status).toBe(400);
  });

  it('keeps AI off until the owner turns it on, and is honest without a provider', async () => {
    const status = await client.get('/ai/status');
    expect(status.body.status).toMatchObject({
      available: true,
      enabled: false,
      healthAllowed: false,
    });
    const off = await client.post('/ai/chat', { message: 'Hi' });
    expect(off.status).toBe(403);
    expect(off.body.error.message).toContain('Settings');
    const on = await enableAi();
    expect(on.body.status).toMatchObject({ enabled: true });
    expect(on.body.status.decidedAt).not.toBeNull();

    const bare = createHarness({}, { ai: null });
    try {
      const other = new ApiClient(bare.app);
      // Same database: sign in as the owner created above.
      await login(other);
      const s = await other.get('/ai/status');
      expect(s.body.status).toMatchObject({ available: false, provider: null });
      const chat = await other.post('/ai/chat', { message: 'Hi' });
      expect(chat.status).toBe(503);
      expect(chat.body.error.message).toContain('Everything else works');
      // Quick answers work without any AI.
      const quick = await other.get('/ai/quick/today');
      expect(quick.status).toBe(200);
      expect(quick.body.answer.lines.length).toBeGreaterThan(0);
    } finally {
      await bare.close();
    }
  });

  it('lets the assistant read records and propose changes the owner confirms', async () => {
    await enableAi();
    await client.post('/tasks', { title: 'Call landlord', dueDate: today });
    ai.script = async (opts) => {
      const t = (await tool(opts, 'get_today').execute({})) as { tasksDueToday: string[] };
      const p = (await tool(opts, 'propose_task').execute({
        title: 'Buy light bulbs',
        dueDate: addDays(today, 1),
      })) as { status: string };
      const bad = (await tool(opts, 'propose_task').execute({ title: '' })) as { status: string };
      return {
        text: `Today you have: ${t.tasksDueToday.join(', ')}. ${p.status}/${bad.status}`,
        used: ['Today', 'Proposed a task'],
      };
    };
    const res = await client.post('/ai/chat', { message: 'What do I have today?' });
    expect(res.status).toBe(200);
    expect(ai.lastTools).not.toContain('get_sleep');
    const [userMsg, reply] = res.body.messages as AssistantMessageDTO[];
    expect(userMsg!.content).toBe('What do I have today?');
    expect(reply!.content).toBe('Today you have: Call landlord. proposed/invalid');
    expect(reply!.lookedAt).toEqual(['Today', 'Proposed a task']);
    expect(reply!.actions).toHaveLength(1);
    expect(reply!.actions[0]).toMatchObject({ type: 'create_task', status: 'PROPOSED' });

    // Sealed at rest
    const stored = await h.prisma.aiMessage.findUniqueOrThrow({ where: { id: reply!.id } });
    expect(stored.contentSealed).toMatch(/^v1\./);
    expect(stored.contentSealed).not.toContain('landlord');

    // Nothing changed until confirmed
    const before = await client.get('/tasks?status=all');
    expect(before.body.items.map((t: { title: string }) => t.title)).not.toContain(
      'Buy light bulbs',
    );
    const action = reply!.actions[0]!;
    const ok = await client.post(`/ai/messages/${reply!.id}/actions/${action.id}/confirm`);
    expect(ok.status).toBe(200);
    expect(ok.body.message.actions[0]).toMatchObject({
      status: 'CONFIRMED',
      result: 'Added task “Buy light bulbs”.',
    });
    const after = await client.get('/tasks?status=all');
    expect(after.body.items.map((t: { title: string }) => t.title)).toContain('Buy light bulbs');
    expect(
      (await client.post(`/ai/messages/${reply!.id}/actions/${action.id}/confirm`)).status,
    ).toBe(409);

    const list = await client.get('/ai/conversations');
    expect(list.body.items).toHaveLength(1);
    const detail = await client.get(`/ai/conversations/${res.body.conversation.id}`);
    expect(detail.body.messages).toHaveLength(2);
    expect((await client.delete(`/ai/conversations/${res.body.conversation.id}`)).status).toBe(204);
  });

  it('asks again when a proposed event overlaps, and offers sleep only with consent', async () => {
    await enableAi();
    const date = addDays(today, 2);
    await client.post('/schedules', {
      title: 'Dentist',
      startDate: date,
      startTime: '10:00',
      endDate: date,
      endTime: '11:00',
    });
    ai.script = async (opts) => {
      await tool(opts, 'propose_event').execute({
        title: 'Gym',
        date,
        startTime: '10:30',
        endTime: '11:30',
      });
      await tool(opts, 'propose_shopping_items').execute({
        newListName: 'Weekend',
        items: [{ name: 'Eggs', quantity: '12', unit: 'piece' }],
      });
      return { text: 'Proposed.', used: [] };
    };
    const res = await client.post('/ai/chat', { message: 'Plan my gym and groceries' });
    const reply = res.body.messages[1] as AssistantMessageDTO;
    const [event, items] = reply.actions;
    const first = await client.post(`/ai/messages/${reply.id}/actions/${event!.id}/confirm`);
    expect(first.body.message.actions[0]).toMatchObject({ status: 'PROPOSED' });
    expect(first.body.message.actions[0].result).toContain('Dentist');
    const second = await client.post(`/ai/messages/${reply.id}/actions/${event!.id}/confirm`);
    expect(second.body.message.actions[0].status).toBe('CONFIRMED');
    const dismissed = await client.post(`/ai/messages/${reply.id}/actions/${items!.id}/dismiss`);
    expect(dismissed.body.message.actions[1].status).toBe('DISMISSED');
    expect((await client.get('/groceries/lists')).body.items ?? []).toHaveLength(0);

    await client.post('/health/consents', { kind: 'AI_PROCESSING', granted: true });
    await client.post('/ai/chat', { message: 'How did I sleep?' });
    expect(ai.lastTools).toContain('get_sleep');
  });

  it('summarizes a report with AI but drops invented figures', async () => {
    await enableAi();
    const lastWeek = addDays(startOfWeek(today, 1), -7);
    await client.post('/finance/transactions', {
      type: 'EXPENSE',
      amount: '1200.00',
      category: 'food',
      date: lastWeek,
      description: 'Lunches',
    });
    ai.json_ = {
      summary: 'You spent ₱1,200.00 last week. That is 40% less than the week before.',
      highlights: ['Food was your only expense.', 'You saved ₱9,999.00.'],
    };
    const res = await client.post('/reports/summary', { kind: 'weekly', date: lastWeek });
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({
      summary: 'You spent ₱1,200.00 last week.',
      highlights: ['Food was your only expense.'],
      dropped: 2,
      includesSleep: false,
    });
    expect(ai.prompts[0]!.user).not.toContain('"sleep"');
    const history = await client.get('/reports/history');
    expect(history.body.items[0]).toMatchObject({ weekStart: lastWeek });
    expect(history.body.items[0].summary.summary).toBe('You spent ₱1,200.00 last week.');
    const row = await h.prisma.weeklyReport.findFirstOrThrow();
    expect(row.dataSealed).not.toContain('1200');
  });

  it('runs automations once, retries failures and lets the owner switch reminders off', async () => {
    const list = await client.get('/automations');
    expect(list.body.rules).toHaveLength(15);
    const briefing = list.body.rules.find((r: { kind: string }) => r.kind === 'morning-briefing');
    expect(briefing).toMatchObject({ enabled: true, time: '07:00', trigger: 'time' });
    expect(briefing.nextRunAt).not.toBeNull();

    const bad = await client.patch('/automations/bill-reminders', { time: '08:00' });
    expect(bad.status).toBe(400);
    const changed = await client.patch('/automations/morning-briefing', {
      time: '06:15',
      weekdays: [1, 2, 3, 4, 5],
    });
    expect(
      changed.body.rules.find((r: { kind: string }) => r.kind === 'morning-briefing'),
    ).toMatchObject({ time: '06:15', weekdays: [1, 2, 3, 4, 5] });

    const now = new Date();
    const manual = await client.post('/automations/morning-briefing/run');
    expect(manual.body.log).toMatchObject({ status: 'SUCCEEDED', manual: true });
    const notes = await client.get('/notifications');
    expect(notes.body.items[0]).toMatchObject({
      type: 'AUTOMATION',
      title: 'Your morning briefing',
    });

    // Scheduled run: evening review at 21:00 today, run at 21:05. Nothing scheduled before the
    // owner existed is caught up, so date the account back first.
    const early = zonedTimeToUtc(today, '21:05');
    await h.prisma.user.updateMany({ data: { createdAt: early } });
    await runAutomationsOnce(h.services, early);
    expect(await h.prisma.automationLog.count({ where: { manual: false } })).toBe(0);
    await h.prisma.scheduledJob.deleteMany();
    await h.prisma.user.updateMany({ data: { createdAt: new Date('2020-01-01T00:00:00Z') } });
    await client.patch('/automations/morning-briefing', { enabled: false });
    const at = new Date(early.getTime());
    const first = await runAutomationsOnce(h.services, at);
    expect(first.status).toBe('succeeded');
    const second = await runAutomationsOnce(h.services, new Date(at.getTime() + 60_000));
    expect(second.status).toBe('succeeded');
    const runs = await h.prisma.automationLog.findMany({ where: { manual: false } });
    expect(runs.filter((r) => r.kind === 'evening-review')).toHaveLength(1);
    expect(runs.find((r) => r.kind === 'habit-reminder')?.status).toBe('SKIPPED');

    // A failing run is recorded and retried later, not straight away.
    const original = h.services.intelligence.core.source.bind(h.services.intelligence.core);
    h.services.intelligence.core.source = async () => {
      throw new Error('database unavailable');
    };
    const date2 = addDays(today, 1);
    const at2 = zonedTimeToUtc(date2, '21:01');
    await runAutomationsOnce(h.services, at2);
    let failed = await h.prisma.automationLog.findFirstOrThrow({
      where: { runKey: `evening-review:${date2}` },
    });
    expect(failed).toMatchObject({ status: 'FAILED', attempts: 1, error: 'database unavailable' });
    h.services.intelligence.core.source = original;
    await runAutomationsOnce(h.services, new Date(at2.getTime() + 60_000));
    failed = await h.prisma.automationLog.findFirstOrThrow({
      where: { runKey: `evening-review:${date2}` },
    });
    expect(failed.attempts).toBe(1);
    await runAutomationsOnce(h.services, new Date(at2.getTime() + 6 * 60_000));
    const retried = await h.prisma.automationLog.findFirstOrThrow({
      where: { runKey: `evening-review:${date2}` },
    });
    expect(retried).toMatchObject({ status: 'SUCCEEDED', attempts: 2 });

    // Reminder families can be switched off.
    await client.patch('/automations/task-reminders', { enabled: false });
    const remindAt = new Date(Date.now() + 2 * 60_000);
    await client.post('/tasks', { title: 'Quiet task', remindAt: remindAt.toISOString() });
    await runRemindersOnce(h.services, new Date(remindAt.getTime() + 60_000));
    const reminders = await h.prisma.notification.findMany({ where: { type: 'TASK_REMINDER' } });
    expect(reminders).toHaveLength(0);
    expect(now).toBeInstanceOf(Date);
  });

  it('matches recipes to stock, suggests AI recipes as estimates and estimates photos', async () => {
    await client.post('/inventory', {
      name: 'Chicken',
      location: 'FRIDGE',
      quantity: '1',
      unit: 'kg',
    });
    await client.post('/recipes', {
      name: 'Chicken adobo',
      category: 'main',
      servings: 2,
      ingredients: [
        { name: 'Chicken', quantity: '0.5', unit: 'kg', estimatedCost: '120.00' },
        { name: 'Soy sauce', quantity: '60', unit: 'ml' },
        { name: 'Salt', quantity: null },
      ],
      steps: [{ text: 'Simmer until tender.', timerMinutes: 30 }],
    });
    const matches = await client.get('/cooking/matches');
    expect(matches.body.items[0]).toMatchObject({
      name: 'Chicken adobo',
      coverage: 50,
      missing: ['Soy sauce'],
      optional: ['Salt'],
    });

    expect((await client.post('/cooking/ideas', {})).status).toBe(403);
    await enableAi();
    ai.json_ = {
      recipes: [
        {
          name: 'Tinolang manok',
          category: 'soup',
          difficulty: 'BEGINNER',
          servings: 2,
          ingredients: [{ name: 'Chicken', quantity: '500', unit: 'g', estimatedCost: '140' }],
          steps: [
            { text: 'Sauté ginger.', timerMinutes: 2 },
            { text: 'Simmer chicken until cooked through (74 °C).', timerMinutes: 25 },
          ],
          nutritionEstimate: { kcal: 320, protein: 30, carbs: 8, fat: 15, fiber: 2 },
          substitutions: ['Use sayote if there is no green papaya'],
        },
      ],
    };
    const ideas = await client.post('/cooking/ideas', { useStock: true, servings: 2 });
    expect(ideas.status).toBe(200);
    expect(ai.prompts.at(-1)!.user).toContain('Chicken');
    const idea = ideas.body.ideas[0];
    expect(idea.recipe.nutritionSource).toBe('ESTIMATE');
    const saved = await client.post('/recipes', idea.recipe);
    expect(saved.status).toBe(201);

    ai.json_ = {
      items: [
        {
          name: 'Rice',
          portion: '1 cup',
          grams: 158,
          kcal: 205,
          protein: 4.3,
          carbs: 45,
          fat: 0.4,
          confidence: 'medium',
        },
      ],
      notes: 'Sauce not visible.',
    };
    const image = Buffer.alloc(300_000, 7).toString('base64'); // larger than the usual 100 kB body limit
    const photo = await client.post('/nutrition/analyze-photo', {
      meal: 'LUNCH',
      image,
      mediaType: 'image/jpeg',
    });
    expect(photo.status).toBe(201);
    expect(photo.body.analysis).toMatchObject({ status: 'PENDING', notes: 'Sauce not visible.' });
    expect(ai.prompts.at(-1)!.images).toHaveLength(1);
    const id = photo.body.analysis.id;
    const confirm = await client.post(`/nutrition/photo-analyses/${id}/confirm`, {
      date: today,
      meal: 'LUNCH',
      items: [
        { name: 'Rice', nutrition: { kcal: 180, protein: 4, carbs: 40, fat: 0.4, fiber: 0.6 } },
      ],
    });
    expect(confirm.body).toEqual({ logged: 1 });
    const day = await client.get(`/nutrition/day?date=${today}`);
    expect(day.body.entries[0]).toMatchObject({ name: 'Rice', nutritionSource: 'ESTIMATE' });
    expect((await client.post(`/nutrition/photo-analyses/${id}/discard`)).status).toBe(409);
    const stored = await h.prisma.foodPhotoAnalysis.findUniqueOrThrow({ where: { id } });
    expect(stored.resultSealed).not.toContain('Rice');
  });

  it('shows suggestions on the dashboard', async () => {
    await client.post('/tasks', { title: 'Old task', dueDate: addDays(today, -3) });
    const res = await client.get('/dashboard');
    const widget = res.body.widgets.find((w: { id: string }) => w.id === 'smart-suggestions');
    expect(widget.status).toBe('ready');
    expect(widget.data.items[0].title).toBe('1 task is overdue');
  });
});

describe('the Anthropic provider (stubbed HTTP)', () => {
  it('runs tools in a loop and returns the final text', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const replies = [
      {
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'get_today', input: {} }],
      },
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'You have 1 task.' }] },
    ];
    const provider = createAiProvider(
      { provider: 'anthropic', apiKey: 'sk-test-key-1234567890', model: 'claude-sonnet-5-5' },
      async (_url, init) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify(replies.shift()), { status: 200 });
      },
    )!;
    let ran = 0;
    const out = await provider.chat({
      system: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
      tools: [
        {
          name: 'get_today',
          label: 'Today',
          description: 'd',
          inputSchema: { type: 'object', properties: {} },
          execute: async () => {
            ran++;
            return { tasks: 1 };
          },
        },
      ],
    });
    expect(out).toEqual({ text: 'You have 1 task.', used: ['Today'] });
    expect(ran).toBe(1);
    expect(bodies[1]!.messages).toHaveLength(3);
    expect(JSON.stringify(bodies[1]!.messages)).toContain('tool_result');
  });
});
