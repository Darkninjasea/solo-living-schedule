import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  API_PREFIX,
  addDays,
  todayLocal,
  type OccurrenceDTO,
  type WorkspaceAccessDTO,
} from '@sls/shared';
import {
  ApiClient,
  OWNER,
  createHarness,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const PARTNER = { displayName: 'Bea', password: 'a different long passphrase' };
const PARTNER_EMAIL = 'bea@example.com';

/** The token from the invitation link (after #). */
const tokenOf = (link: string) => link.slice(link.indexOf('#') + 1);

describe('Shared partner workspace', () => {
  let h: TestHarness;
  let owner: ApiClient;
  let partner: ApiClient;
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
  });
  afterAll(() => h.close());

  async function invite(email = PARTNER_EMAIL) {
    const res = await owner.post('/workspace/invitations', { email, name: 'Bea' });
    expect(res.status).toBe(201);
    return res.body as { link: string; invitation: { id: string } };
  }

  async function join(email = PARTNER_EMAIL) {
    const { link } = await invite(email);
    const res = await partner.post('/auth/accept-invitation', { token: tokenOf(link), ...PARTNER });
    expect(res.status).toBe(201);
    return res;
  }

  it('invites a partner who joins with her own account and limited access', async () => {
    const { link, invitation } = await invite();
    expect(link).toMatch(/\/join#[A-Za-z0-9_-]{43}$/);
    const stored = await h.prisma.partnerInvitation.findUniqueOrThrow({
      where: { id: invitation.id },
    });
    expect(stored.tokenHash).not.toContain(tokenOf(link));

    const preview = await partner.post('/invitations/preview', { token: tokenOf(link) });
    expect(preview.body.invitation).toMatchObject({
      valid: true,
      ownerName: 'Ana Reyes',
      email: PARTNER_EMAIL,
    });
    const unknown = await partner.post('/invitations/preview', { token: 'x'.repeat(43) });
    expect(unknown.body.invitation).toMatchObject({ valid: false, reason: 'unknown', email: null });

    const joined = await partner.post('/auth/accept-invitation', {
      token: tokenOf(link),
      ...PARTNER,
    });
    expect(joined.status).toBe(201);
    const me = await partner.get('/auth/me');
    const access = me.body.access as WorkspaceAccessDTO;
    expect(access).toMatchObject({ role: 'PARTNER', ownerName: 'Ana Reyes' });
    expect(access.permissions).toContain('schedule.create');
    expect(access.permissions).not.toContain('finance.manage');
    expect(access.permissions).not.toContain('security.manage');

    // The invitation works once.
    const again = await new ApiClient(h.app).post('/auth/accept-invitation', {
      token: tokenOf(link),
      ...PARTNER,
    });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('INVITATION_INVALID');

    // Owner-only areas are closed to her, whatever the URL.
    for (const path of [
      '/finance/transactions',
      '/health/records',
      '/sleep/logs',
      '/dashboard',
      '/audit-logs',
      '/workspace',
      '/reports/weekly',
      '/backup',
    ]) {
      const res = await partner.get(path);
      expect(res.status, path).toBe(403);
    }
    expect((await partner.patch('/ai/settings', { enabled: true })).status).toBe(403);
    // Her own notifications and profile are hers.
    expect((await partner.get('/notifications')).status).toBe(200);

    const ws = await owner.get('/workspace');
    expect(ws.body.partner).toMatchObject({ displayName: 'Bea', status: 'ACTIVE' });
    expect((await owner.get('/auth/me')).body.access.partner).toMatchObject({ displayName: 'Bea' });
    // One partner at a time.
    const second = await owner.post('/workspace/invitations', { email: 'other@example.com' });
    expect(second.status).toBe(409);
  });

  it('refuses expired invitations and emails already in use', async () => {
    const { link, invitation } = await invite();
    await h.prisma.partnerInvitation.update({
      where: { id: invitation.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await partner.post('/auth/accept-invitation', { token: tokenOf(link), ...PARTNER });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('expired');
    const ownerEmail = await owner.post('/workspace/invitations', { email: OWNER.email });
    expect(ownerEmail.status).toBe(400);
    // A newer invitation cancels the older one.
    const first = await invite('first@example.com');
    await invite('second@example.com');
    const old = await partner.post('/invitations/preview', { token: tokenOf(first.link) });
    expect(old.body.invitation.reason).toBe('revoked');
  });

  it('shares the schedule both ways, records who did what and notifies the other person', async () => {
    await join();
    const created = await partner.post('/schedules', {
      title: 'Workout',
      startDate: tomorrow,
      startTime: '17:00',
      endDate: tomorrow,
      endTime: '18:00',
      priority: 'HIGH',
      reminderMinutes: 30,
    });
    expect(created.status).toBe(201);
    const schedule = created.body.schedule;
    expect(schedule).toMatchObject({ priority: 'HIGH', createdBy: { displayName: 'Bea' } });

    // It is the owner's schedule.
    const mine = await owner.get(`/schedules?start=${tomorrow}&end=${addDays(tomorrow, 1)}`);
    const occ = mine.body.occurrences[0] as OccurrenceDTO;
    expect(occ).toMatchObject({
      title: 'Workout',
      status: 'PENDING',
      createdBy: { displayName: 'Bea' },
    });
    const row = await h.prisma.schedule.findUniqueOrThrow({ where: { id: schedule.id } });
    const ownerRow = await h.prisma.user.findFirstOrThrow({ where: { isOwner: true } });
    expect(row.userId).toBe(ownerRow.id);

    const notes = await owner.get('/notifications');
    expect(notes.body.items[0]).toMatchObject({
      type: 'SCHEDULE_CHANGE',
      title: 'Bea added “Workout”',
      actor: { displayName: 'Bea' },
    });
    expect(notes.body.items[0].body).toContain('with a reminder');

    // The owner edits; she is told, and the editor is recorded.
    const edited = await owner.patch(`/schedules/${schedule.id}`, { title: 'Workout at the gym' });
    expect(edited.body.schedule.updatedBy).toMatchObject({ displayName: 'Ana Reyes' });
    const hers = await partner.get('/notifications');
    expect(hers.body.items[0].title).toBe('Ana Reyes edited “Workout at the gym”');

    // Status per occurrence.
    const done = await partner.put(
      `/schedules/${schedule.id}/occurrences/${occ.originalStart}/status`,
      { status: 'COMPLETED' },
    );
    expect(done.body.schedule.status).toBe('COMPLETED');

    // Activity history: the owner sees what the partner did.
    const activity = await owner.get('/audit-logs?actor=partner');
    const actions = activity.body.items.map((i: { action: string }) => i.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'schedule.created',
        'schedule.updated',
        'partner.invitation.accepted',
      ]),
    );
    expect(
      activity.body.items.every(
        (i: { actor: { displayName: string } }) => i.actor.displayName === 'Bea',
      ),
    ).toBe(true);
    expect(JSON.stringify(activity.body)).not.toMatch(/password|token/i);
  });

  it('enforces permissions on the server and asks the partner to confirm deletions', async () => {
    await join();
    const created = await partner.post('/schedules', {
      title: 'Cooking',
      startDate: today,
      startTime: '19:00',
      endDate: today,
      endTime: '20:00',
    });
    const id = created.body.schedule.id;

    const noConfirm = await partner.delete(`/schedules/${id}`);
    expect(noConfirm.status).toBe(409);
    expect(noConfirm.body.error.code).toBe('CONFIRMATION_REQUIRED');

    const locked = await owner.patch('/workspace/permissions', {
      permissions: { 'security.manage': true },
    });
    expect(locked.status).toBe(400);
    const changed = await owner.patch('/workspace/permissions', {
      permissions: {
        'schedule.create': false,
        'schedule.delete': false,
        'reminders.manage': false,
        'events.view': false,
      },
    });
    expect(changed.body.permissions).toMatchObject({
      'schedule.create': false,
      'schedule.edit': true,
    });

    const denied = await partner.post('/schedules', {
      title: 'Nope',
      startDate: tomorrow,
      startTime: '09:00',
      endDate: tomorrow,
      endTime: '10:00',
    });
    expect(denied.status).toBe(403);
    expect(denied.body.error.message).toContain('permission');
    expect((await partner.delete(`/schedules/${id}?confirm=true`)).status).toBe(403);
    const reminder = await partner.patch(`/schedules/${id}`, { reminderMinutes: 15 });
    expect(reminder.status).toBe(403);
    const ownerForeign = await partner.patch(`/schedules/${id}`, {
      assigneeId: '019b0000-0000-7000-8000-000000000000',
    });
    expect(ownerForeign.status).toBe(400);

    // Without "View upcoming events" she sees today only.
    await owner.post('/schedules', {
      title: 'Next week',
      startDate: addDays(today, 3),
      startTime: '08:00',
      endDate: addDays(today, 3),
      endTime: '09:00',
    });
    const range = await partner.get(`/schedules?start=${today}&end=${addDays(today, 7)}`);
    expect(range.body.occurrences.map((o: OccurrenceDTO) => o.title)).toEqual(['Cooking']);

    await owner.patch('/workspace/permissions', { permissions: { 'schedule.delete': true } });
    expect((await partner.delete(`/schedules/${id}?confirm=true`)).status).toBe(204);
    const notes = await owner.get('/notifications');
    expect(notes.body.items[0].title).toBe('Bea deleted “Cooking”');
  });

  it('shares tasks: she assigns, he completes, each is told', async () => {
    await join();
    const meRes = await partner.get('/auth/me');
    const partnerId = meRes.body.user.id as string;
    const t = await partner.post('/tasks', {
      title: 'Buy groceries',
      dueDate: tomorrow,
      notes: 'Eggs and rice',
    });
    expect(t.status).toBe(201);
    expect(t.body.task.createdBy).toMatchObject({ displayName: 'Bea' });
    const assigned = await owner.post('/tasks', {
      title: 'Pick up laundry',
      assigneeId: partnerId,
    });
    expect(assigned.body.task.assignee).toMatchObject({ displayName: 'Bea' });

    const done = await owner.post(`/tasks/${t.body.task.id}/complete`);
    expect(done.body.task.completedBy).toMatchObject({ displayName: 'Ana Reyes' });
    const hers = await partner.get('/notifications');
    expect(hers.body.items.map((n: { title: string }) => n.title)).toContain(
      'Ana Reyes completed “Buy groceries”',
    );

    const byPartner = await owner.get('/tasks?status=all&createdBy=partner');
    expect(byPartner.body.items.map((x: { title: string }) => x.title)).toEqual(['Buy groceries']);

    // She can't delete the owner's own tasks.
    const del = await partner.delete(`/tasks/${assigned.body.task.id}?confirm=true`);
    expect(del.status).toBe(403);

    // Notification preferences are per person.
    await owner.patch('/notifications/preferences', { types: { TASK_UPDATE: false } });
    await partner.post('/tasks', { title: 'Quiet task' });
    const ownerNotes = await owner.get('/notifications');
    expect(ownerNotes.body.items.map((n: { title: string }) => n.title)).not.toContain(
      'Bea added a task: “Quiet task”',
    );
  });

  it('removes the partner at once and lets her be invited again', async () => {
    await join();
    expect((await partner.get('/auth/me')).status).toBe(200);
    const revoked = await owner.post('/workspace/partner/revoke');
    expect(revoked.body.partner).toMatchObject({ status: 'REVOKED' });
    // Every one of her sessions ends at once.
    expect((await partner.get('/auth/me')).status).toBe(401);
    expect(await h.prisma.session.count({ where: { user: { email: PARTNER_EMAIL } } })).toBe(0);

    // V2: her account is her own, so she can still sign in to her own space...
    const own = new ApiClient(h.app);
    const login = await own.post('/auth/login', {
      email: PARTNER_EMAIL,
      password: PARTNER.password,
    });
    expect(login.status).toBe(200);
    expect(login.body.partnerOf).toBeNull();
    // ...but nothing in Ana's workspace answers her any more.
    own.space = 'workspace';
    const refused = await own.get('/tasks');
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('WORKSPACE_UNAVAILABLE');
    // /auth/me answers from her own space so the app can switch back.
    const me = await own.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      space: 'personal',
      partnerOf: null,
      access: { role: 'OWNER' },
    });
    own.space = null;

    // Invited again, she accepts with the account she already has.
    const { link } = await invite();
    const asNew = await new ApiClient(h.app).post('/auth/accept-invitation', {
      token: tokenOf(link),
      ...PARTNER,
    });
    expect(asNew.status).toBe(409);
    expect(asNew.body.error.code).toBe('ACCOUNT_EXISTS');
    const rejoin = await own.post('/workspace/join', { token: tokenOf(link) });
    expect(rejoin.status).toBe(201);
    expect(rejoin.body.ownerName).toBe('Ana Reyes');
    expect(await h.prisma.user.count({ where: { email: PARTNER_EMAIL } })).toBe(1);
    own.space = 'workspace';
    expect((await own.get('/auth/me')).body.access).toMatchObject({ role: 'PARTNER' });
  });

  it('streams live changes to the other person and ends a removed partner’s stream', async () => {
    await join();
    const server = h.app.listen(0);
    const { port } = server.address() as AddressInfo;
    try {
      const cookieFor = async (email: string, password: string) => {
        const csrf = await request(h.app).get(`${API_PREFIX}/auth/csrf`);
        const csrfCookie = (csrf.headers['set-cookie'] as unknown as string[])
          .map((c) => c.split(';')[0])
          .join('; ');
        const res = await request(h.app)
          .post(`${API_PREFIX}/auth/login`)
          .set('Cookie', csrfCookie)
          .set('x-csrf-token', csrf.body.csrfToken)
          .send({ email, password });
        return (res.headers['set-cookie'] as unknown as string[])
          .map((c) => c.split(';')[0])
          .join('; ');
      };
      const ownerCookie = await cookieFor(OWNER.email, OWNER.password);
      const partnerCookie = await cookieFor(PARTNER_EMAIL, PARTNER.password);

      const open = async (cookie: string, space = '') => {
        const res = await fetch(`http://127.0.0.1:${port}${API_PREFIX}/events${space}`, {
          headers: { cookie },
        });
        expect(res.headers.get('content-type')).toContain('text/event-stream');
        const reader = res.body!.getReader();
        const decoder = new TextDecoder();
        let text = '';
        return {
          async until(pattern: RegExp, ms = 3000) {
            const deadline = Date.now() + ms;
            while (!pattern.test(text) && Date.now() < deadline) {
              const chunk = await Promise.race([
                reader.read(),
                new Promise<{ done: true; value: undefined }>((r) =>
                  setTimeout(() => r({ done: true, value: undefined }), 200),
                ),
              ]);
              if (chunk.value) text += decoder.decode(chunk.value);
              else if (chunk.done && !pattern.test(text) && text.includes('revoked')) break;
            }
            return text;
          },
          close: () => reader.cancel(),
        };
      };
      const ownerStream = await open(ownerCookie);
      await ownerStream.until(/event: ready/);
      // EventSource can't send headers: the partner's view of the workspace says so in the URL.
      const partnerStream = await open(partnerCookie, '?space=workspace');
      await partnerStream.until(/event: ready/);

      await partner.post('/tasks', { title: 'Live task' });
      const seen = await ownerStream.until(/"topic":"tasks"/);
      expect(seen).toContain('"topic":"tasks"');
      expect(seen).not.toContain('Live task'); // events carry no record data

      await owner.post('/workspace/partner/revoke');
      const ended = await partnerStream.until(/event: revoked/);
      expect(ended).toContain('event: revoked');
      await ownerStream.close();
    } finally {
      server.close();
    }
  });
});
