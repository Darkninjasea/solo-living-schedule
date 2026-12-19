import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  todayLocal,
  type HistoryEntryDTO,
  type NotificationDTO,
  type TaskDTO,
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

describe('V2 core life: repeating tasks, history and comments', () => {
  let h: TestHarness;
  let owner: ApiClient;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    owner = new ApiClient(h.app);
    await setupOwner(owner);
  });
  afterAll(() => h.close());

  const create = async (client: ApiClient, body: Record<string, unknown>) => {
    const res = await client.post('/tasks', body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.task as TaskDTO;
  };
  const complete = async (client: ApiClient, id: string) => {
    const res = await client.post(`/tasks/${id}/complete`, {});
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as { task: TaskDTO; next: TaskDTO | null };
  };
  const openTitles = async (client: ApiClient) =>
    ((await client.get('/tasks?status=open')).body.items as TaskDTO[]).map(
      (t) => `${t.title} ${t.dueDate}`,
    );
  const historyOf = async (client: ApiClient, path: string) =>
    ((await client.get(path)).body.items as HistoryEntryDTO[]).map(
      (e) =>
        `${e.actor?.displayName ?? '?'} ${e.action}${e.changes.length ? `: ${e.changes.map((c) => `${c.label} ${c.from ?? '—'} → ${c.to ?? '—'}`).join('; ')}` : ''}`,
    );

  it('creates the next task of a repeating series when one is completed', async () => {
    const t = await create(owner, {
      title: 'Water the plants',
      dueDate: today,
      dueTime: '08:00',
      remindAt: `${today}T07:30:00+08:00`,
      priority: 'HIGH',
      recurrence: { frequency: 'DAILY', interval: 2 },
    });
    expect(t).toMatchObject({
      recurrenceText: 'Every 2 days',
      seriesIndex: 1,
      recurrence: { frequency: 'DAILY', interval: 2, count: null },
    });

    const done = await complete(owner, t.id);
    expect(done.task.completedAt).toBeTruthy();
    expect(done.next).toMatchObject({
      title: 'Water the plants',
      dueDate: addDays(today, 2),
      dueTime: '08:00',
      priority: 'HIGH',
      seriesIndex: 2,
      completedAt: null,
    });
    // The reminder moves with it.
    expect(Date.parse(done.next!.remindAt!) - Date.parse(t.remindAt!)).toBe(2 * 86_400_000);
    expect(await openTitles(owner)).toEqual([`Water the plants ${addDays(today, 2)}`]);

    // Completing twice changes nothing.
    expect((await complete(owner, t.id)).next).toBeNull();

    // Reopening takes the untouched next one back; completing again brings it back once.
    await owner.post(`/tasks/${t.id}/reopen`, {});
    expect(await openTitles(owner)).toEqual([`Water the plants ${today}`]);
    const again = await complete(owner, t.id);
    expect(again.next?.dueDate).toBe(addDays(today, 2));
    expect(await openTitles(owner)).toHaveLength(1);
  });

  it('skips missed days, follows weekdays and months, and stops at the end', async () => {
    // Late: due a week ago, daily. The next one is today, not the day after the old due date.
    const late = await create(owner, {
      title: 'Stretch',
      dueDate: addDays(today, -7),
      recurrence: { frequency: 'DAILY', interval: 1 },
    });
    expect((await complete(owner, late.id)).next?.dueDate).toBe(today);

    // Three times only.
    let t = await create(owner, {
      title: 'Physio exercise',
      dueDate: today,
      recurrence: { frequency: 'DAILY', interval: 1, count: 3 },
    });
    const dates: string[] = [];
    for (;;) {
      const { next } = await complete(owner, t.id);
      if (!next) break;
      dates.push(next.dueDate!);
      t = next;
    }
    expect(dates).toEqual([addDays(today, 1), addDays(today, 2)]);

    // Until a date.
    const until = await create(owner, {
      title: 'Pack lunch',
      dueDate: today,
      recurrence: { frequency: 'DAILY', interval: 1, until: today },
    });
    expect((await complete(owner, until.id)).next).toBeNull();

    // Monthly on the same day of month.
    const rent = await create(owner, {
      title: 'Pay rent',
      dueDate: '2027-01-31',
      recurrence: { frequency: 'MONTHLY', interval: 1 },
    });
    expect((await complete(owner, rent.id)).next?.dueDate).toBe('2027-03-31');

    // Repeating needs a due date.
    const bad = await owner.post('/tasks', {
      title: 'No date',
      recurrence: { frequency: 'WEEKLY', interval: 1 },
    });
    expect(bad.status).toBe(400);
    const plain = await create(owner, { title: 'Plain' });
    const patch = await owner.patch(`/tasks/${plain.id}`, {
      recurrence: { frequency: 'WEEKLY', interval: 1 },
    });
    expect(patch.status).toBe(400);
    // Turning it off.
    const off = await owner.patch(`/tasks/${rent.id}`, { recurrence: null });
    expect(off.body.task.recurrence).toBeNull();
  });

  it('keeps a history of every change, with old and new values and who made it', async () => {
    const t = await create(owner, { title: 'Call the landlord', dueDate: today });
    await owner.patch(`/tasks/${t.id}`, {
      title: 'Call the landlord about the sink',
      priority: 'URGENT',
      dueDate: addDays(today, 1),
      dueTime: '10:00',
    });
    // A form that sends everything back unchanged is not a change.
    await owner.patch(`/tasks/${t.id}`, { title: 'Call the landlord about the sink' });
    await complete(owner, t.id);
    const items = await historyOf(owner, `/tasks/${t.id}/history`);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatch(/completed$/);
    expect(items[1]).toContain('Title Call the landlord → Call the landlord about the sink');
    expect(items[1]).toContain('Priority Medium → Urgent');
    expect(items[1]).toMatch(/Due \w{3}, \w{3} \d+ → \w{3}, \w{3} \d+, 10:00 AM/);
    expect(items[2]).toMatch(/created$/);

    // Schedules too: edits, a moved occurrence, a status.
    const s = (
      await owner.post('/schedules', {
        title: 'Swim',
        startDate: today,
        startTime: '06:00',
        endDate: today,
        endTime: '07:00',
      })
    ).body.schedule;
    await owner.patch(`/schedules/${s.id}`, { location: 'City pool', reminderMinutes: 30 });
    const sh = await historyOf(owner, `/schedules/${s.id}/history`);
    expect(sh[0]).toContain('Location — → City pool');
    expect(sh[0]).toContain('Reminder No reminder → 30 minutes before');
    expect(sh[1]).toMatch(/created$/);
    // Someone else's record: not found.
    expect((await owner.get(`/tasks/00000000-0000-7000-8000-000000000000/history`)).status).toBe(
      404,
    );
  });

  it('shows the partner who changed what, never the history of private records', async () => {
    const inv = await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    const partner = new ApiClient(h.app, 'workspace');
    await partner.post('/auth/accept-invitation', { token: tokenOf(inv.body.link), ...PARTNER });

    const shared = await create(owner, { title: 'Buy rice' });
    await partner.patch(`/tasks/${shared.id}`, { notes: 'Jasmine, 5 kg' });
    const items = await historyOf(owner, `/tasks/${shared.id}/history`);
    expect(items[0]).toBe('Bea updated: Notes — → Jasmine, 5 kg');
    expect((await partner.get(`/tasks/${shared.id}/history`)).status).toBe(200);

    const secret = await create(owner, { title: 'Surprise', visibility: 'PRIVATE' });
    expect((await partner.get(`/tasks/${secret.id}/history`)).status).toBe(404);

    // Comments: on a shared task they notify Bea; on a private one, never.
    const c1 = await owner.post('/messages', {
      threadType: 'TASK',
      threadId: shared.id,
      body: 'The 5 kg bag, please',
    });
    expect(c1.status).toBe(201);
    const c2 = await owner.post('/messages', {
      threadType: 'TASK',
      threadId: secret.id,
      body: 'Order the cake on Friday',
    });
    expect(c2.status).toBe(201);
    const hers = ((await partner.get('/notifications')).body.items as NotificationDTO[]).map(
      (n) => n.title,
    );
    expect(hers.join(' | ')).toContain('replied about “Buy rice”');
    expect(hers.join(' | ')).not.toContain('Surprise');
    expect((await partner.get(`/messages?threadType=TASK&threadId=${secret.id}`)).status).toBe(404);
    const thread = await owner.get(`/messages?threadType=TASK&threadId=${secret.id}`);
    expect(thread.body.messages.map((m: { body: string }) => m.body)).toEqual([
      'Order the cake on Friday',
    ]);
  });
});

