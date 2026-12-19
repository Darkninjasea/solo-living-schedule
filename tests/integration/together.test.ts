import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  todayLocal,
  type FeedItem,
  type TimelineItem,
  type TogetherOverview,
} from '@sls/shared';
import {
  ApiClient,
  createHarness,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const PARTNER = { displayName: 'Bea', password: 'a different long passphrase' };
const tokenOf = (link: string) => link.slice(link.indexOf('#') + 1);

describe('V2 Together: overview, unified timeline and activity feed', () => {
  let h: TestHarness;
  let owner: ApiClient;
  let partner: ApiClient;
  let partnerHome: ApiClient;
  let ownerName: string;
  const today = todayLocal();
  const tomorrow = addDays(today, 1);
  const week = `start=${tomorrow}&end=${addDays(tomorrow, 7)}`;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    owner = new ApiClient(h.app);
    await setupOwner(owner);
    ownerName = (await owner.get('/auth/me')).body.user.displayName;
  });
  afterAll(() => h.close());

  const connect = async () => {
    const inv = await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    partner = new ApiClient(h.app, 'workspace');
    const joined = await partner.post('/auth/accept-invitation', {
      token: tokenOf(inv.body.link),
      ...PARTNER,
    });
    expect(joined.status).toBe(201);
    partnerHome = partner.inSpace('personal');
  };
  const slot = (
    title: string,
    start: string,
    end: string,
    extra: Record<string, unknown> = {},
  ) => ({
    title,
    startDate: tomorrow,
    startTime: start,
    endDate: tomorrow,
    endTime: end,
    ...extra,
  });
  const timeline = async (client: ApiClient, q = week) => {
    const res = await client.get(`/together/timeline?${q}`);
    expect(res.status).toBe(200);
    return res.body as { items: TimelineItem[]; free: Array<{ date: string; minutes: number }> };
  };
  const bySide = (items: TimelineItem[]) => Object.fromEntries(items.map((i) => [i.title, i.side]));
  const feed = async (client: ApiClient) =>
    ((await client.get('/together/feed')).body.items as FeedItem[]).map(
      (f) => `${f.actor === 'me' ? 'You' : f.actorName} ${f.text}`,
    );

  it('says when nobody is connected yet', async () => {
    const res = await owner.get('/together');
    expect(res.status).toBe(200);
    const o = res.body as TogetherOverview;
    expect(o).toMatchObject({ connected: false, partner: null, myRole: null, freeTogether: [] });
    expect((await owner.get('/together/feed')).body.items).toEqual([]);
  });

  it('puts both lives on one timeline: mine, theirs (shared only) and together', async () => {
    await connect();
    await owner.post('/schedules', slot('Gym', '07:00', '08:00'));
    await owner.post('/schedules', slot('Doctor', '09:00', '10:00', { visibility: 'PRIVATE' }));
    await owner.post('/tasks', { title: 'Pay rent', dueDate: tomorrow });
    // Bea adds to his workspace: that involves both of them.
    await partner.post('/schedules', slot('Date night', '19:00', '21:00'));
    // Her own life: one shared, one private.
    await partnerHome.post(
      '/schedules',
      slot('Pilates', '12:00', '13:00', { visibility: 'SHARED' }),
    );
    await partnerHome.post('/schedules', slot('Secret plan', '15:00', '16:00'));
    await partnerHome.post('/tasks', {
      title: 'Call Mama',
      dueDate: tomorrow,
      visibility: 'SHARED',
    });

    const mine = bySide((await timeline(owner)).items);
    expect(mine).toEqual({
      Gym: 'mine',
      Doctor: 'mine',
      'Pay rent': 'mine',
      'Date night': 'together',
      Pilates: 'theirs',
      'Call Mama': 'theirs',
    });
    const hers = bySide((await timeline(partner)).items);
    expect(hers).toEqual({
      Gym: 'theirs',
      'Pay rent': 'theirs',
      'Date night': 'together',
      Pilates: 'mine',
      'Secret plan': 'mine',
      'Call Mama': 'mine',
    });
    // The space the app is showing makes no difference.
    expect(bySide((await timeline(partnerHome)).items)).toEqual(hers);

    // Links open the viewer's own pages, or the workspace they're a partner in, never hers for him.
    const ownerItems = (await timeline(owner)).items;
    expect(ownerItems.find((i) => i.title === 'Pilates')?.link).toBeNull();
    expect(ownerItems.find((i) => i.title === 'Gym')?.link).toContain('/schedule');
    const herGym = (await timeline(partner)).items.find((i) => i.title === 'Gym');
    expect(herGym?.link).toContain('space=workspace');

    // Free together counts only what he can see: her private 15:00 plan doesn't block him.
    const free = (await timeline(owner, `start=${tomorrow}&end=${addDays(tomorrow, 1)}`)).free;
    // 08–09, 10–12, 13–19 (date night at 19:00), 21–22
    expect(free.map((f) => f.minutes)).toEqual([60, 120, 360, 60]);
  });

  it('follows what the owner allows a partner to see', async () => {
    await connect();
    await owner.post('/schedules', slot('Gym', '07:00', '08:00'));
    await owner.post('/tasks', { title: 'Pay rent', dueDate: tomorrow });
    await owner.post('/household/chores', {
      title: 'Sweep',
      category: 'cleaning',
      frequency: 'DAILY',
      startDate: today,
    });
    expect(bySide((await timeline(owner)).items)).toMatchObject({ Sweep: 'household' });
    // Without household permission she doesn't see his chores.
    expect(bySide((await timeline(partner)).items)).not.toHaveProperty('Sweep');
    await owner.patch('/workspace/permissions', { permissions: { 'household.manage': true } });
    expect(bySide((await timeline(partner)).items)).toMatchObject({ Sweep: 'household' });

    // Viewer without upcoming events: today only.
    await owner.patch('/workspace/permissions', {
      permissions: { 'events.view': false, 'household.manage': false },
    });
    expect(bySide((await timeline(partner)).items)).toEqual({});
    await owner.patch('/workspace/permissions', { permissions: { 'schedule.view': false } });
    await owner.post('/schedules', {
      title: 'Lunch today',
      startDate: today,
      startTime: '23:00',
      endDate: today,
      endTime: '23:30',
    });
    expect(bySide((await timeline(partner, `start=${today}&end=${tomorrow}`)).items)).toEqual({});
  });

  it('gives an overview with counts and free time', async () => {
    await connect();
    await owner.post('/tasks', { title: 'Mine' });
    await owner.post('/tasks', { title: 'Hidden', visibility: 'PRIVATE' });
    await partner.post('/tasks', { title: 'Hers in his list' });
    await partnerHome.post('/tasks', { title: 'Shared from her', visibility: 'SHARED' });
    await partnerHome.post('/tasks', { title: 'Her secret' });

    const o = (await owner.get('/together')).body as TogetherOverview;
    expect(o).toMatchObject({
      connected: true,
      myRole: 'OWNER',
      roleLabel: 'Partner',
      partner: { displayName: 'Bea' },
      openTasks: { mine: 2, together: 1, theirs: 1 },
    });
    expect(o.since).toBeTruthy();
    const b = (await partnerHome.get('/together')).body as TogetherOverview;
    expect(b).toMatchObject({
      myRole: 'PARTNER',
      partner: { displayName: ownerName },
      openTasks: { mine: 2, together: 1, theirs: 1 },
    });
    expect(Array.isArray(b.freeTogether)).toBe(true);
  });

  it('tells each of them what the other did, without anything private', async () => {
    await connect();
    await partner.post('/schedules', slot('Date night', '19:00', '21:00'));
    const shared = (await owner.post('/tasks', { title: 'Buy rice' })).body.task;
    await owner.post(`/tasks/${shared.id}/complete`, {});
    await owner.post('/tasks', { title: 'Surprise gift', visibility: 'PRIVATE' });
    await partnerHome.post(
      '/schedules',
      slot('Pilates', '12:00', '13:00', { visibility: 'SHARED' }),
    );
    await partnerHome.post('/schedules', slot('Secret plan', '15:00', '16:00'));
    await owner.patch('/workspace/role', { role: 'HOUSEHOLD' });

    // Groceries: three ticks are one line; finishing the shopping is its own.
    const made = (
      await partner.post('/groceries/lists', { name: 'Market', items: [{ name: 'Eggs' }] })
    ).body;
    const list = made.list;
    await partner.patch(`/groceries/lists/${list.id}`, { name: 'Weekend market!' });
    await partner.patch(`/groceries/items/${made.items[0].id}`, { purchased: true });
    const done = await partner.post(`/groceries/lists/${list.id}/complete`, {
      date: today,
      recordExpense: false,
      addToInventory: false,
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    // Recording the expense would need "Manage finances".
    const made2 = (
      await partner.post('/groceries/lists', { name: 'Sari-sari', items: [{ name: 'Salt' }] })
    ).body;
    const list2 = made2.list;
    await partner.patch(`/groceries/items/${made2.items[0].id}`, { purchased: true });
    const denied = await partner.post(`/groceries/lists/${list2.id}/complete`, {
      date: today,
      recordExpense: true,
      amount: '20.00',
      addToInventory: false,
    });
    expect(denied.status).toBe(403);

    const his = await feed(owner);
    expect(his).toEqual([
      'Bea updated the grocery list',
      'Bea finished the grocery shopping for “Weekend market!”',
      'Bea updated the grocery list',
      'You made Bea a Household helper',
      'Bea added “Pilates”',
      'You completed “Buy rice”',
      'You added the task “Buy rice”',
      'Bea added “Date night” to your schedule',
      'Bea joined your workspace',
    ]);
    const hers = await feed(partnerHome);
    expect(hers).toEqual([
      'You updated the grocery list',
      'You finished the grocery shopping for “Weekend market!”',
      'You updated the grocery list',
      `${ownerName} made you a Household helper`,
      'You added “Pilates”',
      `${ownerName} completed “Buy rice”`,
      `${ownerName} added the task “Buy rice”`,
      `You added “Date night” to ${ownerName}’s schedule`,
      `You joined ${ownerName}’s workspace`,
    ]);
    expect([...his, ...hers].join(' ')).not.toMatch(/Surprise|Secret/);

    // Making a shared record private later takes it out of her feed.
    await owner.patch(`/tasks/${shared.id}`, { visibility: 'PRIVATE' });
    expect((await feed(partnerHome)).join(' ')).not.toContain('Buy rice');
  });

  it('pages through a long feed', async () => {
    await connect();
    for (let i = 0; i < 30; i += 1) await partner.post('/tasks', { title: `Task ${i}` });
    const first = (await owner.get('/together/feed')).body;
    expect(first.items).toHaveLength(25);
    expect(first.nextCursor).toMatch(/^\d+$/);
    const second = (await owner.get(`/together/feed?cursor=${first.nextCursor}`)).body;
    expect(second.items.map((f: FeedItem) => f.text)).toEqual([
      'added the task “Task 4” to your tasks',
      'added the task “Task 3” to your tasks',
      'added the task “Task 2” to your tasks',
      'added the task “Task 1” to your tasks',
      'added the task “Task 0” to your tasks',
      'joined your workspace',
    ]);
    expect(second.nextCursor).toBeNull();
    expect((await owner.get('/together/feed?cursor=abc')).status).toBe(400);
  });
});
