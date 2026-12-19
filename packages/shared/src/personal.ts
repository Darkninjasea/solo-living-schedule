/**
 * V2 phase 4: personal management. Wellness (exercise, daily check-ins, weekly statistics and
 * general insights), expenses two partners share and split, and shared meals that each person
 * logs to their own nutrition record.
 */
import type { Centavos } from './money.js';
import type { NutritionSource } from './kitchen.js';
import type { NutritionTargetsDTO } from './api-types.js';
import type { NutritionDTO } from './kitchen.js';

// ── Wellness ────────────────────────────────────────────────────────────────

export const EXERCISE_ACTIVITIES = [
  { slug: 'walking', name: 'Walking' },
  { slug: 'running', name: 'Running' },
  { slug: 'cycling', name: 'Cycling' },
  { slug: 'swimming', name: 'Swimming' },
  { slug: 'strength', name: 'Strength training' },
  { slug: 'yoga', name: 'Yoga or stretching' },
  { slug: 'hiit', name: 'HIIT or circuit' },
  { slug: 'sports', name: 'Sports' },
  { slug: 'dance', name: 'Dance' },
  { slug: 'chores', name: 'Active chores' },
  { slug: 'other', name: 'Other' },
] as const;
export type ExerciseActivity = (typeof EXERCISE_ACTIVITIES)[number]['slug'];
export const EXERCISE_ACTIVITY_SLUGS = EXERCISE_ACTIVITIES.map((a) => a.slug) as [
  ExerciseActivity,
  ...ExerciseActivity[],
];
export const exerciseActivityName = (slug: string): string =>
  EXERCISE_ACTIVITIES.find((a) => a.slug === slug)?.name ?? 'Exercise';

export const EXERCISE_INTENSITIES = ['LIGHT', 'MODERATE', 'VIGOROUS'] as const;
export type ExerciseIntensity = (typeof EXERCISE_INTENSITIES)[number];
export const EXERCISE_INTENSITY_LABELS: Record<ExerciseIntensity, string> = {
  LIGHT: 'Light',
  MODERATE: 'Moderate',
  VIGOROUS: 'Vigorous',
};

/** The usual general guideline for adults: 150 minutes of moderate activity a week. */
export const DEFAULT_ACTIVE_MINUTES_WEEK = 150;
export const MAX_EXERCISE_MINUTES = 600;

/**
 * Minutes that count toward the weekly activity goal. As in the common public-health guidance,
 * a vigorous minute counts as two moderate ones; light activity is shown but doesn't count.
 */
export function activeMinutes(
  sessions: ReadonlyArray<{ minutes: number; intensity: ExerciseIntensity }>,
): number {
  let total = 0;
  for (const s of sessions) {
    if (s.intensity === 'MODERATE') total += s.minutes;
    else if (s.intensity === 'VIGOROUS') total += s.minutes * 2;
  }
  return total;
}

/** 1–5 scales on the daily check-in. Stress is the one where lower is better. */
export const CHECKIN_SCALES = {
  mood: ['Very low', 'Low', 'Okay', 'Good', 'Great'],
  energy: ['Exhausted', 'Tired', 'Okay', 'Energetic', 'Full of energy'],
  stress: ['Calm', 'A little', 'Some', 'High', 'Very high'],
} as const;
export type CheckinScale = keyof typeof CHECKIN_SCALES;

export interface ExerciseLogDTO {
  id: string;
  date: string;
  activity: ExerciseActivity;
  activityName: string;
  /** What the person called it, when they named it ("Morning jog") */
  name: string | null;
  minutes: number;
  intensity: ExerciseIntensity;
  notes: string | null;
  createdAt: string;
}

export interface WellnessCheckinDTO {
  id: string;
  date: string;
  mood: number;
  energy: number;
  stress: number;
  /** The optional journal entry. Stored encrypted; only its writer sees it. */
  journal: string | null;
  updatedAt: string;
}

export interface WellnessGoalsDTO {
  /** Weekly active minutes (moderate, vigorous counted twice). */
  activeMinutesWeek: number;
  /** Days a week with any exercise */
  activeDaysWeek: number | null;
  /** HH:MM reminder for the daily check-in, or null for none */
  checkinReminder: string | null;
  /** From the Sleep and Nutrition pages, shown here so the week can be compared with them */
  sleepMinutes: number | null;
  waterMl: number | null;
}

export interface WellnessDay {
  date: string;
  sleepMinutes: number | null;
  waterMl: number;
  exerciseMinutes: number;
  activeMinutes: number;
  mood: number | null;
  energy: number | null;
  stress: number | null;
}

