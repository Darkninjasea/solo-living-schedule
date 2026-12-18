import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  todayLocal,
  toLocalDate,
  toLocalTime,
  zonedTimeToUtc,
  type DashboardResponse,
} from '@sls/shared';
import { runRemindersOnce } from '../../server/src/jobs/reminders.job.ts';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const MIN = 60_000;

/** Wall-clock fields for an instant, for API payloads. */
const at = (d: Date) => ({ date: toLocalDate(d), time: toLocalTime(d) });

describe('reminders, notifications and the job runner', () => {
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

  /** An event starting `minutesFromNow`, 30 minutes long, rounded to the minute. */
  async function eventIn(
    minutesFromNow: number,
    reminderMinutes: number,
    extra: Record<string, unknown> = {},
  ) {
    const start = new Date(Math.ceil((Date.now() + minutesFromNow * MIN) / MIN) * MIN);
    const end = new Date(start.getTime() + 30 * MIN);
    const res = await client.post('/schedules', {
      title: 'Dentist',
      startDate: at(start).date,
      startTime: at(start).time,
      endDate: at(end).date,
      endTime: at(end).time,
      reminderMinutes,
      confirmConflicts: true,
      ...extra,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return { id: res.body.schedule.id as string, start };
  }

  it('creates an event reminder exactly once, however often the window is processed', async () => {
    const { start } = await eventIn(60, 15);
    const reminderAt = start.getTime() - 15 * MIN;
    const window = { from: new Date(reminderAt - MIN), to: new Date(reminderAt + MIN) };

    expect((await h.services.reminders.dispatch(window)).created).toBe(1);
    expect((await h.services.reminders.dispatch(window)).created).toBe(0);
    // A window that ends just before the reminder time creates nothing.
    expect(
      (
        await h.services.reminders.dispatch({
          from: new Date(reminderAt - 10 * MIN),
          to: new Date(reminderAt - 1),
        })
      ).created,
    ).toBe(0);

    const rows = await h.prisma.notification.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'EVENT_REMINDER',
      title: 'Dentist starts in 15 minutes',
      sourceType: 'schedule',
    });
    expect(rows[0]!.link).toBe(`/schedule?view=day&date=${toLocalDate(start)}`);
  });

  it('labels routine reminders and skips occurrences that were cancelled', async () => {
    const start = new Date(Math.ceil((Date.now() + 120 * MIN) / MIN) * MIN);
    const res = await client.post('/schedules', {
      kind: 'ROUTINE',
      routinePeriod: 'MORNING',
      title: 'Morning routine',
      startDate: at(start).date,
      startTime: at(start).time,
      endDate: at(new Date(start.getTime() + 30 * MIN)).date,
      endTime: at(new Date(start.getTime() + 30 * MIN)).time,
      recurrence: { frequency: 'DAILY', interval: 1 },
      reminderMinutes: 0,
      confirmConflicts: true,
    });
    const id = res.body.schedule.id as string;
    const window = { from: new Date(start.getTime() - MIN), to: new Date(start.getTime() + MIN) };
    expect((await h.services.reminders.dispatch(window)).created).toBe(1);
    expect((await h.prisma.notification.findFirstOrThrow()).type).toBe('ROUTINE_REMINDER');

    const next = start.getTime() + 86_400_000;
    await client.delete(`/schedules/${id}/occurrences/${next}`);
    expect(
      (
        await h.services.reminders.dispatch({
          from: new Date(next - MIN),
          to: new Date(next + MIN),
        })
      ).created,
    ).toBe(0);
  });

  it('sends task reminders and overdue notices, but not for completed tasks', async () => {
    const remindAt = new Date(Math.ceil((Date.now() + 30 * MIN) / MIN) * MIN);
    const reminded = (
      await client.post('/tasks', { title: 'Pay electricity', remindAt: remindAt.toISOString() })
    ).body.task;
    const done = (
      await client.post('/tasks', { title: 'Done already', remindAt: remindAt.toISOString() })
    ).body.task;
    await client.post(`/tasks/${done.id}/complete`);

    const window = {
      from: new Date(remindAt.getTime() - MIN),
      to: new Date(remindAt.getTime() + MIN),
    };
    expect((await h.services.reminders.dispatch(window)).created).toBe(1);
    const reminder = await h.prisma.notification.findFirstOrThrow({
      where: { type: 'TASK_REMINDER' },
    });
    expect(reminder).toMatchObject({ title: 'Reminder: Pay electricity', sourceId: reminded.id });

    // Date-only task due yesterday became overdue at the start of today (Manila).
    const today = todayLocal(new Date());
    await client.post('/tasks', { title: 'Renew ID', dueDate: addDays(today, -1) });
    const overdueAt = zonedTimeToUtc(today, '00:00');
    const created = await h.services.reminders.dispatch({
      from: new Date(overdueAt.getTime() - MIN),
      to: new Date(overdueAt.getTime() + MIN),
    });
    expect(created.created).toBe(1);
    expect(
      (await h.prisma.notification.findFirstOrThrow({ where: { type: 'TASK_OVERDUE' } })).title,
    ).toBe('Overdue: Renew ID');
  });

  it('runs under a lock, advances its cursor, and recovers a failed window on the next run', async () => {
    const { start } = await eventIn(90, 10);
    const reminderAt = start.getTime() - 10 * MIN;

    // First run establishes the cursor well before the reminder.
    const first = await runRemindersOnce(h.services, new Date(reminderAt - 5 * MIN));
    expect(first.status).toBe('succeeded');

    // Another instance holds the lock: this run is skipped.
    await h.prisma.scheduledJob.update({
      where: { name: 'reminders' },
      data: { lockedUntil: new Date(reminderAt + 60 * MIN), lockedBy: 'other-instance' },
    });
    expect((await runRemindersOnce(h.services, new Date(reminderAt - 4 * MIN))).status).toBe(
      'locked',
    );
    await h.prisma.scheduledJob.update({
      where: { name: 'reminders' },
      data: { lockedUntil: null, lockedBy: null },
    });

    // The dispatch fails on every attempt while the reminder falls due: nothing is lost.
    const realDispatch = h.services.reminders.dispatch.bind(h.services.reminders);
    let calls = 0;
    h.services.reminders.dispatch = async () => {
      calls++;
      throw new Error('database hiccup');
    };
    const failed = await runRemindersOnce(h.services, new Date(reminderAt + MIN));
    h.services.reminders.dispatch = realDispatch;
    expect(failed.status).toBe('failed');
    expect(calls).toBe(3); // retried within the run
    const afterFailure = await h.prisma.scheduledJob.findUniqueOrThrow({
      where: { name: 'reminders' },
    });
    expect(afterFailure).toMatchObject({ consecutiveFailures: 1, lockedBy: null });
    expect(afterFailure.lastError).toContain('database hiccup');
    expect(await h.prisma.notification.count()).toBe(0);

    // The next run starts from the old cursor, so it catches the reminder.
    const recovered = await runRemindersOnce(h.services, new Date(reminderAt + 2 * MIN));
    expect(recovered.status).toBe('succeeded');
    expect(await h.prisma.notification.count()).toBe(1);
    const afterRecovery = await h.prisma.scheduledJob.findUniqueOrThrow({
      where: { name: 'reminders' },
    });
    expect(afterRecovery).toMatchObject({ consecutiveFailures: 0, lastError: null });
    expect(afterRecovery.cursor?.getTime()).toBe(reminderAt + 2 * MIN);
  });

  it('lists notifications with an unread count, marks them read, and keeps them per owner', async () => {
    const owner = await h.prisma.user.findFirstOrThrow({ where: { isOwner: true } });
    const other = await createOtherUser(h.prisma);
    await h.services.notifications.createMany([
      { userId: owner.id, type: 'TASK_REMINDER', title: 'One', dedupeKey: 'a' },
      { userId: owner.id, type: 'TASK_REMINDER', title: 'Two', dedupeKey: 'b' },
      { userId: other.id, type: 'TASK_REMINDER', title: 'Theirs', dedupeKey: 'a' },
    ]);
    const foreign = await h.prisma.notification.findFirstOrThrow({ where: { userId: other.id } });

    const list = await client.get('/notifications');
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ total: 2, unreadCount: 2 });
    expect((await client.get('/notifications/unread-count')).body).toEqual({ count: 2 });

    const first = list.body.items[0];
    const read = await client.patch(`/notifications/${first.id}/read`);
    expect(read.body.notification.readAt).not.toBeNull();
    const again = await client.patch(`/notifications/${first.id}/read`);
    expect(again.body.notification.readAt).toBe(read.body.notification.readAt);
    expect((await client.get('/notifications?unreadOnly=true')).body.total).toBe(1);

    expect((await client.patch(`/notifications/${foreign.id}/read`)).status).toBe(404);
    expect((await client.post('/notifications/read-all')).body).toEqual({ updated: 1 });
    expect((await client.get('/notifications/unread-count')).body).toEqual({ count: 0 });
    expect(
      (await h.prisma.notification.findUniqueOrThrow({ where: { id: foreign.id } })).readAt,
    ).toBeNull();
  });
});

