import { describe, expect, it } from 'vitest';
import {
  addDays,
  describeRecurrence,
  expandOccurrences,
  isSeriesOccurrence,
  maskToWeekdays,
  seriesEndDate,
  startOfWeek,
  toLocalDate,
  toLocalTime,
  weekdaysToMask,
  zonedTimeToUtc,
  type RecurrenceRule,
  type SeriesDefinition,
} from '@sls/shared';

const M = (date: string, time = '00:00') => zonedTimeToUtc(date, time, 'Asia/Manila');

function series(
  startDate: string,
  startTime: string,
  minutes: number,
  rule: RecurrenceRule | null,
): SeriesDefinition {
  const startAt = M(startDate, startTime);
  return {
    startAt,
    endAt: new Date(startAt.getTime() + minutes * 60_000),
    timeZone: 'Asia/Manila',
    rule,
  };
}

const localStarts = (occ: Array<{ startAt: Date }>) =>
  occ.map((o) => `${toLocalDate(o.startAt)} ${toLocalTime(o.startAt)}`);

describe('local date helpers', () => {
  it('converts Manila wall clock to UTC and back', () => {
    const utc = M('2026-12-15', '07:30');
    expect(utc.toISOString()).toBe('2026-12-14T23:30:00.000Z');
    expect(toLocalDate(utc)).toBe('2026-12-15');
    expect(toLocalTime(utc)).toBe('07:30');
  });

  it('handles daylight-saving zones (New York, spring forward)', () => {
    const before = zonedTimeToUtc('2026-03-07', '09:00', 'America/New_York');
    const after = zonedTimeToUtc('2026-03-09', '09:00', 'America/New_York');
    expect(before.toISOString()).toBe('2026-03-07T14:00:00.000Z');
    expect(after.toISOString()).toBe('2026-03-09T13:00:00.000Z');
  });

  it('does calendar arithmetic across months and leap years', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('finds the start of the week for Monday and Sunday starts', () => {
    expect(startOfWeek('2026-12-16', 1)).toBe('2026-12-14'); // Wed → Mon
    expect(startOfWeek('2026-12-14', 1)).toBe('2026-12-14');
    expect(startOfWeek('2026-12-13', 1)).toBe('2026-12-07'); // Sun → previous Mon
    expect(startOfWeek('2026-12-16', 0)).toBe('2026-12-13'); // Wed → Sun
  });

  it('round-trips weekday masks', () => {
    expect(maskToWeekdays(weekdaysToMask([1, 3, 5]))).toEqual([1, 3, 5]);
    expect(maskToWeekdays(0)).toEqual([]);
  });
});

describe('expandOccurrences', () => {
  it('returns a one-off event only when it overlaps the range', () => {
    const s = series('2026-12-15', '10:00', 60, null);
    expect(expandOccurrences(s, M('2026-12-15'), M('2026-12-16'))).toHaveLength(1);
    expect(expandOccurrences(s, M('2026-12-16'), M('2026-12-17'))).toHaveLength(0);
  });

  it('includes events that started before the range but are still running', () => {
    const s = series('2026-12-14', '23:00', 120, null); // 11 PM → 1 AM
    expect(expandOccurrences(s, M('2026-12-15'), M('2026-12-16'))).toHaveLength(1);
  });

  it('repeats daily at the same local time, with an interval', () => {
    const s = series('2026-12-14', '06:00', 30, { frequency: 'DAILY', interval: 2 });
    expect(localStarts(expandOccurrences(s, M('2026-12-14'), M('2026-12-21')))).toEqual([
      '2026-12-14 06:00',
      '2026-12-16 06:00',
      '2026-12-18 06:00',
      '2026-12-20 06:00',
    ]);
  });

  it('repeats on chosen weekdays and skips days before the start', () => {
    // Starts Wednesday 16 Dec; Mon/Wed/Fri.
    const s = series('2026-12-16', '18:00', 60, {
      frequency: 'WEEKLY',
      interval: 1,
      weekdays: [1, 3, 5],
    });
    expect(localStarts(expandOccurrences(s, M('2026-12-14'), M('2026-12-26')))).toEqual([
      '2026-12-16 18:00',
      '2026-12-18 18:00',
      '2026-12-21 18:00',
      '2026-12-23 18:00',
      '2026-12-25 18:00',
    ]);
  });

  it('repeats every other week, counting weeks from the first occurrence', () => {
    const s = series('2026-12-14', '09:00', 60, {
      frequency: 'WEEKLY',
      interval: 2,
      weekdays: [1],
    });
    expect(localStarts(expandOccurrences(s, M('2026-12-14'), M('2027-01-12')))).toEqual([
      '2026-12-14 09:00',
      '2026-12-28 09:00',
      '2027-01-11 09:00',
    ]);
  });

  it('uses the start weekday when weekly has no weekdays', () => {
    const s = series('2026-12-17', '12:00', 30, { frequency: 'WEEKLY', interval: 1 });
    expect(localStarts(expandOccurrences(s, M('2026-12-14'), M('2027-01-01')))).toEqual([
      '2026-12-17 12:00',
      '2026-12-24 12:00',
      '2026-12-31 12:00',
    ]);
  });

  it('repeats monthly and skips months that lack the day', () => {
    const s = series('2027-01-31', '08:00', 30, { frequency: 'MONTHLY', interval: 1 });
    expect(localStarts(expandOccurrences(s, M('2027-01-01'), M('2027-06-01')))).toEqual([
      '2027-01-31 08:00',
      '2027-03-31 08:00',
      '2027-05-31 08:00',
    ]);
  });

  it('stops at the inclusive until date', () => {
    const s = series('2026-12-14', '06:00', 30, {
      frequency: 'DAILY',
      interval: 1,
      until: '2026-12-16',
    });
    expect(expandOccurrences(s, M('2026-12-01'), M('2027-01-01'))).toHaveLength(3);
    expect(seriesEndDate(s)).toBe('2026-12-16');
  });

  it('stops after count occurrences, counted from the series start', () => {
    const s = series('2026-12-14', '06:00', 30, { frequency: 'DAILY', interval: 1, count: 5 });
    expect(localStarts(expandOccurrences(s, M('2026-12-16'), M('2027-01-01')))).toEqual([
      '2026-12-16 06:00',
      '2026-12-17 06:00',
      '2026-12-18 06:00',
    ]);
    expect(seriesEndDate(s)).toBe('2026-12-18');
  });

  it('applies cancelled and moved exceptions, including moves into the range', () => {
    const s = series('2026-12-14', '06:00', 30, { frequency: 'DAILY', interval: 1 });
    const result = expandOccurrences(s, M('2026-12-15'), M('2026-12-17'), [
      { originalStart: M('2026-12-15', '06:00'), status: 'CANCELLED' },
      // The 18th's occurrence is moved into the 16th, so it appears in this range.
      {
        originalStart: M('2026-12-18', '06:00'),
        status: 'MOVED',
        startAt: M('2026-12-16', '20:00'),
        endAt: M('2026-12-16', '20:30'),
      },
    ]);
    expect(localStarts(result)).toEqual(['2026-12-16 06:00', '2026-12-16 20:00']);
    expect(result[1]).toMatchObject({ moved: true });
    expect(result[1]!.originalStart.getTime()).toBe(M('2026-12-18', '06:00').getTime());
  });

  it('keeps the wall-clock time across a DST change in zones that have one', () => {
    const startAt = zonedTimeToUtc('2026-03-06', '09:00', 'America/New_York');
    const s: SeriesDefinition = {
      startAt,
      endAt: new Date(startAt.getTime() + 3_600_000),
      timeZone: 'America/New_York',
      rule: { frequency: 'DAILY', interval: 1, count: 5 },
    };
    const times = expandOccurrences(s, startAt, new Date(startAt.getTime() + 10 * 86_400_000)).map(
      (o) => toLocalTime(o.startAt, 'America/New_York'),
    );
    expect(times).toEqual(['09:00', '09:00', '09:00', '09:00', '09:00']);
  });

  it('expands a long-running daily series quickly', () => {
    const s = series('2020-01-01', '06:00', 30, { frequency: 'DAILY', interval: 1 });
    const t0 = performance.now();
    const result = expandOccurrences(s, M('2026-12-14'), M('2026-12-21'));
    expect(result).toHaveLength(7);
    expect(performance.now() - t0).toBeLessThan(250);
  });

  it('recognises real occurrences of a series', () => {
    const s = series('2026-12-14', '06:00', 30, {
      frequency: 'WEEKLY',
      interval: 1,
      weekdays: [1, 3],
    });
    expect(isSeriesOccurrence(s, M('2026-12-16', '06:00'))).toBe(true);
    expect(isSeriesOccurrence(s, M('2026-12-15', '06:00'))).toBe(false);
    expect(isSeriesOccurrence(s, M('2026-12-16', '06:01'))).toBe(false);
  });
});

describe('describeRecurrence', () => {
  it.each([
    [null, 'Does not repeat'],
    [{ frequency: 'DAILY', interval: 1 }, 'Every day'],
    [{ frequency: 'DAILY', interval: 3 }, 'Every 3 days'],
    [{ frequency: 'WEEKLY', interval: 1, weekdays: [1, 2, 3, 4, 5] }, 'Every weekday'],
    [{ frequency: 'WEEKLY', interval: 2, weekdays: [3, 1] }, 'Every 2 weeks on Mon, Wed'],
    [
      { frequency: 'MONTHLY', interval: 1, until: '2027-06-30' },
      'Monthly on day 15, until 2027-06-30',
    ],
    [{ frequency: 'DAILY', interval: 1, count: 10 }, 'Every day, 10 times'],
  ] as const)('%j → %s', (rule, text) => {
    expect(describeRecurrence(rule as RecurrenceRule | null, '2026-12-15')).toBe(text);
  });
});