export type InsightTone = 'good' | 'info' | 'watch';
export interface WellnessInsight {
  id: string;
  tone: InsightTone;
  title: string;
  text: string;
}

export interface WellnessWeekResponse {
  start: string;
  end: string;
  days: WellnessDay[];
  goals: WellnessGoalsDTO;
  totals: {
    exerciseMinutes: number;
    activeMinutes: number;
    activeDays: number;
    sessions: number;
    waterMl: number;
    daysOnWaterTarget: number;
    avgSleepMinutes: number | null;
    nightsLogged: number;
    nightsOnSleepGoal: number;
    checkins: number;
    avgMood: number | null;
    avgEnergy: number | null;
    avgStress: number | null;
  };
  insights: WellnessInsight[];
  /** Always shown with the insights. */
  disclaimer: string;
}

export interface WellnessTodayResponse {
  date: string;
  checkin: WellnessCheckinDTO | null;
  exercise: ExerciseLogDTO[];
  waterMl: number;
  goals: WellnessGoalsDTO;
}

export const WELLNESS_DISCLAIMER =
  'General wellness information from what you logged, not medical advice. If something about your health worries you, talk to a doctor.';

const avg = (values: number[]): number | null =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;

/** Totals for a week of days (pure, so both editions and the tests share it). */
export function wellnessTotals(
  days: readonly WellnessDay[],
  goals: Pick<WellnessGoalsDTO, 'sleepMinutes' | 'waterMl'>,
  sessions: number,
): WellnessWeekResponse['totals'] {
  const slept = days.flatMap((d) => (d.sleepMinutes === null ? [] : [d.sleepMinutes]));
  const pick = (k: 'mood' | 'energy' | 'stress') =>
    days.flatMap((d) => (d[k] === null ? [] : [d[k] as number]));
  return {
    exerciseMinutes: days.reduce((a, d) => a + d.exerciseMinutes, 0),
    activeMinutes: days.reduce((a, d) => a + d.activeMinutes, 0),
    activeDays: days.filter((d) => d.exerciseMinutes > 0).length,
    sessions,
    waterMl: days.reduce((a, d) => a + d.waterMl, 0),
    daysOnWaterTarget: goals.waterMl ? days.filter((d) => d.waterMl >= goals.waterMl!).length : 0,
    avgSleepMinutes: slept.length
      ? Math.round(slept.reduce((a, b) => a + b, 0) / slept.length)
      : null,
    nightsLogged: slept.length,
    nightsOnSleepGoal: goals.sleepMinutes
      ? slept.filter((m) => m >= goals.sleepMinutes! - 15).length
      : 0,
    checkins: pick('mood').length,
    avgMood: avg(pick('mood')),
    avgEnergy: avg(pick('energy')),
    avgStress: avg(pick('stress')),
  };
}

const hours = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
};

/**
 * General, observational insights from one week of logs. They describe patterns in what was
 * logged and point to common guidance; they never diagnose or name a condition. Shown only from
 * days that have data, so an empty week says so instead of guessing.
 */