describe('dashboard widgets for daily management', () => {
  let h: TestHarness;
  let client: ApiClient;
  const today = todayLocal(new Date());

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    client = new ApiClient(h.app);
    await setupOwner(client);
  });
  afterAll(() => h.close());

  const widget = async (id: string) => {
    const body = (await client.get('/dashboard')).body as DashboardResponse;
    const w = body.widgets.find((x) => x.id === id);
    if (!w || w.status !== 'ready') throw new Error(`${id} not ready: ${JSON.stringify(w)}`);
    return w.data as never;
  };

  it("shows today's events and routines with routine progress", async () => {
    await client.post('/schedules', {
      title: 'Late call',
      startDate: today,
      startTime: '23:00',
      endDate: today,
      endTime: '23:30',
    });
    const routine = await client.post('/schedules', {
      kind: 'ROUTINE',
      routinePeriod: 'MORNING',
      title: 'Morning routine',
      startDate: today,
      startTime: '06:00',
      endDate: today,
      endTime: '06:30',
      recurrence: { frequency: 'DAILY', interval: 1 },
      steps: [{ title: 'Water' }, { title: 'Stretch' }],
    });
    const { id, steps } = routine.body.schedule;
    await client.put(`/schedules/${id}/steps/${steps[0].id}/completions/${today}`);

    const data = (await widget('schedule-today')) as {
      date: string;
      items: Array<{ title: string; routineProgress: unknown }>;
    };
    expect(data.date).toBe(today);
    expect(data.items.map((i) => i.title)).toEqual(['Morning routine', 'Late call']);
    expect(data.items[0]!.routineProgress).toEqual({ completed: 1, total: 2 });
  });

  it("tracks progress through today's tasks", async () => {
    const a = (await client.post('/tasks', { title: 'Due today A', dueDate: today })).body.task;
    await client.post('/tasks', { title: 'Due today B', dueDate: today, priority: 'HIGH' });
    await client.post('/tasks', { title: 'Overdue', dueDate: addDays(today, -2) });
    await client.post('/tasks', { title: 'Next week', dueDate: addDays(today, 7) });
    await client.post(`/tasks/${a.id}/complete`);

    const data = (await widget('tasks-progress')) as {
      dueToday: number;
      completedToday: number;
      overdue: number;
      percent: number;
      top: Array<{ title: string }>;
    };
    expect(data).toMatchObject({ dueToday: 2, completedToday: 1, overdue: 1, percent: 33 });
    expect(data.top.map((t) => t.title)).toEqual(['Overdue', 'Due today B']);
  });

  it('summarises the week, starting on the preferred weekday', async () => {
    const task = (await client.post('/tasks', { title: 'Done today' })).body.task;
    await client.post(`/tasks/${task.id}/complete`);

    const monday = (await widget('weekly-productivity')) as {
      weekStart: string;
      days: Array<{ date: string; tasksCompleted: number }>;
      tasksCompleted: number;
    };
    expect(new Date(`${monday.weekStart}T00:00:00Z`).getUTCDay()).toBe(1);
    expect(monday.days).toHaveLength(7);
    expect(monday.tasksCompleted).toBe(1);
    expect(monday.days.find((d) => d.date === today)?.tasksCompleted).toBe(1);

    expect(
      (await client.patch('/settings/preferences', { weekStartsOn: 0 })).body.settings.weekStartsOn,
    ).toBe(0);
    const sunday = (await widget('weekly-productivity')) as { weekStart: string };
    expect(new Date(`${sunday.weekStart}T00:00:00Z`).getUTCDay()).toBe(0);
    expect((await client.patch('/settings/preferences', { weekStartsOn: 3 })).status).toBe(400);
  });
});
