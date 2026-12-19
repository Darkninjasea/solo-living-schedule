import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  startOfLocalDay,
  todayLocal,
  type CommandCenterDTO,
  type MessageDTO,
  type NoteDTO,
  type OccurrenceDTO,
} from '@sls/shared';
import {
  ApiClient,
  createHarness,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';
import type { AccessContext } from '../../server/src/modules/partner/access.ts';

const PARTNER = { displayName: 'Bea', password: 'a different long passphrase' };
const tokenOf = (link: string) => link.slice(link.indexOf('#') + 1);
/** A moment on a local date, `minutes` after midnight in Manila. */
const at = (date: string, minutes: number) =>
  new Date(startOfLocalDay(date).getTime() + minutes * 60_000);

describe('Partner notes, messages and Command Center', () => {
  let h: TestHarness;
  let owner: ApiClient;
  let partner: ApiClient;
  let partnerId: string;
  const today = todayLocal();
  const tomorrow = addDays(today, 1);

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    owner = new ApiClient(h.app);
    partner = new ApiClient(h.app, 'workspace');
    await setupOwner(owner);
    const inv = await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    const joined = await partner.post('/auth/accept-invitation', {
      token: tokenOf(inv.body.link),
      ...PARTNER,
    });
    expect(joined.status).toBe(201);
    partnerId = joined.body.user.id;
  });
  afterAll(() => h.close());

  const titles = async (client: ApiClient) =>
    ((await client.get('/notifications')).body.items as Array<{ title: string; type: string }>).map(
      (n) => `${n.type}: ${n.title}`,
    );
  const setPermissions = (permissions: Record<string, boolean>) =>
    owner.patch('/workspace/permissions', { permissions });

  it('shares notes both ways, with suggestions only the owner can answer', async () => {
    const posted = await partner.post('/notes', {
      kind: 'INSTRUCTION',
      title: 'Doctor visit',
      body: 'Bring the blue folder on Friday.',
      important: true,
    });
    expect(posted.status).toBe(201);
    const note = posted.body.note as NoteDTO;
    expect(note).toMatchObject({
      kind: 'INSTRUCTION',
      important: true,
      status: 'OPEN',
      author: { displayName: 'Bea' },
    });
    expect(await titles(owner)).toContain(
      'NOTE_POSTED: Bea posted an important instruction: “Doctor visit”',
    );

    const suggestion = (
      await partner.post('/notes', {
        kind: 'SUGGESTION',
        body: 'Move the gym to 6 PM on weekdays.',
      })
    ).body.note as NoteDTO;
    // She cannot accept her own suggestion; he can, and she hears about it.
    const selfAccept = await partner.patch(`/notes/${suggestion.id}`, { status: 'ACCEPTED' });
    expect(selfAccept.status).toBe(403);
    const accepted = await owner.patch(`/notes/${suggestion.id}`, { status: 'ACCEPTED' });
    expect(accepted.body.note).toMatchObject({
      status: 'ACCEPTED',
      resolvedBy: { displayName: 'Ana Reyes' },
    });
    expect(await titles(partner)).toContain('NOTE_POSTED: Ana Reyes accepted your suggestion');
    // Only suggestions are accepted.
    expect((await owner.patch(`/notes/${note.id}`, { status: 'DECLINED' })).status).toBe(400);

    // Words belong to their author; pinning and marking done are shared.
    const mine = (await owner.post('/notes', { kind: 'MESSAGE', body: 'Thank you!' })).body
      .note as NoteDTO;
    expect((await partner.patch(`/notes/${mine.id}`, { body: 'changed' })).status).toBe(403);
    expect((await partner.patch(`/notes/${mine.id}`, { pinned: true })).body.note.pinned).toBe(
      true,
    );
    expect((await partner.delete(`/notes/${mine.id}`)).status).toBe(403);

    const list = (await owner.get('/notes')).body.notes as NoteDTO[];
    expect(list[0]?.id).toBe(mine.id); // pinned first
    expect((await owner.get('/notes?status=open')).body.notes).toHaveLength(2);

    // Linked records must be in the workspace.
    const badLink = await partner.post('/notes', {
      kind: 'REMINDER',
      body: 'x',
      scheduleId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
    });
    expect(badLink.status).toBe(400);

    // The owner can remove anything in his workspace; it is logged with who did what.
    expect((await owner.delete(`/notes/${note.id}`)).status).toBe(204);
    const log = (await owner.get('/audit-logs?actor=partner')).body.items as Array<{
      action: string;
    }>;
    expect(log.map((e) => e.action)).toEqual(
      expect.arrayContaining(['note.created', 'partner.invitation.accepted']),
    );

    // Without "Add notes" she can read but not post.
    await setPermissions({ 'notes.add': false, 'routines.suggest': false });
    expect((await partner.post('/notes', { kind: 'MESSAGE', body: 'hi' })).status).toBe(403);
    expect((await partner.post('/notes', { kind: 'SUGGESTION', body: 'hi' })).status).toBe(403);
    expect((await partner.get('/notes')).status).toBe(200);
  });

  it('keeps discussions by schedule and task, with reactions and permission checks', async () => {
    const schedule = (
      await owner.post('/schedules', {
        title: 'Dentist',
        startDate: tomorrow,
        startTime: '10:00',
        endDate: tomorrow,
        endTime: '11:00',
      })
    ).body.schedule;
    const general = await partner.post('/messages', {
      threadType: 'GENERAL',
      body: 'Good morning!',
    });
    expect(general.status).toBe(201);
    expect(await titles(owner)).toContain('MESSAGE_RECEIVED: Bea sent you a message');

    const about = await partner.post('/messages', {
      threadType: 'SCHEDULE',
      threadId: schedule.id,
      body: 'Should I book a taxi?',
    });
    expect(about.status).toBe(201);
    expect(await titles(owner)).toContain('MESSAGE_RECEIVED: Bea replied about “Dentist”');
    const reply = await owner.post('/messages', {
      threadType: 'SCHEDULE',
      threadId: schedule.id,
      body: 'Yes please',
    });
    expect(await titles(partner)).toContain('MESSAGE_RECEIVED: Ana Reyes replied about “Dentist”');

    // A general thread has no id; a schedule thread needs one.
    expect((await owner.post('/messages', { threadType: 'SCHEDULE', body: 'x' })).status).toBe(400);
    expect(
      (await owner.post('/messages', { threadType: 'TASK', threadId: schedule.id, body: 'x' }))
        .status,
    ).toBe(404);

    const thread = await owner.get(`/messages?threadType=SCHEDULE&threadId=${schedule.id}`);
    expect(thread.body.title).toBe('Dentist');
    expect((thread.body.messages as MessageDTO[]).map((m) => m.body)).toEqual([
      'Should I book a taxi?',
      'Yes please',
    ]);

    // Reactions toggle per person.
    const id = reply.body.message.id as string;
    const r1 = await partner.post(`/messages/${id}/reactions`, { emoji: '👍' });
    expect(r1.body.message.reactions).toEqual([
      { emoji: '👍', count: 1, mine: true, people: ['Bea'] },
    ]);
    await owner.post(`/messages/${id}/reactions`, { emoji: '👍' });
    const r3 = await partner.post(`/messages/${id}/reactions`, { emoji: '👍' });
    expect(r3.body.message.reactions).toEqual([
      { emoji: '👍', count: 1, mine: false, people: ['Ana Reyes'] },
    ]);
    expect((await partner.post(`/messages/${id}/reactions`, { emoji: '🔥' })).status).toBe(400);

    // Only the author edits or deletes a message.
    expect((await partner.patch(`/messages/${id}`, { body: 'No' })).status).toBe(403);
    const edited = await owner.patch(`/messages/${id}`, { body: 'Yes, please book it' });
    expect(edited.body.message.editedAt).not.toBeNull();

    const threads = (await partner.get('/messages/threads')).body.threads;
    expect(threads.map((t: { title: string; count: number }) => [t.title, t.count])).toEqual([
      ['General', 1],
      ['Dentist', 2],
    ]);

    // Without "View daily schedule" the schedule discussion is closed to her.
    await setPermissions({ 'schedule.view': false });
    expect(
      (await partner.get(`/messages?threadType=SCHEDULE&threadId=${schedule.id}`)).status,
    ).toBe(403);
    expect((await partner.post(`/messages/${id}/reactions`, { emoji: '❤️' })).status).toBe(403);
    const visible = (await partner.get('/messages/threads')).body.threads;
    expect(visible.map((t: { title: string }) => t.title)).toEqual(['General']);
  });

  it('builds the Command Center from real records and the partner’s permissions', async () => {
    const make = (title: string, start: string, end: string, extra = {}) =>
      owner.post('/schedules', {
        title,
        startDate: tomorrow,
        startTime: start,
        endDate: tomorrow,
        endTime: end,
        ...extra,
      });
    await make('Breakfast', '06:00', '07:00');
    await make('Morning walk', '08:00', '09:00');
    await make('Lunch meeting', '11:30', '12:30');
    await make('Gym', '15:00', '16:00', { reminderMinutes: 30 });
    await make('Cancelled call', '17:00', '17:30');
    const occ = (await owner.get(`/schedules?start=${tomorrow}&end=${addDays(tomorrow, 1)}`)).body
      .occurrences as OccurrenceDTO[];
    const byTitle = (t: string) => occ.find((o) => o.title === t)!;
    for (const [title, status] of [
      ['Breakfast', 'COMPLETED'],
      ['Cancelled call', 'CANCELLED'],
    ] as const) {
      const o = byTitle(title);
      const res = await owner.put(
        `/schedules/${o.scheduleId}/occurrences/${o.originalStart}/status`,
        { status },
      );
      expect(res.status).toBe(200);
    }
    await owner.post('/tasks', { title: 'Pay rent', dueDate: today, priority: 'HIGH' });
    await owner.post('/tasks', { title: 'Call mom', dueDate: tomorrow });
    await owner.post('/tasks', { title: 'Read a book', priority: 'LOW' });

    // Seen from noon tomorrow (Manila).
    const ws = await h.prisma.sharedWorkspace.findFirstOrThrow();
    const access = {
      ownerId: ws.ownerId,
      ownerName: 'Ana Reyes',
      workspaceId: ws.id,
    } as AccessContext;
    const all = { schedules: true, upcoming: true, tasks: true, productivity: true };
    const c = await h.services.commandCenter.overview(access, all, at(tomorrow, 12 * 60));
    const names = (list: Array<{ title: string }>) => list.map((x) => x.title);
    expect(names(c.schedule!.current)).toEqual(['Lunch meeting']);
    expect(names(c.schedule!.upcoming)).toEqual(['Gym']);
    expect(names(c.schedule!.missed)).toEqual(['Morning walk']);
    expect(names(c.schedule!.completed)).toEqual(['Breakfast']);
    expect(names(c.tasks!.overdue)).toEqual(['Pay rent']);
    expect(names(c.tasks!.dueToday)).toEqual(['Call mom']);
    expect(names(c.tasks!.open)).toEqual(['Read a book']);
    expect(c.tasks!.openCount).toBe(3);
    expect(c.reminders).toEqual([
      expect.objectContaining({
        title: 'Gym',
        kind: 'event',
        at: at(tomorrow, 14 * 60 + 30).toISOString(),
      }),
    ]);
    expect(c.consistency!.activities).toEqual({ completed: 1, total: 2 }); // breakfast done, walk missed

    // Through the API, for the partner: real "now", her permissions.
    await partner.post('/notes', { kind: 'SUGGESTION', body: 'Earlier bedtime?' });
    const done = await owner.post('/tasks', { title: 'Water plants' });
    await partner.post(`/tasks/${done.body.task.id}/complete`, {});
    const mineRes = await partner.get('/partner/command-center');
    expect(mineRes.status).toBe(200);
    const mine = mineRes.body as CommandCenterDTO;
    expect(mine.ownerName).toBe('Ana Reyes');
    expect(names(mine.tasks!.completedToday)).toEqual(['Water plants']);
    expect(mine.tasks!.completedToday[0]?.completedBy).toMatchObject({ displayName: 'Bea' });
    expect(mine.notes).toEqual({ open: 1, important: 0, suggestionsWaiting: 1 });

    await setPermissions({
      'productivity.view': false,
      'events.view': false,
      'tasks.assign': false,
      'tasks.progress': false,
    });
    const limited = (await partner.get('/partner/command-center')).body as CommandCenterDTO;
    expect(limited.consistency).toBeNull();
    expect(limited.tasks).toBeNull();
    // Without "View upcoming events" only today shows: nothing from tomorrow.
    expect(limited.schedule!.upcoming.filter((o) => o.title === 'Gym')).toEqual([]);

    await setPermissions({ 'schedule.view': false });
    expect((await partner.get('/partner/command-center')).body.schedule).toBeNull();
    expect((await owner.get('/partner/command-center')).status).toBe(200);
  });

  it('warns the owner 24 hours before a deadline, unless he turned that off', async () => {
    const due = addDays(today, 2);
    await owner.post('/tasks', { title: 'Submit report', dueDate: due, dueTime: '17:00' });
    const window = {
      from: at(addDays(due, -1), 16 * 60 + 59),
      to: at(addDays(due, -1), 17 * 60 + 1),
    };
    expect((await h.services.reminders.dispatch(window)).created).toBe(1);
    expect(await titles(owner)).toContain('DEADLINE_SOON: Due within 24 hours: Submit report');
    expect(await titles(partner)).not.toContain(
      'DEADLINE_SOON: Due within 24 hours: Submit report',
    );

    await owner.post('/tasks', { title: 'Renew licence', dueDate: due, dueTime: '17:00' });
    await owner.patch('/notifications/preferences', { types: { DEADLINE_SOON: false } });
    expect((await h.services.reminders.dispatch(window)).created).toBe(0);
    expect(partnerId).toBeTruthy();
  });

  it('judges edit permissions by what really changes, not by what a form sends back', async () => {
    const created = await owner.post('/schedules', {
      title: 'Piano lesson',
      startDate: tomorrow,
      startTime: '16:00',
      endDate: tomorrow,
      endTime: '17:00',
      reminderMinutes: 30,
    });
    const id = created.body.schedule.id as string;
    await setPermissions({
      'schedule.reschedule': false,
      'reminders.manage': false,
      'tasks.assign': false,
    });
    const full = {
      startDate: tomorrow,
      startTime: '16:00',
      endDate: tomorrow,
      endTime: '17:00',
      allDay: false,
      reminderMinutes: 30,
    };
    const renamed = await partner.patch(`/schedules/${id}`, {
      ...full,
      title: 'Piano lesson (bring book)',
    });
    expect(renamed.status).toBe(200);
    expect((await partner.patch(`/schedules/${id}`, { ...full, startTime: '15:00' })).status).toBe(
      403,
    );
    expect((await partner.patch(`/schedules/${id}`, { ...full, reminderMinutes: 10 })).status).toBe(
      403,
    );

    const task = (await owner.post('/tasks', { title: 'Buy strings' })).body.task;
    expect(
      (await partner.patch(`/tasks/${task.id}`, { title: 'Buy guitar strings', assigneeId: null }))
        .status,
    ).toBe(200);
    expect((await partner.patch(`/tasks/${task.id}`, { assigneeId: partnerId })).status).toBe(403);
  });

  it('shares money only with "Manage finances", which covers bills, budgets and savings', async () => {
    const lunch = {
      type: 'EXPENSE',
      amount: '150.00',
      category: 'food',
      date: today,
      description: 'Lunch',
    };
    expect((await partner.get('/finance/transactions')).status).toBe(403);
    expect((await partner.post('/finance/transactions', lunch)).status).toBe(403);

    await setPermissions({ 'finance.manage': true });
    const created = await partner.post('/finance/transactions', lunch);
    expect(created.status).toBe(201);
    const id = created.body.transaction.id as string;
    const mine = (await owner.get('/finance/transactions')).body.items as Array<{ id: string }>;
    expect(mine.map((t) => t.id)).toContain(id);
    expect(
      (await partner.get(`/finance/summary?month=${today.slice(0, 7)}`)).body.totals.expenses,
    ).toBe('150.00');

    // Deleting needs an explicit confirmation from her.
    expect((await partner.delete(`/finance/transactions/${id}`)).status).toBe(409);
    expect((await partner.delete(`/finance/transactions/${id}?confirm=true`)).status).toBe(204);

    // V2: "Manage finances" also covers bills, budgets and savings goals (the owner's).
    for (const path of ['/bills', '/savings/goals']) {
      expect((await partner.get(path)).status, path).toBe(200);
    }
    // Without it, none of them.
    await owner.patch('/workspace/permissions', { permissions: { 'finance.manage': false } });
    for (const path of ['/finance/transactions', '/bills', '/savings/goals']) {
      expect((await partner.get(path)).status, path).toBe(403);
    }
    await owner.patch('/workspace/permissions', { permissions: { 'finance.manage': true } });
    const log = (await owner.get('/audit-logs?actor=partner')).body.items as Array<{
      action: string;
    }>;
    expect(log.map((e) => e.action)).toEqual(
      expect.arrayContaining(['finance.transaction.created', 'finance.transaction.deleted']),
    );
  });
});
