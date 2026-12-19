import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  todayLocal,
  type ChoreDTO,
  type ChoreOccurrenceDTO,
  type NotificationDTO,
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

describe('V2 core life: the shared household checklist', () => {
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

  const connect = async () => {
    const inv = await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    const partner = new ApiClient(h.app, 'workspace');
    await partner.post('/auth/accept-invitation', { token: tokenOf(inv.body.link), ...PARTNER });
    return partner;
  };
  const chore = async (client: ApiClient, body: Record<string, unknown>) => {
    const res = await client.post('/household/chores', {
      category: 'kitchen',
      frequency: 'DAILY',
      startDate: today,
      ...body,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.chore as ChoreDTO;
  };
  const agenda = async (client: ApiClient) =>
    (await client.get(`/household/agenda?from=${today}&to=${addDays(today, 3)}`)).body
      .items as ChoreOccurrenceDTO[];

  it('needs a partner before a chore can be theirs or shared in turns', async () => {
    const res = await owner.post('/household/chores', {
      title: 'Wash dishes',
      category: 'kitchen',
      frequency: 'DAILY',
      startDate: today,
      assignment: 'TAKE_TURNS',
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('Invite a partner first');
    expect((await chore(owner, { title: 'Wash dishes' })).assignment).toBe('ANYONE');
  });

  it('takes turns, shows whose turn it is and who ticked it off', async () => {
    const partner = await connect();
    await owner.patch('/workspace/permissions', { permissions: { 'household.manage': true } });
    const dishes = await chore(owner, { title: 'Wash dishes', assignment: 'TAKE_TURNS' });
    expect(dishes).toMatchObject({ assignment: 'TAKE_TURNS', nextTurn: 'OWNER' });
    const turns = (await agenda(owner))
      .filter((o) => o.choreId === dishes.id)
      .map((o) => `${o.date}:${o.turn}`);
    expect(turns).toEqual([
      `${today}:OWNER`,
      `${addDays(today, 1)}:PARTNER`,
      `${addDays(today, 2)}:OWNER`,
      `${addDays(today, 3)}:PARTNER`,
    ]);

    // Bea ticks today's off: it says so for both of them.
    const done = await partner.post(`/household/chores/${dishes.id}/done`, { date: today });
    expect(done.status).toBe(200);
    const mine = (await agenda(owner)).find((o) => o.choreId === dishes.id && o.date === today);
    expect(mine).toMatchObject({ done: true, completedBy: { displayName: 'Bea' } });
    const history = (await owner.get(`/household/chores/${dishes.id}/history`)).body.items;
    expect(history[0].completedBy.displayName).toBe('Bea');

    // A partner with permission can set who does it too.
    const trash = await chore(partner, { title: 'Take out the trash', assignment: 'PARTNER' });
    expect(trash.assignment).toBe('PARTNER');
  });

  it('reminds whoever the chore is for that day', async () => {
    const partner = await connect();
    await owner.patch('/workspace/permissions', { permissions: { 'household.manage': true } });
    await chore(owner, { title: 'Wash dishes', assignment: 'TAKE_TURNS', reminderTime: '19:00' });
    await chore(owner, { title: 'Water plants', assignment: 'OWNER', reminderTime: '19:00' });
    await chore(owner, { title: 'Feed the cat', assignment: 'PARTNER', reminderTime: '19:00' });
    // Two days of reminders: today the dishes are his, tomorrow hers.
    const window = {
      from: new Date(`${today}T10:00:00Z`),
      to: new Date(`${addDays(today, 1)}T12:00:00Z`),
    };
    await h.services.reminders.dispatch(window);
    const titles = async (client: ApiClient) =>
      ((await client.get('/notifications')).body.items as NotificationDTO[])
        .filter((n) => n.type === 'CHORE_REMINDER')
        .map((n) => `${n.title}: ${n.body}`)
        .sort();
    expect(await titles(owner)).toEqual([
      'Wash dishes: Kitchen, due today',
      'Water plants: Kitchen, due today',
      'Water plants: Kitchen, due today',
    ]);
    expect(await titles(partner)).toEqual([
      'Feed the cat: Kitchen, your turn today',
      'Feed the cat: Kitchen, your turn today',
      'Wash dishes: Kitchen, your turn today',
    ]);

    // Without the household permission her reminders go back to him.
    await owner.patch('/workspace/permissions', { permissions: { 'household.manage': false } });
    const next = {
      from: new Date(`${addDays(today, 1)}T12:00:00Z`),
      to: new Date(`${addDays(today, 2)}T12:00:00Z`),
    };
    await h.services.reminders.dispatch(next);
    expect((await titles(owner)).filter((t) => t.startsWith('Feed the cat'))).toHaveLength(1);
  });
});
