import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayLocal, type OccurrenceDTO, type TaskDTO } from '@sls/shared';
import {
  ApiClient,
  createHarness,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const PARTNER = { displayName: 'Bea', password: 'a different long passphrase' };
const tokenOf = (link: string) => link.slice(link.indexOf('#') + 1);

describe('V2 collaboration: private and shared records, roles and module permissions', () => {
  let h: TestHarness;
  let owner: ApiClient;
  let partner: ApiClient;
  let partnerHome: ApiClient;
  const today = todayLocal();
  const tomorrow = addDays(today, 1);
  const week = `start=${today}&end=${addDays(today, 7)}`;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    owner = new ApiClient(h.app);
    await setupOwner(owner);
    const inv = await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    partner = new ApiClient(h.app, 'workspace');
    const joined = await partner.post('/auth/accept-invitation', {
      token: tokenOf(inv.body.link),
      ...PARTNER,
    });
    expect(joined.status).toBe(201);
    // The same signed-in partner, looking at her own life.
    partnerHome = partner.inSpace('personal');
  });
  afterAll(() => h.close());

  const slot = (title: string, extra: Record<string, unknown> = {}) => ({
    title,
    startDate: tomorrow,
    startTime: '09:00',
    endDate: tomorrow,
    endTime: '10:00',
    ...extra,
  });
  const titlesIn = async (client: ApiClient) =>
    ((await client.get(`/schedules?${week}`)).body.occurrences as OccurrenceDTO[]).map(
      (o) => o.title,
    );
  const taskTitles = async (client: ApiClient) =>
    ((await client.get('/tasks')).body.items as TaskDTO[]).map((t) => t.title);

  it('keeps private schedules and tasks away from the partner, everywhere', async () => {
    const shared = (await owner.post('/schedules', slot('Team lunch'))).body.schedule;
    expect(shared.visibility).toBe('SHARED');
    const secret = await owner.post('/schedules', {
      ...slot('Therapy', { startTime: '11:00', endTime: '12:00' }),
      visibility: 'PRIVATE',
    });
    expect(secret.status).toBe(201);
    const secretId = secret.body.schedule.id as string;
    const secretTask = (
      await owner.post('/tasks', { title: 'Birthday gift for Bea', visibility: 'PRIVATE' })
    ).body.task as TaskDTO;
    await owner.post('/tasks', { title: 'Pay rent' });

    expect(await titlesIn(owner)).toEqual(['Team lunch', 'Therapy']);
    expect(await titlesIn(partner)).toEqual(['Team lunch']);
    expect((await taskTitles(owner)).sort()).toEqual(['Birthday gift for Bea', 'Pay rent']);
    expect(await taskTitles(partner)).toEqual(['Pay rent']);

    // Not by id either: reading, changing, deleting or discussing it.
    expect((await partner.get(`/schedules/${secretId}`)).status).toBe(404);
    expect((await partner.patch(`/schedules/${secretId}`, { title: 'x' })).status).toBe(404);
    expect((await partner.delete(`/schedules/${secretId}`)).status).toBe(404);
    expect((await partner.get(`/tasks/${secretTask.id}`)).status).toBe(404);
    expect((await partner.patch(`/tasks/${secretTask.id}`, { title: 'x' })).status).toBe(404);
    const linked = await partner.post('/notes', {
      kind: 'INSTRUCTION',
      body: 'Hmm?',
      taskId: secretTask.id,
    });
    expect(linked.status).toBe(400);
    expect(linked.body.error.message + JSON.stringify(linked.body.error.fields)).toContain(
      'not in your shared workspace',
    );

    // The Command Center counts only what is shared.
    const center = (await partner.get('/partner/command-center')).body;
    expect(JSON.stringify(center)).not.toContain('Therapy');
    expect(JSON.stringify(center)).not.toContain('Birthday gift');

    // Creating a private item tells the partner nothing.
    const notes = (await partner.get('/notifications')).body.items as Array<{ title: string }>;
    expect(notes.map((n) => n.title).join(' ')).not.toMatch(/Therapy|Birthday/);

    // Only the owner can change visibility; making it shared shows it to the partner.
    await owner.patch(`/schedules/${secretId}`, { visibility: 'SHARED' });
    expect(await titlesIn(partner)).toEqual(['Team lunch', 'Therapy']);
    const sneaky = await partner.patch(`/schedules/${shared.id}`, { visibility: 'PRIVATE' });
    expect(sneaky.status).toBe(200);
    expect(sneaky.body.schedule.visibility).toBe('SHARED');
  });

  it('shares what the partner adds, and keeps her own life private by default', async () => {
    const added = await partner.post('/tasks', { title: 'Buy rice', visibility: 'PRIVATE' });
    expect(added.status).toBe(201);
    // Whatever she adds to his workspace is for both of them.
    expect(added.body.task.visibility).toBe('SHARED');
    expect(await taskTitles(owner)).toContain('Buy rice');

    // In her own space, a partner's new items start private (she can share them).
    const own = await partnerHome.post('/schedules', slot('Pilates'));
    expect(own.body.schedule.visibility).toBe('PRIVATE');
    const sharedOwn = await partnerHome.post('/schedules', {
      ...slot('Dinner at Mama’s', { startTime: '18:00', endTime: '20:00' }),
      visibility: 'SHARED',
    });
    expect(sharedOwn.body.schedule.visibility).toBe('SHARED');
    // His own records in his space start shared.
    expect((await owner.post('/tasks', { title: 'Water plants' })).body.task.visibility).toBe(
      'SHARED',
    );
    // Neither space shows the other person's own records.
    expect(await titlesIn(owner)).toEqual([]);
    expect(await titlesIn(partnerHome)).toEqual(['Pilates', 'Dinner at Mama’s']);
  });

  it('keeps what someone planned before joining private to them', async () => {
    // Dan has his own account and plans before he joins anyone.
    const dan = new ApiClient(h.app);
    const reg = await dan.post('/auth/register', {
      displayName: 'Dan Cruz',
      username: 'dan.cruz',
      email: 'dan@example.com',
      password: 'adobo at kanin 2026',
      confirmPassword: 'adobo at kanin 2026',
    });
    expect(reg.status, JSON.stringify(reg.body)).toBe(201);
    await dan.post('/auth/complete-setup', { mode: 'SOLO' });
    expect((await dan.post('/tasks', { title: 'Dan’s errand' })).body.task.visibility).toBe(
      'SHARED',
    );
    await dan.post('/schedules', slot('Dan’s dentist'));

    // He leaves Bea's place free by joining a second owner's workspace instead.
    const cara = new ApiClient(h.app);
    await cara.post('/auth/register', {
      displayName: 'Cara Lim',
      username: 'cara',
      email: 'cara@example.com',
      password: 'adobo at kanin 2026',
      confirmPassword: 'adobo at kanin 2026',
    });
    const inv = await cara.post('/workspace/invitations', { email: 'dan@example.com' });
    const joined = await dan.post('/workspace/join', { token: tokenOf(inv.body.link) });
    expect(joined.status, JSON.stringify(joined.body)).toBe(201);

    const timeline = await cara.get(`/together/timeline?${week}`);
    expect(timeline.body.items.map((i: { title: string }) => i.title)).toEqual([]);
    const tasks = (await dan.get('/tasks')).body.items as TaskDTO[];
    expect(tasks.map((t) => [t.title, t.visibility])).toEqual([['Dan’s errand', 'PRIVATE']]);
  });

  it('applies role presets and names custom roles', async () => {
    let ws = (await owner.get('/workspace')).body;
    expect(ws).toMatchObject({ partnerRole: 'PARTNER', partnerRoleName: null });
    expect((await partner.get('/auth/me')).body.access.roleLabel).toBe('Partner');

    // Viewer: sees, changes nothing.
    ws = (await owner.patch('/workspace/role', { role: 'VIEWER' })).body;
    expect(ws.partnerRole).toBe('VIEWER');
    expect(ws.permissions['schedule.view']).toBe(true);
    expect(ws.permissions['schedule.create']).toBe(false);
    expect((await partner.post('/schedules', slot('Nope'))).status).toBe(403);
    expect((await partner.get(`/schedules?${week}`)).status).toBe(200);
    expect((await partner.get('/auth/me')).body.access.roleLabel).toBe('Viewer');

    // Household helper: meals, groceries and chores too.
    ws = (await owner.patch('/workspace/role', { role: 'HOUSEHOLD' })).body;
    expect(ws.permissions).toMatchObject({
      'meals.manage': true,
      'groceries.manage': true,
      'household.manage': true,
      'finance.manage': false,
    });
    expect((await partner.get('/recipes')).status).toBe(200);

    // Changing one permission turns it into a custom role, which can be named.
    ws = (await owner.patch('/workspace/permissions', { permissions: { 'sleep.manage': true } }))
      .body;
    expect(ws.partnerRole).toBe('CUSTOM');
    ws = (await owner.patch('/workspace/role', { role: 'CUSTOM', name: 'Caregiver' })).body;
    expect(ws).toMatchObject({ partnerRole: 'CUSTOM', partnerRoleName: 'Caregiver' });
    expect((await partner.get('/auth/me')).body.access.roleLabel).toBe('Caregiver');
    // Matching a preset again goes back to it.
    ws = (await owner.patch('/workspace/permissions', { permissions: { 'sleep.manage': false } }))
      .body;
    expect(ws).toMatchObject({ partnerRole: 'HOUSEHOLD', partnerRoleName: null });

    // Only the owner sets roles, and only known ones.
    expect((await partner.patch('/workspace/role', { role: 'PARTNER' })).status).toBe(403);
    expect((await owner.patch('/workspace/role', { role: 'ADMIN' })).status).toBe(400);
  });

  it('opens each part of the app only with its permission, and never the AI or health', async () => {
    await owner.post('/recipes', {
      name: 'Sinigang',
      category: 'main',
      servings: 2,
      ingredients: [{ name: 'Pork', quantity: '0.5', unit: 'kg' }],
      steps: [{ text: 'Simmer.' }],
    });
    await owner.post('/habits', {
      area: 'exercise',
      name: 'Walk',
      target: 'DAILY',
      startDate: today,
    });

    const areas: Array<[string, string]> = [
      ['/recipes', 'meals.manage'],
      ['/groceries/lists', 'groceries.manage'],
      ['/household/chores', 'household.manage'],
      ['/sleep/logs', 'sleep.manage'],
      ['/habits', 'habits.manage'],
      ['/bills', 'finance.manage'],
    ];
    for (const [path] of areas) expect((await partner.get(path)).status, path).toBe(403);

    await owner.patch('/workspace/permissions', {
      permissions: Object.fromEntries(areas.map(([, key]) => [key, true])),
    });
    for (const [path] of areas) expect((await partner.get(path)).status, path).toBe(200);
    // And it is the owner's data she sees.
    expect((await partner.get('/recipes')).body.items.map((r: { name: string }) => r.name)).toEqual(
      ['Sinigang'],
    );
    expect((await partner.get('/habits')).body.items.map((x: { name: string }) => x.name)).toEqual([
      'Walk',
    ]);
    // In her own space, her own (empty) records.
    expect((await partnerHome.get('/recipes')).body.items).toEqual([]);

    // Never: AI features, health records, backups.
    await owner.patch('/workspace/permissions', { permissions: { 'nutrition.manage': true } });
    expect((await partner.post('/nutrition/analyze-photo', {})).status).toBe(403);
    expect((await partner.post('/reports/summary', {})).status).toBe(403);
    expect((await partner.get('/health/records')).status).toBe(403);
    expect((await partner.get('/backup/status')).status).toBe(403);
    // The AI permission can't be switched on yet.
    await owner.patch('/workspace/permissions', { permissions: { 'ai.access': true } });
    expect((await owner.get('/workspace')).body.permissions['ai.access']).toBe(false);
  });
});
