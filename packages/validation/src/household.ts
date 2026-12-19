import { z } from 'zod';
import {
  CHORE_ASSIGNMENTS,
  CHORE_CATEGORY_SLUGS,
  CHORE_FREQUENCIES,
  MEAL_PLAN_MAX_DAYS,
  diffDays,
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

const choreFields = {
  title: z
    .string({ message: 'Chore is required' })
    .trim()
    .min(1, 'Chore is required')
    .max(100, 'Chore must be at most 100 characters'),
  category: z.enum(CHORE_CATEGORY_SLUGS, { message: 'Choose a category' }),
  frequency: z.enum(CHORE_FREQUENCIES, { message: 'Choose how often' }),
  every: z.number().int().min(1, 'At least 1').max(12, 'At most 12'),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  dayOfMonth: z.number().int().min(1, 'Day 1 to 31').max(31, 'Day 1 to 31').nullable(),
  startDate: localDateSchema,
  reminderTime: localTimeSchema.nullable(),
  notes: nullableText(300, 'Notes'),
  /** V2: who does it in a shared household */
  assignment: z.enum(CHORE_ASSIGNMENTS, { message: 'Choose who does it' }),
};

const checkSchedule = <
  T extends { frequency?: string; weekdays?: number[]; dayOfMonth?: number | null },
>(
  c: T,
  ctx: z.RefinementCtx,
) => {
  if (c.frequency === 'WEEKLY' && c.weekdays && c.weekdays.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['weekdays'], message: 'Choose at least one day' });
  }
  if (c.frequency === 'MONTHLY' && c.dayOfMonth === null) {
    ctx.addIssue({ code: 'custom', path: ['dayOfMonth'], message: 'Choose a day of the month' });
  }
};

export const choreInputSchema = z
  .object({
    ...choreFields,
    every: choreFields.every.default(1),
    weekdays: choreFields.weekdays.default([]),
    dayOfMonth: choreFields.dayOfMonth.default(null),
    reminderTime: choreFields.reminderTime.default(null),
    assignment: choreFields.assignment.default('ANYONE'),
  })
  .strict()
  .superRefine(checkSchedule);
export type ChoreInput = z.infer<typeof choreInputSchema>;

/** Changing the schedule sends the whole schedule (frequency, every, weekdays, day, start). */
export const chorePatchSchema = z
  .object({
    title: choreFields.title.optional(),
    category: choreFields.category.optional(),
    frequency: choreFields.frequency.optional(),
    every: choreFields.every.optional(),
    weekdays: choreFields.weekdays.optional(),
    dayOfMonth: choreFields.dayOfMonth.optional(),
    startDate: choreFields.startDate.optional(),
    reminderTime: choreFields.reminderTime.optional(),
    notes: choreFields.notes,
    assignment: choreFields.assignment.optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update')
  .superRefine(checkSchedule);
export type ChorePatchInput = z.infer<typeof chorePatchSchema>;

export const choreAgendaQuerySchema = z
  .object({ from: localDateSchema, to: localDateSchema })
  .refine((q) => diffDays(q.from, q.to) >= 0, {
    path: ['to'],
    message: 'End before start',
    abort: true,
  })
  .refine((q) => diffDays(q.from, q.to) < MEAL_PLAN_MAX_DAYS, {
    path: ['to'],
    message: `At most ${MEAL_PLAN_MAX_DAYS} days at once`,
  });
export type ChoreAgendaQuery = z.infer<typeof choreAgendaQuerySchema>;

export const choreCompleteSchema = z
  .object({ date: localDateSchema, note: nullableText(200, 'Note') })
  .strict();
export type ChoreCompleteInput = z.infer<typeof choreCompleteSchema>;

export const choreDateParamsSchema = z.object({
  id: z.uuid({ message: 'Invalid id' }),
  date: localDateSchema,
});
