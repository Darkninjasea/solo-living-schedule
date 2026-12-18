import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  todayLocal,
  zonedTimeToUtc,
  type OccurrenceDTO,
  type OccurrencesResponse,
} from '@sls/shared';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const today = todayLocal(new Date());
const tomorrow = addDays(today, 1);
const ms = (date: string, time: string) => zonedTimeToUtc(date, time, 'Asia/Manila').getTime();

function event(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Dentist',
    startDate: tomorrow,
    startTime: '10:00',
    endDate: tomorrow,
    endTime: '11:00',
    ...overrides,
  };
}

describe('schedules: events, recurrence, conflicts and duplicates', () => {
  let h: TestHarness;
  let client: ApiClient;

  const range = async (start = today, end = addDays(today, 14)) => {
    const res = await client.get(`/schedules?start=${start}&end=${end}`);
    expect(res.status).toBe(200);
    return res.body as OccurrencesResponse;
  };

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    client = new ApiClient(h.app);
    await setupOwner(client);
  });
  afterAll(() => h.close());

  it('creates the nine built-in categories on first use, in order', async () => {
    const res = await client.get('/task-categories');
    expect(res.status).toBe(200);
    expect(res.body.items.map((c: { name: string }) => c.name)).toEqual([
      'Personal',
      'Work',
      'Study',
      'Exercise',
      'Household',
      'Shopping',
      'Rest',
      'Appointments',
      'Other',
    ]);
    // Idempotent
    await client.get('/task-categories');
    expect(await h.prisma.taskCategory.count()).toBe(9);
  });

  it('creates a one-off event and returns it in Manila wall-clock time', async () => {
    const categories = (await client.get('/task-categories')).body.items;
    const appointments = categories.find((c: { slug: string }) => c.slug === 'appointments');
    const res = await client.post(
      '/schedules',
      event({ categoryId: appointments.id, location: 'BGC', reminderMinutes: 30 }),
    );
    expect(res.status).toBe(201);
    expect(res.body.schedule).toMatchObject({
      title: 'Dentist',
      startDate: tomorrow,
      startTime: '10:00',
      endTime: '11:00',
      recurrence: null,
      recurrenceText: 'Does not repeat',
      reminderMinutes: 30,
      category: { slug: 'appointments' },
    });
    expect(res.body.schedule.startAt).toBe(new Date(ms(tomorrow, '10:00')).toISOString());

    const { occurrences } = await range();
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({ title: 'Dentist', recurring: false, location: 'BGC' });
  });

  it('validates input and the range query', async () => {
    expect((await client.post('/schedules', event({ endTime: '09:00' }))).status).toBe(400);
    expect((await client.post('/schedules', event({ title: '' }))).status).toBe(400);
    expect((await client.get(`/schedules?start=${today}&end=${addDays(today, 90)}`)).status).toBe(
      400,
    );
    expect((await client.get('/schedules?start=nope&end=nope')).status).toBe(400);
  });

  it('expands weekly recurrence in the requested range', async () => {
    const res = await client.post(
      '/schedules',
      event({ title: 'Gym', recurrence: { frequency: 'DAILY', interval: 2, count: 4 } }),
    );
    expect(res.status).toBe(201);
    const { occurrences } = await range();
    expect(occurrences.map((o) => o.startAt)).toEqual(
      [0, 2, 4, 6].map((d) => new Date(ms(addDays(tomorrow, d), '10:00')).toISOString()),
    );
    expect(occurrences.every((o) => o.recurring)).toBe(true);
  });

  it('warns about conflicts instead of saving, and saves only when confirmed', async () => {
    await client.post('/schedules', event());
    const clash = await client.post(
      '/schedules',
      event({ title: 'Team call', startTime: '10:30', endTime: '11:30' }),
    );
    expect(clash.status).toBe(409);
    expect(clash.body.error).toMatchObject({ code: 'SCHEDULE_CONFLICT', conflictCount: 1 });
    expect(clash.body.error.conflicts[0]).toMatchObject({ title: 'Dentist' });
    expect(await h.prisma.schedule.count()).toBe(1);

    const confirmed = await client.post(
      '/schedules',
      event({ title: 'Team call', startTime: '10:30', endTime: '11:30', confirmConflicts: true }),
    );
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.conflicts).toHaveLength(1);

    const { occurrences } = await range();
    expect(occurrences.every((o) => o.conflictsWith.length === 1)).toBe(true);
  });

  it('does not treat touching events or all-day events as conflicts', async () => {
    await client.post('/schedules', event());
    expect(
      (
        await client.post(
          '/schedules',
          event({ title: 'Lunch', startTime: '11:00', endTime: '12:00' }),
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await client.post('/schedules', {
          title: 'Holiday',
          allDay: true,
          startDate: tomorrow,
          endDate: tomorrow,
        })
      ).status,
    ).toBe(201);
  });

  it('checks a new recurring series against future occurrences', async () => {
    await client.post(
      '/schedules',
      event({ startDate: addDays(today, 5), endDate: addDays(today, 5) }),
    );
    const res = await client.post(
      '/schedules',
      event({
        title: 'Standup',
        startTime: '10:15',
        endTime: '10:30',
        recurrence: { frequency: 'DAILY', interval: 1 },
      }),
    );
    expect(res.status).toBe(409);
    expect(res.body.error.conflicts[0].overlapsStartAt).toBe(
      new Date(ms(addDays(today, 5), '10:15')).toISOString(),
    );
  });

  it('prevents duplicate recurring series', async () => {
    const routine = event({
      title: 'Evening walk',
      startTime: '18:00',
      endTime: '18:30',
      recurrence: { frequency: 'DAILY', interval: 1 },
    });
    const first = await client.post('/schedules', routine);
    expect(first.status).toBe(201);

    const same = await client.post('/schedules', {
      ...routine,
      title: '  evening WALK ',
      confirmConflicts: true,
    });
    expect(same.status).toBe(409);
    expect(same.body.error).toMatchObject({
      code: 'DUPLICATE_SCHEDULE',
      duplicateOf: first.body.schedule.id,
    });

    // Starting later still overlaps an open-ended series.
    const later = await client.post('/schedules', {
      ...routine,
      startDate: addDays(tomorrow, 7),
      endDate: addDays(tomorrow, 7),
      confirmConflicts: true,
    });
    expect(later.status).toBe(409);

    // A different time is a different series (it conflicts, so confirm it).
    const other = await client.post('/schedules', {
      ...routine,
      startTime: '19:00',
      endTime: '19:30',
    });
    expect(other.status).toBe(201);
    expect(await h.prisma.schedule.count()).toBe(2);
  });

  it('allows the same series again once the earlier one has ended', async () => {
    const base = event({ title: 'Course', startTime: '08:00', endTime: '09:00' });
    expect(
      (
        await client.post('/schedules', {
          ...base,
          recurrence: { frequency: 'DAILY', interval: 1, until: addDays(tomorrow, 2) },
        })
      ).status,
    ).toBe(201);
    const next = await client.post('/schedules', {
      ...base,
      startDate: addDays(tomorrow, 3),
      endDate: addDays(tomorrow, 3),
      recurrence: { frequency: 'DAILY', interval: 1 },
    });
    expect(next.status).toBe(201);
  });

  it('moves and restores a single occurrence of a series', async () => {
    const created = await client.post(
      '/schedules',
      event({
        title: 'Run',
        startTime: '06:00',
        endTime: '06:30',
        recurrence: { frequency: 'DAILY', interval: 1 },
      }),
    );
    const id = created.body.schedule.id as string;
    const original = ms(addDays(tomorrow, 1), '06:00');

    const moved = await client.put(`/schedules/${id}/occurrences/${original}`, {
      startDate: addDays(tomorrow, 1),
      startTime: '07:00',
      endDate: addDays(tomorrow, 1),
      endTime: '07:30',
    });
    expect(moved.status).toBe(200);

    let { occurrences } = await range(addDays(tomorrow, 1), addDays(tomorrow, 2));
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({ moved: true, originalStart: original });
    expect(occurrences[0]!.startAt).toBe(new Date(ms(addDays(tomorrow, 1), '07:00')).toISOString());

    // Moving it back to its original time removes the exception.
    await client.put(`/schedules/${id}/occurrences/${original}`, {
      startDate: addDays(tomorrow, 1),
      startTime: '06:00',
      endDate: addDays(tomorrow, 1),
      endTime: '06:30',
    });
    expect(await h.prisma.scheduleException.count()).toBe(0);
    ({ occurrences } = await range(addDays(tomorrow, 1), addDays(tomorrow, 2)));
    expect(occurrences[0]).toMatchObject({ moved: false });
  });

  it('rejects moves of unknown occurrences, far moves, and keeps one-off moves simple', async () => {
    const series = await client.post(
      '/schedules',
      event({
        title: 'Run',
        startTime: '06:00',
        endTime: '06:30',
        recurrence: { frequency: 'DAILY', interval: 1 },
      }),
    );
    const id = series.body.schedule.id as string;
    const bogus = await client.put(`/schedules/${id}/occurrences/${ms(tomorrow, '06:01')}`, {
      startDate: tomorrow,
      startTime: '07:00',
      endDate: tomorrow,
      endTime: '07:30',
    });
    expect(bogus.status).toBe(404);

    const far = await client.put(`/schedules/${id}/occurrences/${ms(tomorrow, '06:00')}`, {
      startDate: addDays(tomorrow, 45),
      startTime: '07:00',
      endDate: addDays(tomorrow, 45),
      endTime: '07:30',
    });
    expect(far.status).toBe(400);

    const single = await client.post(
      '/schedules',
      event({ title: 'Haircut', startTime: '15:00', endTime: '16:00' }),
    );
    const moved = await client.put(
      `/schedules/${single.body.schedule.id}/occurrences/${ms(tomorrow, '15:00')}`,
      {
        startDate: addDays(tomorrow, 2),
        startTime: '16:00',
        endDate: addDays(tomorrow, 2),
        endTime: '17:00',
      },
    );
    expect(moved.status).toBe(200);
    expect(moved.body.schedule).toMatchObject({
      startDate: addDays(tomorrow, 2),
      startTime: '16:00',
    });
  });

  it('warns when a moved occurrence would overlap something', async () => {
    await client.post(
      '/schedules',
      event({ title: 'Meeting', startTime: '09:00', endTime: '10:00' }),
    );
    const series = await client.post(
      '/schedules',
      event({
        title: 'Run',
        startTime: '06:00',
        endTime: '06:30',
        recurrence: { frequency: 'DAILY', interval: 1 },
      }),
    );
    const path = `/schedules/${series.body.schedule.id}/occurrences/${ms(tomorrow, '06:00')}`;
    const body = { startDate: tomorrow, startTime: '09:15', endDate: tomorrow, endTime: '09:45' };
    expect((await client.put(path, body)).status).toBe(409);
    expect((await client.put(path, { ...body, confirmConflicts: true })).status).toBe(200);
  });

  it('deletes a single occurrence, then the whole series', async () => {
    const series = await client.post(
      '/schedules',
      event({
        title: 'Run',
        startTime: '06:00',
        endTime: '06:30',
        recurrence: { frequency: 'DAILY', interval: 1, count: 3 },
      }),
    );
    const id = series.body.schedule.id as string;
    expect(
      (await client.delete(`/schedules/${id}/occurrences/${ms(tomorrow, '06:00')}`)).status,
    ).toBe(204);
    let { occurrences } = await range();
    expect(occurrences).toHaveLength(2);

    expect((await client.delete(`/schedules/${id}`)).status).toBe(204);
    ({ occurrences } = await range());
    expect(occurrences).toHaveLength(0);
    expect((await client.delete(`/schedules/${id}`)).status).toBe(404);
  });

  it('keeps single-occurrence changes when only the title changes, and resets them when the time changes', async () => {
    const series = await client.post(
      '/schedules',
      event({
        title: 'Run',
        startTime: '06:00',
        endTime: '06:30',
        recurrence: { frequency: 'DAILY', interval: 1 },
      }),
    );
    const id = series.body.schedule.id as string;
    await client.delete(`/schedules/${id}/occurrences/${ms(tomorrow, '06:00')}`);

    const renamed = await client.patch(`/schedules/${id}`, { title: 'Morning run' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.schedule.title).toBe('Morning run');
    expect(await h.prisma.scheduleException.count()).toBe(1);

    const retimed = await client.patch(`/schedules/${id}`, {
      startTime: '05:30',
      endTime: '06:00',
    });
    expect(retimed.status).toBe(200);
    expect(await h.prisma.scheduleException.count()).toBe(0);

    const invalid = await client.patch(`/schedules/${id}`, { endTime: '05:00' });
    expect(invalid.status).toBe(400);
    const unknownField = await client.patch(`/schedules/${id}`, { userId: 'x' });
    expect(unknownField.status).toBe(400);
  });

  it('keeps unspecified fields on partial updates (no defaults applied)', async () => {
    const allDay = await client.post('/schedules', {
      title: 'Trip',
      allDay: true,
      startDate: tomorrow,
      endDate: addDays(tomorrow, 2),
    });
    const res = await client.patch(`/schedules/${allDay.body.schedule.id}`, {
      title: 'Baguio trip',
    });
    expect(res.status).toBe(200);
    expect(res.body.schedule).toMatchObject({
      title: 'Baguio trip',
      allDay: true,
      endDate: addDays(tomorrow, 2),
    });
  });

  it('never exposes or changes another user’s schedules or categories', async () => {
    const other = await createOtherUser(h.prisma);
    const foreignCategory = await h.prisma.taskCategory.create({
      data: { userId: other.id, slug: 'work', name: 'Work', color: '#000000' },
    });
    const foreign = await h.prisma.schedule.create({
      data: {
        userId: other.id,
        title: 'Secret',
        startAt: new Date(ms(tomorrow, '10:00')),
        endAt: new Date(ms(tomorrow, '11:00')),
      },
    });

    expect((await client.get(`/schedules/${foreign.id}`)).status).toBe(404);
    expect((await client.patch(`/schedules/${foreign.id}`, { title: 'Mine' })).status).toBe(404);
    expect((await client.delete(`/schedules/${foreign.id}`)).status).toBe(404);
    const { occurrences } = await range();
    expect(occurrences.map((o) => o.title)).not.toContain('Secret');
    // Overlapping with someone else's event is not a conflict for the owner.
    expect((await client.post('/schedules', event())).status).toBe(201);

    const wrongCategory = await client.post(
      '/schedules',
      event({
        title: 'Other',
        startTime: '13:00',
        endTime: '14:00',
        categoryId: foreignCategory.id,
      }),
    );
    expect(wrongCategory.status).toBe(400);
    expect(wrongCategory.body.error.details[0].path).toBe('categoryId');
  });
});