describe('V2 core life: help with overlapping plans', () => {
  let h: TestHarness;
  let owner: ApiClient;
  let partner: ApiClient;
  const tomorrow = addDays(today, 1);

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    owner = new ApiClient(h.app);
    await setupOwner(owner);
    const inv = await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    partner = new ApiClient(h.app, 'workspace');
    await partner.post('/auth/accept-invitation', { token: tokenOf(inv.body.link), ...PARTNER });
  });
  afterAll(() => h.close());

  const slot = (title: string, start: string, end: string, extra: object = {}) => ({
    title,
    startDate: tomorrow,
    startTime: start,
    endDate: tomorrow,
    endTime: end,
    ...extra,
  });

  it('suggests free times of the same length when something overlaps', async () => {
    await owner.post('/schedules', slot('Work', '09:00', '12:00'));
    await owner.post('/schedules', slot('Gym', '13:00', '14:00'));
    const clash = await owner.post('/schedules', slot('Dentist', '11:00', '12:00'));
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe('SCHEDULE_CONFLICT');
    const times = (
      clash.body.error.suggestions as Array<{ startTime: string; endTime: string }>
    ).map((s) => `${s.startTime}-${s.endTime}`);
    // Nearest the time asked for, never over Work or the Gym, the same hour long.
    expect(times).toEqual(['08:00-09:00', '12:00-13:00', '14:00-15:00']);
    // Saving at a suggested time works without asking again.
    const ok = await owner.post('/schedules', slot('Dentist', '12:00', '13:00'));
    expect(ok.status).toBe(201);
  });

  it('tells the owner when the partner saves over his plans, and not otherwise', async () => {
    await owner.post('/schedules', slot('Team lunch', '12:00', '13:00'));
    const res = await partner.post(
      '/schedules',
      slot('Pick up the kids', '12:30', '13:30', { confirmConflicts: true }),
    );
    expect(res.status).toBe(201);
    const his = ((await owner.get('/notifications')).body.items as NotificationDTO[]).filter(
      (n) => n.type === 'SCHEDULE_CONFLICT',
    );
    expect(his.map((n) => n.title)).toEqual([
      'Bea saved “Pick up the kids”, which overlaps “Team lunch”',
    ]);

    // His own overlap with his own plans tells Bea nothing…
    await owner.post('/schedules', slot('Call', '12:15', '12:45', { confirmConflicts: true }));
    const herCount = async () =>
      ((await partner.get('/notifications')).body.items as NotificationDTO[]).filter(
        (n) => n.type === 'SCHEDULE_CONFLICT',
      ).length;
    // …except where it overlaps something she made: “Pick up the kids”.
    expect(await herCount()).toBe(1);
    await owner.post('/schedules', slot('Nap', '20:00', '21:00'));
    await owner.post('/schedules', slot('Read', '20:30', '21:30', { confirmConflicts: true }));
    expect(await herCount()).toBe(1);
  });
});
