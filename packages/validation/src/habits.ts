import { z } from 'zod';
import {
  CHECKIN_STATUSES,
  GOAL_PERIODS,
  HABIT_AREA_SLUGS,
  HABIT_TARGETS,
  HABIT_UNITS,
  isQuantityString,
  parseQuantity,
  formatQuantity,
  CHALLENGE_MAX_DAYS,
  CHALLENGE_MIN_DAYS,
} from '@sls/shared';
import { localDateSchema, localTimeSchema } from './scheduling.js';

const nullableText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional();

const name = (label: string, max: number) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const habitFields = {
  name: name('Habit', 80),
  area: z.enum(HABIT_AREA_SLUGS, { message: 'Choose an area' }),
  target: z.enum(HABIT_TARGETS, { message: 'Choose daily or weekly' }),
  timesPerWeek: z.number().int().min(1, '1 to 7 times').max(7, '1 to 7 times'),
  restWeekdays: z.array(z.number().int().min(0).max(6)).max(6, 'Keep at least one day'),
  startDate: localDateSchema,
  routineId: z.uuid({ message: 'Choose a routine' }).nullable(),
  notes: nullableText(300, 'Notes'),
  /** V2: a measured habit, with a target per day, and a reminder time */
  unit: z.enum(HABIT_UNITS, { message: 'Choose a unit' }).nullable(),
  dailyTarget: z
    .string()
    .trim()
    .refine(isQuantityString, { message: 'Use a number like 30 or 2.5', abort: true })
    .refine((v) => parseQuantity(v) > 0, { message: 'Must be more than zero', abort: true })
    .refine((v) => parseQuantity(v) <= 100_000_000, { message: 'Too large', abort: true })
    .transform((v) => formatQuantity(parseQuantity(v)))
    .nullable(),
  reminderTime: localTimeSchema.nullable(),
};

const targetNeedsUnit = (h: { unit?: string | null; dailyTarget?: string | null }) =>
  !(h.dailyTarget && !h.unit);

export const habitInputSchema = z
  .object({
    ...habitFields,
    timesPerWeek: habitFields.timesPerWeek.default(7),
    restWeekdays: habitFields.restWeekdays.default([]),
    routineId: habitFields.routineId.default(null),
    unit: habitFields.unit.default(null),
    dailyTarget: habitFields.dailyTarget.default(null),
    reminderTime: habitFields.reminderTime.default(null),
  })
  .strict()
  .refine(targetNeedsUnit, { path: ['dailyTarget'], message: 'Choose a unit for the target' });
export type HabitInput = z.infer<typeof habitInputSchema>;

export const habitPatchSchema = z
  .object({
    name: habitFields.name.optional(),
    area: habitFields.area.optional(),
    target: habitFields.target.optional(),
    timesPerWeek: habitFields.timesPerWeek.optional(),
    restWeekdays: habitFields.restWeekdays.optional(),
    startDate: habitFields.startDate.optional(),
    routineId: habitFields.routineId.optional(),
    notes: habitFields.notes,
    unit: habitFields.unit.optional(),
    dailyTarget: habitFields.dailyTarget.optional(),
    reminderTime: habitFields.reminderTime.optional(),
    archived: z.boolean().optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type HabitPatchInput = z.infer<typeof habitPatchSchema>;

/**
 * Set a day's check-in; status null clears it. V2: or an amount, for measured habits: done when
 * it reaches the daily target (or any amount without a target), otherwise a partial day.
 */
export const habitCheckinSchema = z
  .object({
    date: localDateSchema,
    status: z.enum(CHECKIN_STATUSES).nullable().optional(),
    amount: z
      .string()
      .trim()
      .refine(isQuantityString, { message: 'Use a number like 30 or 2.5', abort: true })
      .refine((v) => parseQuantity(v) > 0, { message: 'Must be more than zero', abort: true })
      .refine((v) => parseQuantity(v) <= 100_000_000, { message: 'Too large', abort: true })
      .transform((v) => formatQuantity(parseQuantity(v)))
      .optional(),
  })
  .strict()
  .refine((c) => c.status !== undefined || c.amount !== undefined, {
    path: ['status'],
    message: 'Mark it done, a rest day, or enter an amount',
  });
export type HabitCheckinInput = z.infer<typeof habitCheckinSchema>;

export const habitCalendarQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month like 2026-12'),
});

