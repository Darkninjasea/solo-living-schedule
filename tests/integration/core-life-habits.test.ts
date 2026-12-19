import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  todayLocal,
  type AchievementDTO,
  type ChallengeDTO,
  type FeedItem,
  type HabitDTO,
  type HabitTrackerDTO,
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

describe('V2 core life: measured habits, reminders and achievements', () => {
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

  const habit = async (body: Record<string, unknown>) => {
    const res = await owner.post('/habits', {
      area: 'reading',
      target: 'DAILY',
      startDate: addDays(today, -10),
      ...body,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.habit as HabitDTO;
  };
  const log = async (id: string, date: string, body: Record<string, unknown>) => {
    const res = await owner.put(`/habits/${id}/checkin`, { date, ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.habit as HabitDTO;
  };
  const notices = async (client: ApiClient, type: string) =>
    ((await client.get('/notifications')).body.items as NotificationDTO[]).filter(
      (n) => n.type === type,
    );

  it('counts a measured habit as done only once it reaches the day’s target', async () => {
    const read = await habit({ name: 'Read', unit: 'pages', dailyTarget: '20' });
    expect(read).toMatchObject({ unit: 'pages', dailyTarget: '20', todayAmount: null });

    let hb = await log(read.id, today, { amount: '12' });
    expect(hb).toMatchObject({ today: 'OPEN', todayAmount: '12', streak: { current: 0 } });
    hb = await log(read.id, today, { amount: '25' });
    expect(hb).toMatchObject({ today: 'DONE', todayAmount: '25', streak: { current: 1 } });
    await log(read.id, addDays(today, -1), { amount: '30' });
    hb = await log(read.id, addDays(today, -2), { amount: '5' });
    expect(hb.streak.current).toBe(2);
    expect(Number(hb.weekAmount)).toBeGreaterThanOrEqual(25);
    // 2 of the 11 days it was due (with today done): about 27%.
    expect(hb.percent30).toBe(Math.round((2 * 100) / 11));

    // A target needs a unit.
    const bad = await owner.post('/habits', {
      name: 'Bad',
      area: 'study',
      target: 'DAILY',
      startDate: today,
      dailyTarget: '30',
    });
    expect(bad.status).toBe(400);

    // Trackers add up the amounts by area and unit.
    await habit({ name: 'Study', area: 'study', unit: 'minutes', dailyTarget: '45' });
    const trackers = (await owner.get('/habits/trackers')).body.items as HabitTrackerDTO[];
    const reading = trackers.find((t) => t.area === 'reading')!;
    expect(reading).toMatchObject({ areaName: 'Reading', unit: 'pages', habits: 1 });
    expect(Number(reading.month)).toBeGreaterThanOrEqual(Number(reading.week));
    expect(trackers.find((t) => t.area === 'study')).toMatchObject({ week: '0', month: '0' });

    // A goal in the habit's unit adds up pages, not days.
    const goal = await owner.post('/goals', {
      title: 'Read 1,000 pages',
      unit: 'pages',
      target: '1000',
      period: 'TOTAL',
      startDate: addDays(today, -10),
      habitId: read.id,
    });
    expect(goal.status, JSON.stringify(goal.body)).toBe(201);
    expect(goal.body.goal.progress).toBe('60');
  });

  it('reminds at a habit’s own time while it isn’t done', async () => {
    const walk = await habit({ name: 'Walk', area: 'exercise', reminderTime: '18:00' });
    await habit({ name: 'Stretch', area: 'exercise', reminderTime: '18:00' });
    // 18:00 Manila = 10:00 UTC
    const window = { from: new Date(`${today}T09:00:00Z`), to: new Date(`${today}T11:00:00Z`) };
    await log(walk.id, today, { status: 'DONE' });
    await h.services.reminders.dispatch(window);
    expect((await notices(owner, 'HABIT_REMINDER')).map((n) => n.title)).toEqual([
      'Time for “Stretch”',
    ]);
  });

  it('reminds half an hour before a planned meal that isn’t eaten yet', async () => {
    await owner.post('/meal-plans', {
      date: today,
      meal: 'LUNCH',
      title: 'Sinigang',
      servings: '2',
    });
    await owner.post('/meal-plans', { date: today, meal: 'DINNER', title: 'Adobo', servings: '1' });
    // Lunch at 12:00 Manila: the reminder is at 11:30 (03:30 UTC).
    const window = { from: new Date(`${today}T03:00:00Z`), to: new Date(`${today}T04:00:00Z`) };
    await h.services.reminders.dispatch(window);
    const meals = await notices(owner, 'MEAL_REMINDER');
    expect(meals.map((n) => `${n.title} (${n.body})`)).toEqual([
      'Lunch in 30 minutes: Sinigang (2 servings planned)',
    ]);
  });

  it('awards achievements once, with a notification', async () => {
    const walk = await habit({ name: 'Walk', area: 'exercise', startDate: addDays(today, -8) });
    for (let d = 7; d >= 1; d--) await log(walk.id, addDays(today, -d), { status: 'DONE' });
    const items = (await owner.get('/achievements')).body.items as AchievementDTO[];
    const earned = items.filter((a) => a.earnedAt).map((a) => a.code);
    expect(earned).toEqual(['first-checkin', 'streak-7']);
    const next = items.find((a) => a.code === 'streak-30')!;
    expect(next).toMatchObject({ current: 7, target: 30, earnedAt: null });
    // Checking again doesn't award twice.
    await log(walk.id, today, { status: 'DONE' });
    const titles = (await notices(owner, 'ACHIEVEMENT')).map((n) => n.title).sort();
    expect(titles).toEqual(['Achievement: First step', 'Achievement: One week strong']);
  });
});

describe('V2 core life: shared challenges and invitations in the app', () => {
  let h: TestHarness;
  let owner: ApiClient;
  let partner: ApiClient;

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
    partner = new ApiClient(h.app, 'workspace');
    await partner.post('/auth/accept-invitation', { token: tokenOf(inv.body.link), ...PARTNER });
  };

  it('needs a partner; then both do it, each checking in for themselves', async () => {
    const solo = await owner.post('/challenges', {
      title: 'Read for 30 minutes daily',
      area: 'reading',
      days: 3,
      startDate: today,
    });
    expect(solo.status).toBe(409);
    await connect();

    const res = await partner.post('/challenges', {
      title: 'Read for 30 minutes daily',
      area: 'reading',
      days: 3,
      startDate: today,
      unit: 'minutes',
      dailyTarget: '30',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const c = res.body.challenge as ChallengeDTO;
    expect(c).toMatchObject({ status: 'ACTIVE', dayNumber: 1, endDate: addDays(today, 2) });
    expect(c.participants.map((p) => p.person.displayName)).toHaveLength(2);
    // He hears about it.
    const his = ((await owner.get('/notifications')).body.items as NotificationDTO[]).filter(
      (n) => n.type === 'CHALLENGE_UPDATE',
    );
    expect(his.map((n) => n.title)).toEqual([
      'Bea started a challenge with you: “Read for 30 minutes daily”',
    ]);

    // Not enough minutes doesn't count; enough does; only for the person checking in.
    let after = (
      await owner.put(`/challenges/${c.id}/checkin`, { date: today, done: true, amount: '10' })
    ).body.challenge as ChallengeDTO;
    const mine = () => after.participants.find((p) => p.person.displayName !== 'Bea')!;
    const hers = () => after.participants.find((p) => p.person.displayName === 'Bea')!;
    expect(mine()).toMatchObject({ todayDone: false, todayAmount: '10', daysDone: 0 });
    after = (await owner.put(`/challenges/${c.id}/checkin`, { date: today, done: true })).body
      .challenge;
    expect(mine()).toMatchObject({ todayDone: true, daysDone: 1, streak: 1, percent: 33 });
    expect(hers()).toMatchObject({ todayDone: false, daysDone: 0 });

    // Not in the future, not outside the challenge.
    const future = await owner.put(`/challenges/${c.id}/checkin`, {
      date: addDays(today, 1),
      done: true,
    });
    expect(future.status).toBe(400);

    // Both see the same list, from either space.
    const fromHome = await partner.inSpace('personal').get('/challenges');
    expect(fromHome.body.items.map((x: ChallengeDTO) => x.id)).toEqual([c.id]);
    // The activity feed says so.
    const feed = (await owner.get('/together/feed')).body.items as FeedItem[];
    expect(feed.map((f) => `${f.actorName} ${f.text}`).slice(0, 2)).toEqual([
      `${feed[0]!.actorName} did day 1 of “Read for 30 minutes daily”`,
      'Bea started the challenge “Read for 30 minutes daily”',
    ]);

    // Without the permission a partner can't take part.
    await owner.patch('/workspace/permissions', { permissions: { 'challenges.join': false } });
    expect((await partner.get('/challenges')).status).toBe(403);
    await owner.patch('/workspace/permissions', { permissions: { 'challenges.join': true } });
    // Only who started it, or the owner, deletes it.
    expect((await owner.delete(`/challenges/${c.id}`)).status).toBe(204);
    expect((await partner.get('/challenges')).body.items).toEqual([]);
  });

  it('finishing every day earns “Challenge complete” and tells the other person', async () => {
    await connect();
    const start = today;
    const c = (
      await owner.post('/challenges', {
        title: 'Sleep before 11 PM',
        area: 'sleep',
        days: 3,
        startDate: start,
      })
    ).body.challenge as ChallengeDTO;
    // Back-date the challenge so all three days are in the past or today.
    await h.prisma.challenge.update({
      where: { id: c.id },
      data: { startDate: new Date(`${addDays(start, -2)}T00:00:00Z`) },
    });
    for (const d of [-2, -1, 0]) {
      const r = await partner.put(`/challenges/${c.id}/checkin`, {
        date: addDays(start, d),
        done: true,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    const achievements = (await partner.get('/achievements')).body.items as AchievementDTO[];
    expect(achievements.find((a) => a.code === 'challenge-done')?.earnedAt).toBeTruthy();
    const his = ((await owner.get('/notifications')).body.items as NotificationDTO[]).map(
      (n) => n.title,
    );
    expect(his).toContain('Bea finished “Sleep before 11 PM”');
  });

  it('shows an invitation to someone with an account, who can accept or decline it', async () => {
    // Bea already has an account with a confirmed email.
    const bea = new ApiClient(h.app);
    const reg = await bea.post('/auth/register', {
      displayName: 'Bea Santos',
      username: 'bea',
      email: 'bea@example.com',
      password: PARTNER.password,
      confirmPassword: PARTNER.password,
    });
    expect(reg.status).toBe(201);
    await h.prisma.user.update({
      where: { email: 'bea@example.com' },
      data: { emailVerifiedAt: new Date() },
    });

    const inv = await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    expect(inv.status).toBe(201);
    const notes = ((await bea.get('/notifications')).body.items as NotificationDTO[]).filter(
      (n) => n.type === 'INVITATION',
    );
    expect(notes.map((n) => n.link)).toEqual(['/settings#partner']);
    const mine = (await bea.get('/invitations/mine')).body;
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0].ownerName).toBeTruthy();

    // Somebody else can't answer it.
    const eve = new ApiClient(h.app);
    await eve.post('/auth/register', {
      displayName: 'Eve',
      username: 'eve',
      email: 'eve@example.com',
      password: PARTNER.password,
      confirmPassword: PARTNER.password,
    });
    expect((await eve.post(`/invitations/${mine.items[0].id}/accept`, {})).status).toBe(404);

    // Decline, then a new invitation, accepted.
    expect((await bea.post(`/invitations/${mine.items[0].id}/decline`, {})).status).toBe(204);
    expect((await bea.get('/invitations/mine')).body.items).toEqual([]);
    await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    const again = (await bea.get('/invitations/mine')).body.items[0];
    const accepted = await bea.post(`/invitations/${again.id}/accept`, {});
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
    expect((await owner.get('/workspace')).body.partner.status).toBe('ACTIVE');
  });
});
