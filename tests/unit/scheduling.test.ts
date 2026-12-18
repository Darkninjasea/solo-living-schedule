import { describe, expect, it } from 'vitest';
import {
  findConflictsBetween,
  findOverlaps,
  isTaskOverdue,
  layoutLanes,
  recurrenceSignature,
  taskOverdueAt,
  zonedTimeToUtc,
} from '@sls/shared';
import {
  moveOccurrenceSchema,
  occurrenceRangeSchema,
  recurrenceSchema,
  scheduleInputSchema,
  taskInputSchema,
} from '@sls/validation';

const M = (date: string, time = '00:00') => zonedTimeToUtc(date, time, 'Asia/Manila');
const item = (id: string, date: string, from: string, to: string, allDay = false) => ({
  id,
  startAt: M(date, from),
  endAt: M(date, to),
  allDay,
});

describe('overlap detection', () => {
  it('finds overlapping pairs and ignores touching ends and all-day items', () => {
    const overlaps = findOverlaps([
      item('a', '2026-12-15', '09:00', '10:00'),
      item('b', '2026-12-15', '09:30', '11:00'),
      item('c', '2026-12-15', '11:00', '12:00'), // touches b, no overlap
      item('d', '2026-12-15', '00:00', '23:59', true),
    ]);
    expect(overlaps.get('a')).toEqual(['b']);
    expect(overlaps.get('b')).toEqual(['a']);
    expect(overlaps.has('c')).toBe(false);
    expect(overlaps.has('d')).toBe(false);
  });

  it('reports every overlap in a cluster', () => {
    const overlaps = findOverlaps([
      item('a', '2026-12-15', '09:00', '12:00'),
      item('b', '2026-12-15', '09:30', '10:00'),
      item('c', '2026-12-15', '11:00', '11:30'),
    ]);
    expect(overlaps.get('a')?.sort()).toEqual(['b', 'c']);
    expect(overlaps.get('b')).toEqual(['a']);
  });

  it('compares candidates against existing items only', () => {
    const pairs = findConflictsBetween(
      [item('new', '2026-12-15', '10:30', '11:30')],
      [item('x', '2026-12-15', '10:00', '11:00'), item('y', '2026-12-15', '11:30', '12:00')],
    );
    expect(pairs.map((p) => p.existing.id)).toEqual(['x']);
  });
});

describe('calendar lanes', () => {
  it('puts overlapping blocks side by side and reuses free lanes', () => {
    const lanes = layoutLanes([
      { id: 'a', start: 540, end: 600 },
      { id: 'b', start: 570, end: 630 },
      { id: 'c', start: 600, end: 660 }, // can reuse a's lane
      { id: 'd', start: 700, end: 720 }, // separate cluster
    ]);
    expect(lanes.get('a')).toMatchObject({ lane: 0, lanes: 2 });
    expect(lanes.get('b')).toMatchObject({ lane: 1, lanes: 2 });
    expect(lanes.get('c')).toMatchObject({ lane: 0, lanes: 2 });
    expect(lanes.get('d')).toMatchObject({ lane: 0, lanes: 1 });
  });
});

describe('task overdue rules (Asia/Manila)', () => {
  const dateOnly = M('2026-12-15'); // stored as the start of the local day

  it('treats date-only tasks as overdue after the local day ends', () => {
    expect(taskOverdueAt(dateOnly, false).toISOString()).toBe(M('2026-12-16').toISOString());
    expect(
      isTaskOverdue(
        { dueAt: dateOnly, dueHasTime: false, completedAt: null },
        M('2026-12-15', '23:59'),
      ),
    ).toBe(false);
    expect(
      isTaskOverdue(
        { dueAt: dateOnly, dueHasTime: false, completedAt: null },
        M('2026-12-16', '00:00'),
      ),
    ).toBe(true);
  });

  it('treats timed tasks as overdue at the due time', () => {
    const due = M('2026-12-15', '14:00');
    expect(
      isTaskOverdue({ dueAt: due, dueHasTime: true, completedAt: null }, M('2026-12-15', '13:59')),
    ).toBe(false);
    expect(
      isTaskOverdue({ dueAt: due, dueHasTime: true, completedAt: null }, M('2026-12-15', '14:00')),
    ).toBe(true);
  });

  it('never marks completed or undated tasks overdue', () => {
    expect(
      isTaskOverdue(
        { dueAt: dateOnly, dueHasTime: false, completedAt: new Date() },
        M('2027-01-01'),
      ),
    ).toBe(false);
    expect(
      isTaskOverdue({ dueAt: null, dueHasTime: false, completedAt: null }, M('2027-01-01')),
    ).toBe(false);
  });
});

