import { z } from 'zod';
import {
  CHECKIN_STATUSES,
  GOAL_PERIODS,
  HABIT_AREA_SLUGS,
  HABIT_TARGETS,
  isQuantityString,
  parseQuantity,
  formatQuantity,
} from '@sls/shared';
import { localDateSchema } from './scheduling.js';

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
};

export const habitInputSchema = z
  .object({
    ...habitFields,
    timesPerWeek: habitFields.timesPerWeek.default(7),
    restWeekdays: habitFields.restWeekdays.default([]),
    routineId: habitFields.routineId.default(null),
  })
  .strict();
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
    archived: z.boolean().optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type HabitPatchInput = z.infer<typeof habitPatchSchema>;

/** Set a day's check-in; status null clears it. */
export const habitCheckinSchema = z
  .object({ date: localDateSchema, status: z.enum(CHECKIN_STATUSES).nullable() })
  .strict();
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