export function wellnessInsights(
  days: readonly WellnessDay[],
  goals: WellnessGoalsDTO,
  totals: WellnessWeekResponse['totals'],
  /** Days of the week that have already happened (the current week is partial). */
  elapsed: number,
): WellnessInsight[] {
  const out: WellnessInsight[] = [];
  const anything =
    totals.nightsLogged + totals.sessions + totals.checkins > 0 || totals.waterMl > 0;
  if (!anything) {
    return [
      {
        id: 'empty',
        tone: 'info',
        title: 'Nothing logged this week yet',
        text: 'Log sleep, water, exercise or a daily check-in and this space will describe your week.',
      },
    ];
  }

  // Activity
  const goal = goals.activeMinutesWeek;
  if (totals.activeMinutes >= goal) {
    out.push({
      id: 'activity-goal',
      tone: 'good',
      title: 'Weekly activity goal reached',
      text: `${totals.activeMinutes} active minutes against your goal of ${goal}.`,
    });
  } else if (totals.sessions > 0) {
    const left = goal - totals.activeMinutes;
    const daysLeft = Math.max(0, 7 - elapsed);
    out.push({
      id: 'activity-progress',
      tone: 'info',
      title: `${left} active minutes to your weekly goal`,
      text:
        daysLeft > 0
          ? `About ${Math.ceil(left / daysLeft)} minutes a day for the ${daysLeft} day${daysLeft === 1 ? '' : 's'} left would get there. Vigorous minutes count twice.`
          : 'Moderate or vigorous minutes count toward it; vigorous ones count twice.',
    });
  } else if (elapsed >= 3) {
    out.push({
      id: 'activity-none',
      tone: 'watch',
      title: 'No exercise logged this week',
      text: 'Even a brisk 10-minute walk counts. Common guidance for adults is about 150 minutes of moderate activity a week.',
    });
  }

  // Sleep
  if (totals.nightsLogged >= 3 && totals.avgSleepMinutes !== null) {
    const target = goals.sleepMinutes ?? 7 * 60;
    if (totals.avgSleepMinutes < target - 30) {
      out.push({
        id: 'sleep-short',
        tone: 'watch',
        title: `Averaging ${hours(totals.avgSleepMinutes)} of sleep`,
        text: `That's under ${goals.sleepMinutes ? 'your goal' : 'the 7 hours most adults need'} of ${hours(target)}. A steady bedtime usually helps more than catching up at the weekend.`,
      });
    } else {
      out.push({
        id: 'sleep-ok',
        tone: 'good',
        title: `Averaging ${hours(totals.avgSleepMinutes)} of sleep`,
        text: goals.sleepMinutes
          ? `${totals.nightsOnSleepGoal} of ${totals.nightsLogged} nights logged were close to your goal.`
          : 'Within the 7 to 9 hours suggested for most adults.',
      });
    }
  }

  // Water
  if (goals.waterMl && elapsed > 0) {
    const counted = days.slice(0, elapsed);
    const short = counted.filter((d) => d.waterMl < goals.waterMl!).length;
    if (short === 0) {
      out.push({
        id: 'water-ok',
        tone: 'good',
        title: 'Water target met every day so far',
        text: `${(totals.waterMl / 1000).toFixed(1)} L this week.`,
      });
    } else if (short >= Math.ceil(counted.length / 2)) {
      out.push({
        id: 'water-short',
        tone: 'watch',
        title: `Under your water target on ${short} of ${counted.length} days`,
        text: 'Keeping a bottle in sight, or a glass with each meal, makes it easier to reach.',
      });
    }
  }

  // Sleep and mood together, only when there are enough pairs to say anything
  const pairs = days.filter((d) => d.sleepMinutes !== null && d.mood !== null);
  if (pairs.length >= 4) {
    const rested = pairs.filter((d) => d.sleepMinutes! >= 7 * 60).map((d) => d.mood!);
    const short = pairs.filter((d) => d.sleepMinutes! < 7 * 60).map((d) => d.mood!);
    const a = avg(rested);
    const b = avg(short);
    if (a !== null && b !== null && a - b >= 0.8) {
      out.push({
        id: 'sleep-mood',
        tone: 'info',
        title: 'Your mood was better after longer nights',
        text: `On days after 7 or more hours of sleep your mood averaged ${a} out of 5, against ${b} after shorter nights.`,
      });
    }
  }

  // Stress
  const stressful = days.filter((d) => d.stress !== null && d.stress >= 4).length;
  if (stressful >= 3) {
    out.push({
      id: 'stress',
      tone: 'watch',
      title: `High stress on ${stressful} days`,
      text: 'Short breaks, a walk outside or talking it through with someone you trust can help. If it keeps up, consider talking to a professional.',
    });
  } else if (totals.checkins >= 3 && totals.avgMood !== null && totals.avgMood >= 4) {
    out.push({
      id: 'mood-good',
      tone: 'good',
      title: 'A good week for mood',
      text: `Your check-ins averaged ${totals.avgMood} out of 5.`,
    });
  }
  return out;
}

// ── Shared expenses ─────────────────────────────────────────────────────────

export const SPLIT_KINDS = ['EQUAL', 'PERCENT', 'EXACT', 'PAYER_ONLY', 'OTHER_ONLY'] as const;
export type SplitKind = (typeof SPLIT_KINDS)[number];
export const SPLIT_LABELS: Record<SplitKind, string> = {
  EQUAL: 'Split equally',
  PERCENT: 'By percentage',
  EXACT: 'Exact amounts',
  PAYER_ONLY: 'Only for whoever paid',
  OTHER_ONLY: 'Only for the other person',
};

/**
 * Each person's share of a shared expense, in centavos, and always adding up to the amount.
 * `payerShare` is for the person who paid. An odd centavo in an equal split goes to the payer,
 * so the other person never owes more than half.
 */