describe('duplicate recurring series signature', () => {
  const base = {
    title: 'Morning run',
    kind: 'ROUTINE' as const,
    allDay: false,
    startAt: M('2026-12-14', '06:00'),
    endAt: M('2026-12-14', '06:45'),
    rule: { frequency: 'WEEKLY' as const, interval: 1, weekdays: [1, 3, 5] },
  };

  it('ignores case, spacing, weekday order and start date', () => {
    const other = {
      ...base,
      title: '  morning   RUN ',
      startAt: M('2026-12-21', '06:00'),
      endAt: M('2026-12-21', '06:45'),
      rule: { ...base.rule, weekdays: [5, 1, 3] },
    };
    expect(recurrenceSignature(other)).toBe(recurrenceSignature(base));
  });

  it('differs when time, duration or rule differ, and is null for one-off events', () => {
    expect(
      recurrenceSignature({
        ...base,
        startAt: M('2026-12-14', '06:30'),
        endAt: M('2026-12-14', '07:15'),
      }),
    ).not.toBe(recurrenceSignature(base));
    expect(recurrenceSignature({ ...base, endAt: M('2026-12-14', '07:00') })).not.toBe(
      recurrenceSignature(base),
    );
    expect(recurrenceSignature({ ...base, rule: { ...base.rule, interval: 2 } })).not.toBe(
      recurrenceSignature(base),
    );
    expect(recurrenceSignature({ ...base, rule: null })).toBeNull();
  });
});

describe('scheduling validation', () => {
  const event = {
    title: 'Dentist',
    startDate: '2026-12-15',
    startTime: '10:00',
    endDate: '2026-12-15',
    endTime: '11:00',
  };

  it('accepts a valid event and applies defaults', () => {
    expect(scheduleInputSchema.parse(event)).toMatchObject({ kind: 'EVENT', allDay: false });
  });

  it('rejects an end before the start, missing times and overly long events', () => {
    expect(scheduleInputSchema.safeParse({ ...event, endTime: '09:00' }).success).toBe(false);
    expect(scheduleInputSchema.safeParse({ ...event, startTime: null }).success).toBe(false);
    expect(scheduleInputSchema.safeParse({ ...event, endDate: '2027-01-15' }).success).toBe(false);
  });

  it('allows all-day events without times', () => {
    expect(
      scheduleInputSchema.safeParse({
        title: 'Trip',
        allDay: true,
        startDate: '2026-12-24',
        endDate: '2026-12-26',
      }).success,
    ).toBe(true);
  });

  it('requires routines to repeat, have a period and a time', () => {
    const routine = {
      ...event,
      kind: 'ROUTINE',
      routinePeriod: 'MORNING',
      recurrence: { frequency: 'DAILY', interval: 1 },
    };
    expect(scheduleInputSchema.safeParse(routine).success).toBe(true);
    expect(scheduleInputSchema.safeParse({ ...routine, recurrence: null }).success).toBe(false);
    expect(scheduleInputSchema.safeParse({ ...routine, routinePeriod: null }).success).toBe(false);
    expect(scheduleInputSchema.safeParse({ ...event, steps: [{ title: 'x' }] }).success).toBe(
      false,
    );
  });

  it('validates recurrence rules', () => {
    expect(recurrenceSchema.safeParse({ frequency: 'DAILY', interval: 0 }).success).toBe(false);
    expect(
      recurrenceSchema.safeParse({ frequency: 'DAILY', interval: 1, until: '2027-01-01', count: 3 })
        .success,
    ).toBe(false);
    expect(
      recurrenceSchema.safeParse({ frequency: 'DAILY', interval: 1, weekdays: [1] }).success,
    ).toBe(false);
    expect(
      recurrenceSchema.safeParse({ frequency: 'WEEKLY', interval: 1, weekdays: [1, 1] }).success,
    ).toBe(false);
    expect(
      scheduleInputSchema.safeParse({
        ...event,
        recurrence: { frequency: 'DAILY', interval: 1, until: '2026-12-01' },
      }).success,
    ).toBe(false);
  });

  it('bounds calendar range queries', () => {
    expect(
      occurrenceRangeSchema.safeParse({ start: '2026-12-01', end: '2027-01-01' }).success,
    ).toBe(true);
    expect(
      occurrenceRangeSchema.safeParse({ start: '2026-12-01', end: '2027-03-01' }).success,
    ).toBe(false);
    expect(
      occurrenceRangeSchema.safeParse({ start: '2026-12-01', end: '2026-12-01' }).success,
    ).toBe(false);
    expect(
      occurrenceRangeSchema.safeParse({ start: '2026-02-30', end: '2026-03-01' }).success,
    ).toBe(false);
  });

  it('validates moves and tasks', () => {
    expect(
      moveOccurrenceSchema.safeParse({ startDate: '2026-12-16', endDate: '2026-12-15' }).success,
    ).toBe(false);
    expect(taskInputSchema.safeParse({ title: 'Pay rent', dueTime: '09:00' }).success).toBe(false);
    expect(taskInputSchema.parse({ title: 'Pay rent', dueDate: '2026-12-15' })).toMatchObject({
      priority: 'MEDIUM',
    });
    expect(taskInputSchema.safeParse({ title: 'x', remindAt: 'tomorrow' }).success).toBe(false);
  });
});
