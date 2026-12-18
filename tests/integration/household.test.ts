import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  todayLocal,
  weekdayOf,
  type ChoreAgendaResponse,
  type ChoreDTO,
} from '@sls/shared';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

describe('household chores', () => {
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

  const chore = (body: Record<string, unknown>) =>
    client.post('/household/chores', {
      category: 'cleaning',
      startDate: addDays(today, -14),
      ...body,
    });

  it('creates daily, weekly and monthly chores with readable schedules', async () => {
    const daily = await chore({
      title: 'Wash the dishes',
      category: 'kitchen',
      frequency: 'DAILY',
    });
    expect(daily.status).toBe(201);
    expect(daily.body.chore).toMatchObject({
      scheduleText: 'Every day',
      nextDue: today,
      overdueSince: null,
    });

    const weekly = await chore({
      title: 'Laundry',
      category: 'laundry',
      frequency: 'WEEKLY',
      weekdays: [6],
    });
    expect(weekly.body.chore.scheduleText).toBe('Every Saturday');
    const monthly = await chore({ title: 'Clean the fridge', frequency: 'MONTHLY', dayOfMonth: 1 });
    expect(monthly.body.chore.scheduleText).toBe('Monthly on the 1st');

    const noDays = await chore({ title: 'X', frequency: 'WEEKLY', weekdays: [] });
    expect(noDays.status).toBe(400);
    expect(noDays.body.error.details[0].path).toBe('weekdays');
    expect((await chore({ title: 'Y', frequency: 'MONTHLY' })).status).toBe(400);
  });

  it('ticks off a due date once, shows overdue chores, and can be undone', async () => {
    const wd = weekdayOf(addDays(today, -1));
    const { chore: c } = (
      await chore({ title: 'Water the plants', frequency: 'WEEKLY', weekdays: [wd] })
    ).body as {
      chore: ChoreDTO;
    };
    expect(c.overdueSince).toBe(addDays(today, -1));

    const agenda = (await client.get(`/household/agenda?from=${today}&to=${addDays(today, 6)}`))
      .body as ChoreAgendaResponse;
    expect(agenda.overdue).toEqual([
      expect.objectContaining({ choreId: c.id, date: addDays(today, -1), overdue: true }),
    ]);
    expect(agenda.items.map((i) => i.date)).toEqual([addDays(today, 6)]);

    const done = await client.post(`/household/chores/${c.id}/done`, { date: addDays(today, -1) });
    expect(done.status).toBe(200);
    expect(done.body.chore).toMatchObject({ overdueSince: null, lastDone: addDays(today, -1) });
    expect(
      (await client.post(`/household/chores/${c.id}/done`, { date: addDays(today, -1) })).status,
    ).toBe(409);
    // Not a due date, or too far ahead.
    expect((await client.post(`/household/chores/${c.id}/done`, { date: today })).status).toBe(400);
    expect(
      (await client.post(`/household/chores/${c.id}/done`, { date: addDays(today, 13) })).status,
    ).toBe(400);

    const history = (await client.get(`/household/chores/${c.id}/history`)).body.items;
    expect(history).toHaveLength(1);
    const undone = await client.delete(`/household/chores/${c.id}/done/${addDays(today, -1)}`);
    expect(undone.body.chore.overdueSince).toBe(addDays(today, -1));
  });

  it('reminds at the chore time on due days, unless done, and pauses when inactive', async () => {
    const { chore: c } = (
      await chore({ title: 'Take out the trash', frequency: 'DAILY', reminderTime: '19:00' })
    ).body;
    const window = { from: new Date(`${today}T10:00:00Z`), to: new Date(`${today}T12:00:00Z`) };
    // 19:00 Manila = 11:00 UTC
    const userId = (await h.prisma.chore.findFirstOrThrow()).userId;
    const notices = await h.services.household.notices(userId, window.from, window.to);
    expect(notices.map((n) => [n.title, n.dedupeKey])).toEqual([
      ['Take out the trash', `chore:${c.id}:${today}`],
    ]);
    await client.post(`/household/chores/${c.id}/done`, { date: today });
    expect(await h.services.household.notices(userId, window.from, window.to)).toEqual([]);
    await client.patch(`/household/chores/${c.id}`, { active: false });
    const list = (await client.get('/household/chores')).body.items as ChoreDTO[];
    expect(list[0]).toMatchObject({ active: false, nextDue: null });
  });

  it('stays owner-scoped', async () => {
    const other = await createOtherUser(h.prisma);
    const theirs = await h.prisma.chore.create({
      data: {
        userId: other.id,
        title: 'Theirs',
        category: 'other',
        frequency: 'DAILY',
        startDate: new Date(),
      },
    });
    expect((await client.post(`/household/chores/${theirs.id}/done`, { date: today })).status).toBe(
      404,
    );
    expect((await client.get('/household/chores')).body.items).toHaveLength(0);
  });
});