export function splitShares(
  amount: Centavos,
  split: SplitKind,
  opts: { payerPercent?: number | null; payerShare?: Centavos | null } = {},
): { payer: Centavos; other: Centavos } {
  let payer: Centavos;
  switch (split) {
    case 'EQUAL':
      payer = amount - Math.floor(amount / 2);
      break;
    case 'PERCENT': {
      const pct = opts.payerPercent ?? 50;
      if (!Number.isInteger(pct) || pct < 0 || pct > 100) throw new RangeError('percent');
      payer = Math.round((amount * pct) / 100);
      break;
    }
    case 'EXACT': {
      const share = opts.payerShare ?? 0;
      if (!Number.isInteger(share) || share < 0 || share > amount) throw new RangeError('share');
      payer = share;
      break;
    }
    case 'PAYER_ONLY':
      payer = amount;
      break;
    case 'OTHER_ONLY':
      payer = 0;
      break;
  }
  return { payer, other: amount - payer };
}

/**
 * What the two people owe each other. Positive: the other person owes the viewer.
 * Each expense makes the person who didn't pay owe their share; a settlement is a payment
 * from one to the other.
 */
export function sharedBalance(
  viewerId: string,
  expenses: ReadonlyArray<{ paidById: string; shares: Record<string, Centavos> }>,
  settlements: ReadonlyArray<{ fromId: string; amount: Centavos }>,
): Centavos {
  let net = 0;
  for (const e of expenses) {
    for (const [userId, share] of Object.entries(e.shares)) {
      if (userId === e.paidById) continue;
      // The non-payer owes the payer their share.
      if (e.paidById === viewerId) net += share;
      else if (userId === viewerId) net -= share;
    }
  }
  for (const s of settlements) net += s.fromId === viewerId ? s.amount : -s.amount;
  return net;
}

export interface SharedPersonDTO {
  id: string;
  displayName: string;
  isMe: boolean;
}

export interface SharedExpenseDTO {
  id: string;
  date: string;
  description: string;
  category: string;
  categoryName: string;
  amount: string;
  split: SplitKind;
  /** The payer's percentage, for PERCENT splits */
  payerPercent: number | null;
  paidBy: SharedPersonDTO;
  createdBy: SharedPersonDTO;
  myShare: string;
  theirShare: string;
  /** What this expense moves between you: positive when they owe you for it. */
  effect: string;
  /** The viewer has added their share to their own expenses. */
  inMyBooks: boolean;
  /** The other person has added theirs (only whether, never their record). */
  inTheirBooks: boolean;
  notes: string | null;
  createdAt: string;
}

export interface SettlementDTO {
  id: string;
  date: string;
  amount: string;
  from: SharedPersonDTO;
  to: SharedPersonDTO;
  note: string | null;
  createdBy: SharedPersonDTO;
  createdAt: string;
}

export interface SharedExpensesResponse {
  /** False without a partner: there's nobody to share with. */
  connected: boolean;
  me: SharedPersonDTO | null;
  other: SharedPersonDTO | null;
  /** Positive: the other person owes you. */
  balance: string;
  balanceText: string;
  /** A partner without "Shared expenses" can see the ledger but not add to it. */
  mayEdit: boolean;
  month: string;
  items: SharedExpenseDTO[];
  settlements: SettlementDTO[];
  monthTotals: { total: string; mine: string; theirs: string };
  byCategory: Array<{ category: string; name: string; amount: string }>;
}

// ── Shared meals ────────────────────────────────────────────────────────────

/** Who a planned meal is for, in a shared workspace. */
export const MEAL_FOR = ['OWNER', 'PARTNER', 'BOTH'] as const;
export type MealFor = (typeof MEAL_FOR)[number];

export interface MealEaterDTO {
  id: string;
  displayName: string;
  isMe: boolean;
  /** Each person's planned share of the servings */
  plannedServings: string;
  /** Marked as eaten by this person */
  eaten: boolean;
  /** Their own nutrition entry was made (true/false only: the entry is theirs). */
  logged: boolean;
}

export interface MyPlannedNutrition {
  /** The viewer's own targets, never the other person's */
  targets: NutritionTargetsDTO;
  days: Array<{
    date: string;
    nutrition: NutritionDTO;
    /** The viewer's planned meals with no nutrition numbers (not counted) */
    unknownMeals: number;
  }>;
}

/** How a logged food's numbers were obtained, for the label next to it. */
export type NutritionOrigin = NutritionSource | 'CORRECTED';
export const NUTRITION_ORIGIN_LABELS: Record<NutritionOrigin, string> = {
  LABEL: 'From the label',
  ESTIMATE: 'Estimate',
  CORRECTED: 'Corrected by you',
};
