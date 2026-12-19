import { describe, expect, it } from 'vitest';
import {
  addDays,
  choreTurn,
  habitCompletionPercent,
  nextOccurrenceDate,
  type CheckinStatus,
  type ChoreSchedule,
  type HabitRule,
} from '@sls/shared';
import { habitCheckinSchema, taskInputSchema } from '@sls/validation';

describe('V2 repeating tasks: next date of a series', () => {
  it('steps by the rule, after a given date, with its place in the series', () => {
    const daily = { frequency: 'DAILY' as const, interval: 2 };
    expect(nextOccurrenceDate('2026-12-01', daily, '2026-12-01')).toEqual({
      date: '2026-12-03',
      index: 2,
    });
    // Skips over missed dates.
    expect(nextOccurrenceDate('2026-12-01', daily, '2026-12-10')).toEqual({
      date: '2026-12-11',
      index: 6,
    });
  });

  it('follows weekdays, months, until and count', () => {
    const weekdays = { frequency: 'WEEKLY' as const, interval: 1, weekdays: [1, 2, 3, 4, 5] };
    // Fri 18 Dec 2026 → Mon 21 Dec
    expect(nextOccurrenceDate('2026-12-14', weekdays, '2026-12-18')?.date).toBe('2026-12-21');
    const monthly = { frequency: 'MONTHLY' as const, interval: 1 };
    // The 31st skips months without one.
    expect(nextOccurrenceDate('2027-01-31', monthly, '2027-01-31')?.date).toBe('2027-03-31');
    expect(
      nextOccurrenceDate('2026-12-01', { ...daily(), until: '2026-12-02' }, '2026-12-02'),
    ).toBeNull();
    expect(nextOccurrenceDate('2026-12-01', { ...daily(), count: 2 }, '2026-12-02')).toBeNull();
    function daily() {
      return { frequency: 'DAILY' as const, interval: 1 };
    }
  });
});

describe('V2 household: taking turns', () => {
  const s: ChoreSchedule = {
    frequency: 'WEEKLY',
    every: 1,
    weekdays: [1, 4],
    dayOfMonth: null,
    startDate: '2026-12-14',
  };
  it('alternates by due date, owner first', () => {
    expect(
      ['2026-12-14', '2026-12-17', '2026-12-21', '2026-12-24'].map((d) =>
        choreTurn('TAKE_TURNS', s, d),
      ),
    ).toEqual(['OWNER', 'PARTNER', 'OWNER', 'PARTNER']);
    expect(choreTurn('PARTNER', s, '2026-12-14')).toBe('PARTNER');
    expect(choreTurn('ANYONE', s, '2026-12-14')).toBe('ANYONE');
  });
});

describe('V2 habits: completion over 30 days', () => {
  const rule: HabitRule = {
    target: 'DAILY',
    timesPerWeek: 7,
    restWeekdays: [],
    startDate: '2026-12-10',
  };
  it('counts done days against days due; partial days count as not done', () => {
    const today = '2026-12-19';
    const c = new Map<string, CheckinStatus>([
      ['2026-12-10', 'DONE'],
      ['2026-12-11', 'DONE'],
      ['2026-12-12', 'PARTIAL'],
      ['2026-12-13', 'REST'],
    ]);
    // Due: 10–18 minus the rest day (8 days); today is open and not counted. 2 done.
    expect(habitCompletionPercent(rule, c, today)).toBe(25);
    c.set(today, 'DONE');
    expect(habitCompletionPercent(rule, c, today)).toBe(Math.round((3 * 100) / 9));
    expect(habitCompletionPercent({ ...rule, startDate: addDays(today, 1) }, c, today)).toBeNull();
  });
});

describe('V2 validation', () => {
  it('needs a due date for a repeating task, and a status or an amount for a check-in', () => {
    expect(
      taskInputSchema.safeParse({ title: 'x', recurrence: { frequency: 'DAILY', interval: 1 } })
        .success,
    ).toBe(false);
    expect(
      taskInputSchema.safeParse({
        title: 'x',
        dueDate: '2026-12-20',
        recurrence: { frequency: 'DAILY', interval: 1 },
      }).success,
    ).toBe(true);
    expect(habitCheckinSchema.safeParse({ date: '2026-12-19' }).success).toBe(false);
    expect(habitCheckinSchema.safeParse({ date: '2026-12-19', amount: '12.5' }).success).toBe(true);
    expect(habitCheckinSchema.safeParse({ date: '2026-12-19', amount: '0' }).success).toBe(false);
  });
});
