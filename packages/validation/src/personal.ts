import { z } from 'zod';
import {
  EXERCISE_ACTIVITY_SLUGS,
  EXERCISE_INTENSITIES,
  MAX_EXERCISE_MINUTES,
  SPLIT_KINDS,
  isCategoryFor,
} from '@sls/shared';
import { amountSchema, monthSchema } from './finance.js';
import { localDateSchema, localTimeSchema } from './scheduling.js';

const nullableText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional();

// ── Wellness ────────────────────────────────────────────────────────────────

export const exerciseInputSchema = z
  .object({
    date: localDateSchema,
    activity: z.enum(EXERCISE_ACTIVITY_SLUGS, { message: 'Choose an activity' }),
    name: nullableText(80, 'Name'),
    minutes: z
      .number({ message: 'Minutes must be a number' })
      .int('Whole minutes')
      .min(1, 'At least 1 minute')
      .max(MAX_EXERCISE_MINUTES, `At most ${MAX_EXERCISE_MINUTES} minutes`),
    intensity: z.enum(EXERCISE_INTENSITIES, { message: 'Choose how hard it was' }),
    notes: nullableText(300, 'Notes'),
  })
  .strict();
export type ExerciseInput = z.infer<typeof exerciseInputSchema>;

const scale = (label: string) =>
  z
    .number({ message: `Choose your ${label}` })
    .int()
    .min(1, `Choose your ${label}`)
    .max(5, `Choose your ${label}`);

export const checkinInputSchema = z
  .object({
    date: localDateSchema,
    mood: scale('mood'),
    energy: scale('energy'),
    stress: scale('stress level'),
    journal: nullableText(4000, 'Journal'),
  })
  .strict();
export type CheckinInput = z.infer<typeof checkinInputSchema>;

export const wellnessGoalsSchema = z
  .object({
    activeMinutesWeek: z
      .number({ message: 'Minutes must be a number' })
      .int('Whole minutes')
      .min(10, 'At least 10 minutes')
      .max(2000, 'At most 2,000 minutes'),
    activeDaysWeek: z.number().int().min(1).max(7).nullable().optional(),
    checkinReminder: localTimeSchema.nullable().optional(),
  })
  .strict();
export type WellnessGoalsInput = z.infer<typeof wellnessGoalsSchema>;

export const weekQuerySchema = z.object({ start: localDateSchema.optional() }).strict();

// ── Shared expenses ─────────────────────────────────────────────────────────

const sharedExpenseFields = {
  date: localDateSchema,
  description: z
    .string({ message: 'Description is required' })
    .trim()
    .min(1, 'Description is required')
    .max(120, 'Description must be at most 120 characters'),
  category: z.string({ message: 'Choose a category' }).min(1, 'Choose a category'),
  amount: amountSchema,
  /** From the person saving it: who paid */
  paidBy: z.enum(['ME', 'THEM'], { message: 'Choose who paid' }),
  split: z.enum(SPLIT_KINDS, { message: 'Choose how to split it' }),
  payerPercent: z.number().int().min(0).max(100).nullable().optional(),
  /** EXACT: the payer's share, in pesos */
  payerShare: amountSchema.nullable().optional(),
  notes: nullableText(300, 'Notes'),
  /** Also add my share to my own expenses */
  addToMyBooks: z.boolean().optional(),
};

const splitRules = <
  T extends { split?: string; payerPercent?: number | null; payerShare?: string | null },
>(
  s: T,
  ctx: z.RefinementCtx,
) => {
  if (s.split === 'PERCENT' && (s.payerPercent === null || s.payerPercent === undefined)) {
    ctx.addIssue({
      code: 'custom',
      path: ['payerPercent'],
      message: 'Enter the payer’s percentage',
    });
  }
  if (s.split === 'EXACT' && !s.payerShare) {
    ctx.addIssue({ code: 'custom', path: ['payerShare'], message: 'Enter the payer’s share' });
  }
};

export const sharedExpenseInputSchema = z
  .object(sharedExpenseFields)
  .strict()
  .superRefine((s, ctx) => {
    if (!isCategoryFor('EXPENSE', s.category)) {
      ctx.addIssue({ code: 'custom', path: ['category'], message: 'Choose an expense category' });
    }
    splitRules(s, ctx);
  });
export type SharedExpenseInput = z.infer<typeof sharedExpenseInputSchema>;

export const sharedExpensePatchSchema = z
  .object({
    date: sharedExpenseFields.date.optional(),
    description: sharedExpenseFields.description.optional(),
    category: sharedExpenseFields.category.optional(),
    amount: sharedExpenseFields.amount.optional(),
    paidBy: sharedExpenseFields.paidBy.optional(),
    split: sharedExpenseFields.split.optional(),
    payerPercent: sharedExpenseFields.payerPercent,
    payerShare: sharedExpenseFields.payerShare,
    notes: sharedExpenseFields.notes,
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update')
  .superRefine((s, ctx) => {
    if (s.category !== undefined && !isCategoryFor('EXPENSE', s.category)) {
      ctx.addIssue({ code: 'custom', path: ['category'], message: 'Choose an expense category' });
    }
    splitRules(s, ctx);
  });
export type SharedExpensePatchInput = z.infer<typeof sharedExpensePatchSchema>;

export const settlementInputSchema = z
  .object({
    /** From the person saving it */
    direction: z.enum(['I_PAID', 'THEY_PAID'], { message: 'Choose who paid whom' }),
    amount: amountSchema,
    date: localDateSchema,
    note: nullableText(200, 'Note'),
  })
  .strict();
export type SettlementInput = z.infer<typeof settlementInputSchema>;

export const sharedExpensesQuerySchema = z.object({ month: monthSchema.optional() }).strict();
