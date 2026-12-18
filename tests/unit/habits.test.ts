import { describe, expect, it } from 'vitest';
import {
  describeHabitRule,
  goalPeriodRange,
  habitDayState,
  habitStreaks,
  habitWeekProgress,
  type CheckinStatus,
  type HabitRule,
} from '@sls/shared';

const daily: HabitRule = {
  target: 'DAILY',
  timesPerWeek: 7,
  restWeekdays: [0],
  startDate: '2026-11-30',
};
const map = (entries: Array<[string, CheckinStatus]>) => new Map(entries);
// 2026-12-15 is a Tuesday; 2026-12-13 a Sunday.
const TODAY = '2026-12-15';

describe('habit streaks', () => {
  it('counts consecutive done days; planned rest days and an open today never break it', () => {
    const c = map([
      ['2026-12-10', 'DONE'],
      ['2026-12-11', 'DONE'],
      ['2026-12-12', 'DONE'],
      // Sunday 13 is a planned rest day
      ['2026-12-14', 'DONE'],
    ]);
    expect(habitStreaks(daily, c, TODAY)).toEqual({ current: 4, best: 4, unit: 'day' });
    expect(habitDayState(daily, '2026-12-13', TODAY, undefined)).toBe('REST');
    expect(habitDayState(daily, TODAY, TODAY, undefined)).toBe('OPEN');
    expect(habitDayState(daily, '2026-12-09', TODAY, undefined)).toBe('MISSED');
  });

  it('breaks on a missed day, keeps the best run, and treats a marked rest day as neutral', () => {
    const c = map([
      ['2026-12-01', 'DONE'],
      ['2026-12-02', 'DONE'],
      ['2026-12-03', 'DONE'],
      ['2026-12-04', 'DONE'],
      ['2026-12-05', 'DONE'],
      // 6 is Sunday (rest), 7 missed
      ['2026-12-08', 'DONE'],
      ['2026-12-09', 'REST'],
      ['2026-12-10', 'DONE'],
    ]);
    const result = habitStreaks(daily, c, '2026-12-10');
    expect(result).toEqual({ current: 2, best: 5, unit: 'day' });
  });

  it('counts weeks that reached a weekly target; this week counts once reached', () => {
    const weekly: HabitRule = {
      target: 'WEEKLY',
      timesPerWeek: 3,
      restWeekdays: [],
      startDate: '2026-11-23',
    };
    const c = map([
      ['2026-11-24', 'DONE'],
      ['2026-11-26', 'DONE'],
      ['2026-11-28', 'DONE'],
      ['2026-12-02', 'REST'], // a rest week
      ['2026-12-08', 'DONE'],
      ['2026-12-09', 'DONE'],
      ['2026-12-11', 'DONE'],
      ['2026-12-14', 'DONE'],
    ]);
    expect(habitStreaks(weekly, c, TODAY)).toEqual({ current: 2, best: 2, unit: 'week' });
    expect(habitWeekProgress(weekly, c, TODAY)).toEqual({ done: 1, target: 3 });
    expect(describeHabitRule(weekly)).toBe('3 times a week');
  });

  it('progress for a daily habit is against the days scheduled this week', () => {
    const c = map([['2026-12-14', 'DONE']]);
    expect(habitWeekProgress(daily, c, TODAY)).toEqual({ done: 1, target: 6 });
    expect(describeHabitRule(daily)).toBe('Every day, rest on Sun');
  });

  it('goal periods', () => {
    expect(goalPeriodRange('WEEKLY', '2026-01-01', TODAY)).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
    });
    expect(goalPeriodRange('DAILY', '2026-01-01', TODAY)).toEqual({ from: TODAY, to: TODAY });
    expect(goalPeriodRange('TOTAL', '2026-01-01', TODAY)).toEqual({
      from: '2026-01-01',
      to: TODAY,
    });
  });
});
