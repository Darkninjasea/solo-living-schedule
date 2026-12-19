/**
 * V2 Phase 3: personal achievements and shared challenges. Achievements reward consistency and
 * finished things; like streaks, they never claim anything about health.
 */
import type { PersonRef } from './api-types.js';

export interface AchievementDefinition {
  code: string;
  title: string;
  description: string;
  /** What is counted, and how much of it earns the achievement */
  metric:
    | 'checkins'
    | 'best-streak'
    | 'goals-reached'
    | 'tasks-done'
    | 'pages-read'
    | 'study-minutes'
    | 'challenges-finished';
  target: number;
  unit: string;
}

export const ACHIEVEMENTS: readonly AchievementDefinition[] = [
  {
    code: 'first-checkin',
    title: 'First step',
    description: 'Checked off a habit for the first time.',
    metric: 'checkins',
    target: 1,
    unit: 'check-in',
  },
  {
    code: 'streak-7',
    title: 'One week strong',
    description: 'Kept a habit going 7 days in a row.',
    metric: 'best-streak',
    target: 7,
    unit: 'days',
  },
  {
    code: 'streak-30',
    title: 'Thirty days',
    description: 'Kept a habit going 30 days in a row.',
    metric: 'best-streak',
    target: 30,
    unit: 'days',
  },
  {
    code: 'streak-100',
    title: 'Hundred club',
    description: 'Kept a habit going 100 days in a row.',
    metric: 'best-streak',
    target: 100,
    unit: 'days',
  },
  {
    code: 'checkins-100',
    title: 'Hundred check-ins',
    description: 'Checked off habits on 100 days.',
    metric: 'checkins',
    target: 100,
    unit: 'check-ins',
  },
  {
    code: 'goal-reached',
    title: 'Goal reached',
    description: 'Reached one of your goals.',
    metric: 'goals-reached',
    target: 1,
    unit: 'goal',
  },
  {
    code: 'tasks-50',
    title: 'Getting things done',
    description: 'Completed 50 tasks.',
    metric: 'tasks-done',
    target: 50,
    unit: 'tasks',
  },
  {
    code: 'reader-500',
    title: 'Bookworm',
    description: 'Read 500 pages (a reading habit counted in pages).',
    metric: 'pages-read',
    target: 500,
    unit: 'pages',
  },
  {
    code: 'study-1000',
    title: 'Scholar',
    description: 'Studied for 1,000 minutes (a study habit counted in minutes).',
    metric: 'study-minutes',
    target: 1000,
    unit: 'minutes',
  },
  {
    code: 'challenge-done',
    title: 'Challenge complete',
    description: 'Did every day of a shared challenge.',
    metric: 'challenges-finished',
    target: 1,
    unit: 'challenge',
  },
];

export interface AchievementDTO {
  code: string;
  title: string;
  description: string;
  earnedAt: string | null;
  /** Progress towards it (capped at the target) */
  current: number;
  target: number;
  unit: string;
}

export interface AchievementsResponse {
  items: AchievementDTO[];
  earned: number;
}

// ── Shared challenges ────────────────────────────────────────────────────────

export const CHALLENGE_MIN_DAYS = 3;
export const CHALLENGE_MAX_DAYS = 90;

/** The specification's examples, ready to start. */
export const CHALLENGE_TEMPLATES: ReadonlyArray<{
  title: string;
  area: string;
  days: number;
  unit: string | null;
  dailyTarget: string | null;
}> = [
  {
    title: 'Seven-day exercise challenge',
    area: 'exercise',
    days: 7,
    unit: 'minutes',
    dailyTarget: '20',
  },
  {
    title: 'Read for 30 minutes daily',
    area: 'reading',
    days: 14,
    unit: 'minutes',
    dailyTarget: '30',
  },
  { title: 'Sleep before 11 PM', area: 'sleep', days: 7, unit: null, dailyTarget: null },
  { title: 'Drink enough water', area: 'nutrition', days: 7, unit: 'glasses', dailyTarget: '8' },
  {
    title: 'Complete daily study sessions',
    area: 'study',
    days: 14,
    unit: 'sessions',
    dailyTarget: '1',
  },
];

export type ChallengeStatus = 'UPCOMING' | 'ACTIVE' | 'FINISHED';

export interface ChallengeParticipantDTO {
  person: PersonRef & { avatarUrl: string | null };
  daysDone: number;
  /** Consecutive days done up to today (or the last day) */
  streak: number;
  percent: number;
  todayDone: boolean;
  todayAmount: string | null;
  /** Every day of the challenge done */
  completed: boolean;
}

export interface ChallengeDTO {
  id: string;
  title: string;
  area: string;
  areaName: string;
  unit: string | null;
  dailyTarget: string | null;
  startDate: string;
  endDate: string;
  days: number;
  status: ChallengeStatus;
  /** 1-based day of the challenge today, while it's running */
  dayNumber: number | null;
  createdBy: PersonRef | null;
  participants: ChallengeParticipantDTO[];
  createdAt: string;
}

export interface ChallengesResponse {
  connected: boolean;
  items: ChallengeDTO[];
}