describe('routines', () => {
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

  const routine = {
    kind: 'ROUTINE',
    routinePeriod: 'MORNING',
    title: 'Morning routine',
    startDate: addDays(today, -2),
    startTime: '06:00',
    endDate: addDays(today, -2),
    endTime: '06:45',
    recurrence: { frequency: 'DAILY', interval: 1 },
    steps: [
      { title: 'Drink water' },
      { title: 'Stretch', durationMinutes: 10 },
      { title: 'Shower' },
    ],
  };

  it('creates a routine with steps and tracks check-offs per day', async () => {
    const res = await client.post('/schedules', routine);
    expect(res.status).toBe(201);
    const { id, steps } = res.body.schedule as {
      id: string;
      steps: Array<{ id: string; title: string }>;
    };
    expect(steps.map((s) => s.title)).toEqual(['Drink water', 'Stretch', 'Shower']);

    const check = await client.put(`/schedules/${id}/steps/${steps[0]!.id}/completions/${today}`);
    expect(check.status).toBe(200);
    expect(check.body).toMatchObject({ date: today, completedCount: 1, totalCount: 3 });

    // Idempotent
    await client.put(`/schedules/${id}/steps/${steps[0]!.id}/completions/${today}`);
    expect(await h.prisma.routineStepLog.count()).toBe(1);

    const list = (await client.get(`/schedules?start=${today}&end=${addDays(today, 1)}`))
      .body as OccurrencesResponse;
    const todays = list.occurrences.find((o) => o.kind === 'ROUTINE') as OccurrenceDTO;
    expect(todays.routine).toMatchObject({ completedCount: 1, totalCount: 3 });

    const uncheck = await client.delete(
      `/schedules/${id}/steps/${steps[0]!.id}/completions/${today}`,
    );
    expect(uncheck.body.completedCount).toBe(0);
  });

  it('rejects check-offs for future days and days the routine does not run', async () => {
    const res = await client.post('/schedules', {
      ...routine,
      recurrence: { frequency: 'WEEKLY', interval: 1, weekdays: [0] },
      startDate: addDays(today, -14),
      endDate: addDays(today, -14),
    });
    const { id, steps } = res.body.schedule;
    const future = await client.put(
      `/schedules/${id}/steps/${steps[0].id}/completions/${addDays(today, 1)}`,
    );
    expect(future.status).toBe(400);

    // Find a recent day that is not a Sunday.
    let notSunday = today;
    while (new Date(`${notSunday}T00:00:00Z`).getUTCDay() === 0) notSunday = addDays(notSunday, -1);
    const offDay = await client.put(
      `/schedules/${id}/steps/${steps[0].id}/completions/${notSunday}`,
    );
    expect(offDay.status).toBe(400);
  });

  it('requires routines to repeat and to have a period', async () => {
    expect((await client.post('/schedules', { ...routine, recurrence: null })).status).toBe(400);
    expect((await client.post('/schedules', { ...routine, routinePeriod: null })).status).toBe(400);
  });

  it('edits steps: keeps, renames, adds and removes, preserving history for kept steps', async () => {
    const res = await client.post('/schedules', routine);
    const { id, steps } = res.body.schedule;
    await client.put(`/schedules/${id}/steps/${steps[1].id}/completions/${today}`);

    const updated = await client.patch(`/schedules/${id}`, {
      steps: [{ id: steps[1].id, title: 'Stretch (long)' }, { title: 'Make bed' }],
    });
    expect(updated.status).toBe(200);
    expect(updated.body.schedule.steps.map((s: { title: string }) => s.title)).toEqual([
      'Stretch (long)',
      'Make bed',
    ]);
    expect(await h.prisma.routineStep.count()).toBe(2);
    expect(await h.prisma.routineStepLog.count()).toBe(1);
  });
});
