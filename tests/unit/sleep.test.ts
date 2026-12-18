import { describe, expect, it } from 'vitest';
import {
  circularTimeStats,
  computeSleepSession,
  formatSleepMinutes,
  sleepAnalytics,
  type SleepRecordForAnalytics,
} from '@sls/shared';

const TZ = 'Asia/Manila';
const session = (
  bedtime: string,
  wakeTime: string,
  extra: Partial<{ asleepTime: string | null; awakeMinutes: number | null }> = {},
) =>
  computeSleepSession(
    {
      date: '2026-12-15',
      bedtime,
      wakeTime,
      asleepTime: extra.asleepTime ?? null,
      awakeMinutes: extra.awakeMinutes ?? null,
    },
    TZ,
  );

describe('sleep durations', () => {
  it('handles a night that crosses midnight', () => {
    const r = session('23:30', '07:00', { asleepTime: '23:50', awakeMinutes: 20 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.session.bedAt.toISOString()).toBe('2026-12-14T15:30:00.000Z');
    expect(r.session.wakeAt.toISOString()).toBe('2026-12-14T23:00:00.000Z');
    expect(r.session.inBedMinutes).toBe(450);
    // 23:50 → 07:00 is 430 minutes, less 20 awake
    expect(r.session.sleepMinutes).toBe(410);
  });

  it('keeps a bedtime after midnight on the wake-up date', () => {
    const r = session('01:15', '09:00', { asleepTime: '01:45' });
    expect(r.ok && r.session.inBedMinutes).toBe(465);
    expect(r.ok && r.session.sleepMinutes).toBe(435);
  });

  it('places falling asleep after midnight correctly when bedtime was before it', () => {
    const r = session('23:00', '06:30', { asleepTime: '00:20' });
    expect(r.ok && r.session.sleepMinutes).toBe(370);
  });

  it('a daytime sleep after a night shift', () => {
    const r = session('08:00', '15:30');
    expect(r.ok && r.session.inBedMinutes).toBe(450);
  });

  it('refuses impossible entries', () => {
    expect(session('23:00', '07:00', { asleepTime: '22:00' })).toMatchObject({
      ok: false,
      path: 'asleepTime',
    });
    expect(session('23:00', '07:00', { awakeMinutes: 500 })).toMatchObject({
      ok: false,
      path: 'awakeMinutes',
    });
    // Same bedtime and wake time is a 24-hour gap, not zero: placed on the evening before.
    expect(session('07:00', '07:00')).toMatchObject({ ok: true });
  });

  it('formats durations', () => {
    expect(formatSleepMinutes(425)).toBe('7h 05m');
    expect(formatSleepMinutes(45)).toBe('45m');
  });
});

describe('circular time statistics', () => {
  it('averages times around midnight without jumping to noon', () => {
    expect(circularTimeStats(['23:30', '00:30'])?.mean).toBe('00:00');
    expect(circularTimeStats(['22:00', '22:00', '22:00'])?.spread).toBe(0);
    const wide = circularTimeStats(['21:00', '23:00', '01:00'])!;
    expect(wide.mean).toBe('23:00');
    expect(wide.spread).toBeGreaterThan(90);
    expect(wide.spread).toBeLessThan(130);
  });
});

describe('sleep analytics', () => {
  const night = (
    date: string,
    bed: string,
    wake: string,
    quality: number,
    extra: Partial<SleepRecordForAnalytics> = {},
  ): SleepRecordForAnalytics => {
    const s = computeSleepSession(
      { date, bedtime: bed, wakeTime: wake, asleepTime: null, awakeMinutes: null },
      TZ,
    );
    if (!s.ok) throw new Error('bad test night');
    return {
      date,
      bedAt: s.session.bedAt,
      wakeAt: s.session.wakeAt,
      inBedMinutes: s.session.inBedMinutes,
      sleepMinutes: s.session.sleepMinutes,
      quality,
      energy: null,
      napMinutes: null,
      factors: null,
      ...extra,
    };
  };

  it('reports last night, weekly averages, consistency and the goal from real records only', () => {
    const records = [
      night('2026-12-15', '23:00', '07:00', 4), // 480
      night('2026-12-14', '23:30', '07:00', 3), // 450
      night('2026-12-13', '00:30', '07:30', 2, { napMinutes: 40 }), // 420
      night('2026-12-05', '22:00', '06:00', 5), // last week
    ];
    const a = sleepAnalytics(
      records,
      { bedtime: '23:00', wakeTime: '07:00', durationMinutes: 450 },
      '2026-12-15',
      TZ,
    );
    expect(a.lastNight).toMatchObject({ date: '2026-12-15', sleepMinutes: 480 });
    expect(a.week).toMatchObject({ nights: 3, avgSleepMinutes: 450, avgQuality: 3 });
    expect(a.previousWeek).toMatchObject({ nights: 1, avgSleepMinutes: 480 });
    expect(a.consistency.nights).toBe(4);
    expect(a.consistency.avgBedtime).not.toBeNull();
    expect(a.goal).toMatchObject({
      durationMinutes: 450,
      nightsMet: 2,
      nightsLogged: 3,
      onScheduleNights: 2,
    });
    expect(a.naps).toEqual([{ date: '2026-12-13', minutes: 40 }]);
    expect(a.days).toHaveLength(30);
    expect(a.days.at(-1)).toMatchObject({ date: '2026-12-15', sleepMinutes: 480 });
    expect(a.days[0]).toMatchObject({ sleepMinutes: null });
    expect(a.missingDays).toBe(10);
    expect(a.weeks).toHaveLength(8);
  });

  it('shows no consistency figures from fewer than three nights, and no last night if none', () => {
    const a = sleepAnalytics(
      [night('2026-12-10', '23:00', '07:00', 3)],
      { bedtime: null, wakeTime: null, durationMinutes: null },
      '2026-12-15',
      TZ,
    );
    expect(a.lastNight).toBeNull();
    expect(a.consistency.avgBedtime).toBeNull();
    expect(a.goal.onScheduleNights).toBeNull();
  });

  it('compares a factor only with at least three recorded nights on each side', () => {
    const f = (caffeineCups: number) => ({
      caffeineCups,
      exerciseMinutes: null,
      stress: null,
      screenMinutes: null,
      lateMeal: null,
      room: null,
      alcoholDrinks: null,
    });
    const records = [
      night('2026-12-15', '23:00', '06:00', 2, { factors: f(2) }),
      night('2026-12-14', '23:00', '06:00', 2, { factors: f(1) }),
      night('2026-12-13', '23:00', '06:00', 3, { factors: f(3) }),
      night('2026-12-12', '23:00', '07:00', 4, { factors: f(0) }),
      night('2026-12-11', '23:00', '07:00', 4, { factors: f(0) }),
    ];
    expect(
      sleepAnalytics(
        records,
        { bedtime: null, wakeTime: null, durationMinutes: null },
        '2026-12-15',
        TZ,
      ).observations,
    ).toEqual([]);
    records.push(night('2026-12-10', '23:00', '07:30', 5, { factors: f(0) }));
    const obs = sleepAnalytics(
      records,
      { bedtime: null, wakeTime: null, durationMinutes: null },
      '2026-12-15',
      TZ,
    ).observations;
    expect(obs).toEqual([
      {
        factor: 'caffeine',
        label: 'nights after caffeine',
        withNights: 3,
        withoutNights: 3,
        withAvgSleepMinutes: 420,
        withoutAvgSleepMinutes: 490,
        withAvgQuality: 2.3,
        withoutAvgQuality: 4.3,
      },
    ]);
  });
});
