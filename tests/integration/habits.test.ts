import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayLocal, type GoalDetailResponse, type HabitDTO } from '@sls/shared';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

describe('habits and goals', () => {
  let h: TestHarness;
  let client: ApiClient;
  const today = todayLocal();

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    client = new ApiClient(h.app);
    await setupOwner(client);
  });
  afterAll(() => h.close());

  const habit = (body: Record<string, unknown>) =>
    client.post('/habits', { area: 'exercise', startDate: addDays(today, -20), ...body });
  const check = (id: string, date: string, status: 'DONE' | 'REST' | null) =>
    client.put(`/habits/${id}/checkin`, { date, status });

  it('tracks a daily streak where rest days and an unfinished today never break it', async () => {
    const res = await habit({ name: 'Walk 20 minutes', target: 'DAILY' });
    expect(res.status).toBe(201);
    const id = res.body.habit.id as string;
    for (const d of [-4, -3, -1]) await check(id, addDays(today, d), 'DONE');
    await check(id, addDays(today, -2), 'REST');
    let hb = (await client.get('/habits')).body.items[0] as HabitDTO;
    expect(hb).toMatchObject({ today: 'OPEN', ruleText: 'Every day' });
    expect(hb.streak).toEqual({ current: 3, best: 3, unit: 'day' });

    hb = (await check(id, today, 'DONE')).body.habit;
    expect(hb.streak.current).toBe(4);
    hb = (await check(id, today, null)).body.habit;
    expect(hb.today).toBe('OPEN');

    expect((await check(id, addDays(today, 1), 'DONE')).status).toBe(400);
    expect((await check(id, addDays(today, -40), 'DONE')).status).toBe(400);

    const cal = await client.get(`/habits/${id}/calendar?month=${today.slice(0, 7)}`);
    expect(cal.status).toBe(200);
    expect(cal.body.days.find((d: { date: string }) => d.date === addDays(today, -2))?.state).toBe(
      'REST',
    );
  });

  it('weekly habits count times per week; habits can go with a routine', async () => {
    const routine = await client.post('/schedules', {
      kind: 'ROUTINE',
      routinePeriod: 'EVENING',
      title: 'Wind down',
      startDate: today,
      startTime: '21:00',
      endDate: today,
      endTime: '21:30',
      recurrence: { frequency: 'DAILY', interval: 1 },
      confirmConflicts: true,
    });
    expect(routine.status).toBe(201);
    const routineId = routine.body.schedule?.id ?? routine.body.id;
    const res = await habit({
      name: 'No screens after 10pm',
      area: 'sleep',
      target: 'WEEKLY',
      timesPerWeek: 4,
      routineId,
    });
    expect(res.body.habit).toMatchObject({
      ruleText: '4 times a week',
      routineTitle: 'Wind down',
      week: { done: 0, target: 4 },
    });
    const bad = await habit({
      name: 'X',
      target: 'WEEKLY',
      timesPerWeek: 3,
      routineId: res.body.habit.id,
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('routineId');
  });

  it('goals: total, daily and weekly progress, with entries and a linked habit', async () => {
    const walk = (await habit({ name: 'Walk', target: 'DAILY' })).body.habit;
    await check(walk.id, today, 'DONE');
    await check(walk.id, addDays(today, -1), 'DONE');

    const books = await client.post('/goals', {
      title: 'Read books',
      unit: 'books',
      target: '12',
      period: 'TOTAL',
      startDate: addDays(today, -30),
      deadline: addDays(today, 100),
    });
    expect(books.status).toBe(201);
    let detail = (
      await client.post(`/goals/${books.body.goal.id}/entries`, { date: today, amount: '3' })
    ).body as GoalDetailResponse;
    expect(detail.goal).toMatchObject({
      progress: '3',
      percent: 25,
      reached: false,
      daysLeft: 100,
    });

    const water = await client.post('/goals', {
      title: 'Walks this week',
      unit: 'walks',
      target: '2',
      period: 'WEEKLY',
      startDate: addDays(today, -30),
      habitId: walk.id,
    });
    const g = water.body.goal;
    // The linked habit's done days count, one each, in this week only.
    const doneThisWeek = [today, addDays(today, -1)].filter(
      (d) => d >= addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7)),
    ).length;
    expect(g.progress).toBe(String(doneThisWeek));
    detail = (await client.get(`/goals/${g.id}`)).body;
    expect(detail.history.length).toBeGreaterThan(1);

    const entry = (
      await client.post(`/goals/${books.body.goal.id}/entries`, { date: today, amount: '9' })
    ).body;
    expect(entry.goal).toMatchObject({ progress: '12', percent: 100, reached: true });
    const removed = await client.delete(`/goals/entries/${entry.entries[0].id}`);
    expect(removed.body.goal.progress).toBe('3');

    expect(
      (
        await client.post('/goals', {
          title: 'X',
          unit: 'x',
          target: '0',
          period: 'TOTAL',
          startDate: today,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await client.post('/goals', {
          title: 'X',
          unit: 'x',
          target: '1',
          period: 'TOTAL',
          startDate: today,
          deadline: addDays(today, -1),
        })
      ).status,
    ).toBe(400);
  });

  it('stays owner-scoped', async () => {
    const other = await createOtherUser(h.prisma);
    const theirs = await h.prisma.habit.create({
      data: {
        userId: other.id,
        name: 'Theirs',
        area: 'other',
        target: 'DAILY',
        startDate: new Date('2026-01-01'),
      },
    });
    expect((await check(theirs.id, today, 'DONE')).status).toBe(404);
    const goal = await client.post('/goals', {
      title: 'Mine',
      unit: 'x',
      target: '1',
      period: 'TOTAL',
      startDate: today,
      habitId: theirs.id,
    });
    expect(goal.status).toBe(400);
  });
});