/** Goal amounts: positive, up to 3 decimals ("5", "2.5", "0.125"). */
const goalAmountSchema = z
  .string({ message: 'Enter an amount' })
  .trim()
  .refine(isQuantityString, { message: 'Use a number like 5 or 2.5', abort: true })
  .refine((v) => parseQuantity(v) > 0, { message: 'Must be more than zero', abort: true })
  .refine((v) => parseQuantity(v) <= 1_000_000_000, { message: 'Too large', abort: true })
  .transform((v) => formatQuantity(parseQuantity(v)));

const goalFields = {
  title: name('Goal', 100),
  unit: name('Unit', 20),
  target: goalAmountSchema,
  period: z.enum(GOAL_PERIODS, { message: 'Choose total, daily or weekly' }),
  startDate: localDateSchema,
  deadline: localDateSchema.nullable(),
  habitId: z.uuid({ message: 'Choose a habit' }).nullable(),
  notes: nullableText(300, 'Notes'),
};

export const goalInputSchema = z
  .object({
    ...goalFields,
    deadline: goalFields.deadline.default(null),
    habitId: goalFields.habitId.default(null),
  })
  .strict()
  .refine((g) => !g.deadline || g.deadline >= g.startDate, {
    path: ['deadline'],
    message: 'The deadline is before the start',
  });
export type GoalInput = z.infer<typeof goalInputSchema>;

export const goalPatchSchema = z
  .object({
    title: goalFields.title.optional(),
    unit: goalFields.unit.optional(),
    target: goalFields.target.optional(),
    period: goalFields.period.optional(),
    startDate: goalFields.startDate.optional(),
    deadline: goalFields.deadline.optional(),
    habitId: goalFields.habitId.optional(),
    notes: goalFields.notes,
    archived: z.boolean().optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type GoalPatchInput = z.infer<typeof goalPatchSchema>;

export const goalEntryInputSchema = z
  .object({ date: localDateSchema, amount: goalAmountSchema, note: nullableText(200, 'Note') })
  .strict();
export type GoalEntryInput = z.infer<typeof goalEntryInputSchema>;

// ── V2: shared challenges ────────────────────────────────────────────────────

export const challengeInputSchema = z
  .object({
    title: name('Challenge', 80),
    area: z.enum(HABIT_AREA_SLUGS, { message: 'Choose an area' }),
    days: z
      .number()
      .int()
      .min(CHALLENGE_MIN_DAYS, `At least ${CHALLENGE_MIN_DAYS} days`)
      .max(CHALLENGE_MAX_DAYS, `At most ${CHALLENGE_MAX_DAYS} days`),
    startDate: localDateSchema,
    unit: z.enum(HABIT_UNITS, { message: 'Choose a unit' }).nullable().default(null),
    dailyTarget: z
      .string()
      .trim()
      .refine(isQuantityString, { message: 'Use a number like 30 or 2.5', abort: true })
      .refine((v) => parseQuantity(v) > 0, { message: 'Must be more than zero', abort: true })
      .transform((v) => formatQuantity(parseQuantity(v)))
      .nullable()
      .default(null),
  })
  .strict()
  .refine((c) => !(c.dailyTarget && !c.unit), {
    path: ['dailyTarget'],
    message: 'Choose a unit for the target',
  });
export type ChallengeInput = z.infer<typeof challengeInputSchema>;

/** One person's day of a challenge: done or not, or an amount for measured ones. */
export const challengeCheckinSchema = z
  .object({
    date: localDateSchema,
    done: z.boolean(),
    amount: z
      .string()
      .trim()
      .refine(isQuantityString, { message: 'Use a number like 30 or 2.5', abort: true })
      .refine((v) => parseQuantity(v) > 0, { message: 'Must be more than zero', abort: true })
      .transform((v) => formatQuantity(parseQuantity(v)))
      .nullable()
      .optional(),
  })
  .strict();
export type ChallengeCheckinInput = z.infer<typeof challengeCheckinSchema>;
