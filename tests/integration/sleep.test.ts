import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayLocal, type SleepAnalyticsResponse, type SleepLogDTO } from '@sls/shared';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

describe('sleep', () => {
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

  const night = (date: string, body: Record<string, unknown> = {}) =>
    client.post('/sleep/logs', { date, bedtime: '23:30', wakeTime: '07:00', ...body });

  it('records a night across midnight, separating time in bed from estimated sleep', async () => {
    const res = await night(today, {
      asleepTime: '23:50',
      awakeMinutes: 20,
      awakenings: 2,
      quality: 4,
      energy: 3,
      napMinutes: 30,
      notes: 'Woke at 3am, neighbours',
      factors: { caffeineCups: 1, stress: 2, room: ['NOISY'] },
    });
    expect(res.status).toBe(201);
    const log = res.body.log as SleepLogDTO;
    expect(log).toMatchObject({
      inBedMinutes: 450,
      sleepMinutes: 410,
      source: 'USER',
      stages: null,
      notes: 'Woke at 3am, neighbours',
    });
    expect(log.factors).toMatchObject({
      caffeineCups: 1,
      stress: 2,
      room: ['NOISY'],
      lateMeal: null,
    });

    // Notes are encrypted in the database.
    const stored = await h.prisma.sleepLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(stored.notesSealed).toMatch(/^v1\./);
    expect(stored.notesSealed).not.toContain('neighbours');

    // One night per date.
    expect((await night(today)).status).toBe(409);
    // Not in the future; falling asleep not before bed.
    expect((await night(addDays(today, 1))).status).toBe(400);
    const bad = await night(addDays(today, -1), { asleepTime: '22:00' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('asleepTime');
  });

  it('recomputes durations when times are corrected, and deletes', async () => {
    const { log } = (await night(addDays(today, -1))).body;
    const patched = await client.patch(`/sleep/logs/${log.id}`, {
      wakeTime: '06:30',
      factors: { lateMeal: true },
    });
    expect(patched.body.log).toMatchObject({ inBedMinutes: 420, sleepMinutes: 420 });
    expect(patched.body.log.factors.lateMeal).toBe(true);
    expect((await client.delete(`/sleep/logs/${log.id}`)).status).toBe(204);
    expect((await client.get('/sleep/logs')).body.items).toHaveLength(0);
  });

  it('analyses only recorded nights, against the goal', async () => {
    await night(today, { bedtime: '23:00', wakeTime: '07:00', quality: 4 });
    await night(addDays(today, -1), { bedtime: '23:30', wakeTime: '07:00', quality: 3 });
    await night(addDays(today, -2), { bedtime: '00:30', wakeTime: '07:30', quality: 2 });
    await client.patch('/sleep/goals', {
      bedtime: '23:00',
      wakeTime: '07:00',
      durationMinutes: 450,
    });
    const a = (await client.get('/sleep/analytics')).body as SleepAnalyticsResponse;
    expect(a.lastNight).toMatchObject({ sleepMinutes: 480 });
    expect(a.week).toMatchObject({ nights: 3, avgSleepMinutes: 450 });
    expect(a.goal).toMatchObject({
      durationMinutes: 450,
      nightsMet: 2,
      nightsLogged: 3,
      onScheduleNights: 2,
    });
    expect(a.goalSettings).toMatchObject({ bedtime: '23:00', durationMinutes: 450 });
    expect(a.consistency.bedtimeSpreadMinutes).toBeGreaterThan(0);
  });

  it('imports a CSV, skipping what it cannot read or already has, and deletes the import', async () => {
    await night(addDays(today, -2));
    const csv = [
      'date,bedtime,asleep,wake,awakenings,quality,rem_minutes,deep_minutes,light_minutes,notes',
      `${addDays(today, -1)},22:45,23:05,06:15,1,4,95,70,210,"From the watch, ok"`,
      `${addDays(today, -2)},23:00,,07:00,,,,,,`,
      `${addDays(today, -3)},25:00,,07:00,,,,,,`,
      `${addDays(today, 5)},23:00,,07:00,,,,,,`,
    ].join('\n');
    const res = await client.post('/sleep/imports', {
      sourceName: 'My watch',
      fileName: 'sleep.csv',
      content: csv,
    });
    expect(res.status).toBe(201);
    expect(res.body.created).toBe(1);
    expect(res.body.skipped.map((s: { reason: string }) => s.reason)).toEqual([
      'Bedtime and wake must be 24-hour times like 23:30',
      'A night is already recorded for this date',
      'The date is in the future',
    ]);
    const logs = (await client.get('/sleep/logs')).body.items as SleepLogDTO[];
    const imported = logs.find((l) => l.source === 'IMPORT')!;
    expect(imported).toMatchObject({
      sleepMinutes: 430,
      stages: { remMinutes: 95, deepMinutes: 70, lightMinutes: 210 },
      notes: 'From the watch, ok',
    });
    const imports = (await client.get('/sleep/imports')).body.items;
    expect(imports[0]).toMatchObject({ sourceName: 'My watch', records: 1, skipped: 3 });
    expect((await client.delete(`/sleep/imports/${imports[0].id}`)).status).toBe(204);
    expect(
      ((await client.get('/sleep/logs')).body.items as SleepLogDTO[]).map((l) => l.source),
    ).toEqual(['USER']);
  });

  it('reminds at the set time on chosen days, and stays owner-scoped', async () => {
    const r = await client.post('/sleep/reminders', {
      kind: 'BEDTIME',
      time: '22:30',
      weekdays: [],
    });
    expect(r.status).toBe(201);
    const userId = (await h.prisma.sleepReminder.findFirstOrThrow()).userId;
    // 22:30 Manila = 14:30 UTC
    const notices = await h.services.sleep.notices(
      userId,
      new Date(`${today}T14:00:00Z`),
      new Date(`${today}T15:00:00Z`),
    );
    expect(notices.map((n) => [n.title, n.dedupeKey])).toEqual([
      ['Bedtime', `sleep:${r.body.reminder.id}:${today}`],
    ]);
    await client.patch(`/sleep/reminders/${r.body.reminder.id}`, { enabled: false });
    expect(
      await h.services.sleep.notices(
        userId,
        new Date(`${today}T14:00:00Z`),
        new Date(`${today}T15:00:00Z`),
      ),
    ).toEqual([]);

    const other = await createOtherUser(h.prisma);
    const theirs = await h.prisma.sleepLog.create({
      data: {
        userId: other.id,
        date: new Date(`${today}T00:00:00Z`),
        bedtime: '23:00',
        wakeTime: '07:00',
        bedAt: new Date(),
        wakeAt: new Date(),
        inBedMinutes: 480,
        sleepMinutes: 480,
      },
    });
    expect((await client.patch(`/sleep/logs/${theirs.id}`, { quality: 1 })).status).toBe(404);
    expect((await client.get('/sleep/logs')).body.items).toHaveLength(0);
  });
});
