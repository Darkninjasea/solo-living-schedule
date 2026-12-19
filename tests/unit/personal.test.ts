import { describe, expect, it } from 'vitest';
import {
  activeMinutes,
  sharedBalance,
  splitShares,
  wellnessInsights,
  wellnessTotals,
  type WellnessDay,
  type WellnessGoalsDTO,
} from '@sls/shared';
import { checkinInputSchema, exerciseInputSchema, sharedExpenseInputSchema } from '@sls/validation';

describe('splitShares', () => {
  it('always adds up to the amount, the payer keeping an odd centavo', () => {
    expect(splitShares(1001, 'EQUAL')).toEqual({ payer: 501, other: 500 });
    expect(splitShares(1000, 'EQUAL')).toEqual({ payer: 500, other: 500 });
    expect(splitShares(1, 'EQUAL')).toEqual({ payer: 1, other: 0 });
    expect(splitShares(200000, 'PERCENT', { payerPercent: 70 })).toEqual({
      payer: 140000,
      other: 60000,
    });
    expect(splitShares(333, 'PERCENT', { payerPercent: 33 })).toEqual({ payer: 110, other: 223 });
    expect(splitShares(100000, 'EXACT', { payerShare: 70000 })).toEqual({
      payer: 70000,
      other: 30000,
    });
    expect(splitShares(5000, 'PAYER_ONLY')).toEqual({ payer: 5000, other: 0 });
    expect(splitShares(5000, 'OTHER_ONLY')).toEqual({ payer: 0, other: 5000 });
  });
  it('refuses impossible splits', () => {
    expect(() => splitShares(100, 'PERCENT', { payerPercent: 101 })).toThrow(RangeError);
    expect(() => splitShares(100, 'EXACT', { payerShare: 101 })).toThrow(RangeError);
    expect(() => splitShares(100, 'EXACT', { payerShare: -1 })).toThrow(RangeError);
  });
});

describe('sharedBalance', () => {
  const expenses = [
    { paidById: 'a', shares: { a: 500, b: 500 } },
    { paidById: 'b', shares: { a: 300, b: 700 } },
  ];
  it('is what the other owes the viewer, from either side', () => {
    // b owes a 500; a owes b 300: b owes a 200.
    expect(sharedBalance('a', expenses, [])).toBe(200);
    expect(sharedBalance('b', expenses, [])).toBe(-200);
  });
  it('counts payments between them', () => {
    expect(sharedBalance('a', expenses, [{ fromId: 'b', amount: 200 }])).toBe(0);
    expect(sharedBalance('b', expenses, [{ fromId: 'b', amount: 200 }])).toBe(0);
    expect(sharedBalance('a', expenses, [{ fromId: 'b', amount: 250 }])).toBe(-50);
  });
});

describe('wellness', () => {
  it('counts vigorous minutes twice and light ones not at all', () => {
    expect(
      activeMinutes([
        { minutes: 30, intensity: 'MODERATE' },
        { minutes: 20, intensity: 'VIGOROUS' },
        { minutes: 60, intensity: 'LIGHT' },
      ]),
    ).toBe(70);
  });

  const day = (date: string, over: Partial<WellnessDay> = {}): WellnessDay => ({
    date,
    sleepMinutes: null,
    waterMl: 0,
    exerciseMinutes: 0,
    activeMinutes: 0,
    mood: null,
    energy: null,
    stress: null,
    ...over,
  });
  const goals: WellnessGoalsDTO = {
    activeMinutesWeek: 150,
    activeDaysWeek: null,
    checkinReminder: null,
    sleepMinutes: null,
    waterMl: 2000,
  };
  const week = (days: WellnessDay[]) => {
    const totals = wellnessTotals(days, goals, days.filter((d) => d.exerciseMinutes).length);
    return { totals, insights: wellnessInsights(days, goals, totals, 7) };
  };
  const dates = [
    '2026-12-14',
    '2026-12-15',
    '2026-12-16',
    '2026-12-17',
    '2026-12-18',
    '2026-12-19',
    '2026-12-20',
  ];

  it('says so when nothing is logged instead of guessing', () => {
    const { insights } = week(dates.map((d) => day(d)));
    expect(insights.map((i) => i.id)).toEqual(['empty']);
  });

  it('describes a week from what was logged', () => {
    const days = dates.map((d, i) =>
      day(d, {
        sleepMinutes: i < 6 ? 6 * 60 : 8 * 60,
        mood: i < 6 ? 2 : 4,
        stress: i < 3 ? 4 : 2,
        waterMl: 1000,
        exerciseMinutes: i === 0 ? 30 : 0,
        activeMinutes: i === 0 ? 30 : 0,
      }),
    );
    const { totals, insights } = week(days);
    expect(totals).toMatchObject({
      activeMinutes: 30,
      activeDays: 1,
      nightsLogged: 7,
      avgSleepMinutes: 377,
      checkins: 7,
      daysOnWaterTarget: 0,
    });
    const ids = insights.map((i) => i.id);
    expect(ids).toEqual([
      'activity-progress',
      'sleep-short',
      'water-short',
      'sleep-mood',
      'stress',
    ]);
    // General wording: no diagnoses.
    for (const i of insights)
      expect(`${i.title} ${i.text}`).not.toMatch(/insomnia|depress|disorder/i);
  });

  it('praises a week that met the goals', () => {
    const days = dates.map((d) =>
      day(d, {
        sleepMinutes: 8 * 60,
        waterMl: 2500,
        exerciseMinutes: 30,
        activeMinutes: 30,
        mood: 4,
        stress: 1,
      }),
    );
    const ids = week(days).insights.map((i) => i.id);
    expect(ids).toEqual(['activity-goal', 'sleep-ok', 'water-ok', 'mood-good']);
  });
});

describe('validation', () => {
  it('checks the split details a split needs', () => {
    const base = {
      date: '2026-12-19',
      description: 'Rent',
      category: 'housing',
      amount: '100.00',
      paidBy: 'ME',
    };
    expect(sharedExpenseInputSchema.safeParse({ ...base, split: 'EQUAL' }).success).toBe(true);
    expect(sharedExpenseInputSchema.safeParse({ ...base, split: 'PERCENT' }).success).toBe(false);
    expect(sharedExpenseInputSchema.safeParse({ ...base, split: 'EXACT' }).success).toBe(false);
    expect(
      sharedExpenseInputSchema.safeParse({ ...base, split: 'EQUAL', category: 'salary' }).success,
    ).toBe(false);
  });
  it('keeps exercise and check-ins in range', () => {
    const ex = { date: '2026-12-19', activity: 'walking', intensity: 'MODERATE' };
    expect(exerciseInputSchema.safeParse({ ...ex, minutes: 30 }).success).toBe(true);
    expect(exerciseInputSchema.safeParse({ ...ex, minutes: 0 }).success).toBe(false);
    expect(exerciseInputSchema.safeParse({ ...ex, minutes: 601 }).success).toBe(false);
    const c = { date: '2026-12-19', energy: 3, stress: 3 };
    expect(checkinInputSchema.safeParse({ ...c, mood: 6 }).success).toBe(false);
    expect(checkinInputSchema.safeParse({ ...c, mood: 3, journal: '' }).data?.journal).toBeNull();
  });
});
