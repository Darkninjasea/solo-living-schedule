import { describe, expect, it } from 'vitest';
import {
  choreDueDates,
  choreOverdueSince,
  describeChoreSchedule,
  nextChoreDue,
  type ChoreSchedule,
} from '@sls/shared';

const base: ChoreSchedule = {
  frequency: 'DAILY',
  every: 1,
  weekdays: [],
  dayOfMonth: null,
  startDate: '2026-12-01',
};

describe('chore schedules', () => {
  it('repeats every N days from the start date', () => {
    const s = { ...base, every: 3 };
    expect(choreDueDates(s, '2026-12-05', '2026-12-12')).toEqual(['2026-12-07', '2026-12-10']);
    expect(choreDueDates(s, '2026-11-01', '2026-12-04')).toEqual(['2026-12-01', '2026-12-04']);
    expect(describeChoreSchedule(s)).toBe('Every 3 days');
  });

  it('repeats on chosen weekdays, every N weeks counted from the start week', () => {
    // 2026-12-01 is a Tuesday. Mondays and Thursdays, every other week.
    const s: ChoreSchedule = { ...base, frequency: 'WEEKLY', every: 2, weekdays: [1, 4] };
    expect(choreDueDates(s, '2026-12-01', '2026-12-31')).toEqual([
      '2026-12-03',
      '2026-12-14',
      '2026-12-17',
      '2026-12-28',
      '2026-12-31',
    ]);
    expect(describeChoreSchedule(s)).toBe('Every 2 weeks on Monday and Thursday');
    expect(describeChoreSchedule({ ...s, every: 1, weekdays: [6] })).toBe('Every Saturday');
  });

  it('repeats monthly, using the last day of shorter months', () => {
    const s: ChoreSchedule = {
      ...base,
      frequency: 'MONTHLY',
      dayOfMonth: 31,
      startDate: '2026-12-01',
    };
    expect(choreDueDates(s, '2026-12-01', '2027-04-30')).toEqual([
      '2026-12-31',
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
    expect(describeChoreSchedule({ ...s, dayOfMonth: 2 })).toBe('Monthly on the 2nd');
    expect(describeChoreSchedule({ ...s, dayOfMonth: 11, every: 3 })).toBe(
      'Every 3 months on the 11th',
    );
  });

  it('finds the next due date and what is overdue; daily chores never pile up', () => {
    const weekly: ChoreSchedule = { ...base, frequency: 'WEEKLY', weekdays: [6] };
    expect(nextChoreDue(weekly, '2026-12-14')).toBe('2026-12-19');
    expect(choreOverdueSince(weekly, '2026-12-15', () => false)).toBe('2026-12-12');
    expect(choreOverdueSince(weekly, '2026-12-15', (d) => d === '2026-12-12')).toBeNull();
    expect(choreOverdueSince(base, '2026-12-15', () => false)).toBeNull();
    const once: ChoreSchedule = { ...base, frequency: 'ONCE', startDate: '2026-12-10' };
    expect(choreOverdueSince(once, '2026-12-15', () => false)).toBe('2026-12-10');
    expect(choreDueDates(once, '2026-12-11', '2026-12-31')).toEqual([]);
  });
});
