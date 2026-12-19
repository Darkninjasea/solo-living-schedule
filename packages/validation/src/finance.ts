import { z } from 'zod';
import {
  BILL_CATEGORY_SLUGS,
  BILL_FREQUENCIES,
  BUDGET_ALERT_LEVELS,
  EXPENSE_CATEGORY_SLUGS,
  MAX_ENTRY_CENTAVOS,
  diffDays,
  isCategoryFor,
  isLocalDate,
  isMoneyString,
  isMonth,
  parseMoney,
  toMoneyString,
} from '@sls/shared';
import { localDateSchema } from './scheduling.js';

/*
 * Amounts are decimal strings ("1,250.5" is accepted and normalised to "1250.50"), never JSON
 * numbers, so no value ever passes through floating point.
 */

function amount(label: string, { allowZero }: { allowZero: boolean }) {
  return z
    .string({ message: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .transform((v) => v.replace(/,/g, ''))
    .refine(isMoneyString, { message: 'Use an amount like 250 or 250.75', abort: true })
    .refine((v) => (allowZero ? parseMoney(v) >= 0 : parseMoney(v) > 0), {
      message: allowZero ? `${label} can't be negative` : `${label} must be more than zero`,
      abort: true,
    })
    .refine((v) => parseMoney(v) <= MAX_ENTRY_CENTAVOS, {
      message: `${label} is too large`,
      abort: true,
    })
    .transform((v) => (isMoneyString(v) ? toMoneyString(parseMoney(v)) : v));
}

export const amountSchema = amount('Amount', { allowZero: false });
export const optionalAmountSchema = (label: string) => amount(label, { allowZero: true });

const text = (min: number, max: number, label: string) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .min(min, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const nullableText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional();

export const monthSchema = z
  .string({ message: 'Month is required' })
  .refine(isMonth, 'Use a month like 2026-12');

// ── Transactions ────────────────────────────────────────────────────────────

const transactionFields = {
  type: z.enum(['INCOME', 'EXPENSE'], { message: 'Choose income or expense' }),
  amount: amountSchema,
  category: z.string({ message: 'Choose a category' }).min(1, 'Choose a category'),
  date: localDateSchema,
  description: text(1, 120, 'Description'),
  notes: nullableText(1000, 'Notes'),
  paymentMethodId: z.uuid({ message: 'Choose a payment method' }).nullable().optional(),
  visibility: z.enum(['PRIVATE', 'SHARED']).optional(),
};

export const transactionInputSchema = z
  .object(transactionFields)
  .strict()
  .refine((t) => isCategoryFor(t.type, t.category), {
    path: ['category'],
    message: 'Choose a category for this kind of entry',
  });
export type TransactionInput = z.infer<typeof transactionInputSchema>;

export const transactionPatchSchema = z
  .object({
    type: transactionFields.type.optional(),
    amount: amountSchema.optional(),
    category: transactionFields.category.optional(),
    date: localDateSchema.optional(),
    description: transactionFields.description.optional(),
    notes: transactionFields.notes,
    paymentMethodId: transactionFields.paymentMethodId,
    visibility: transactionFields.visibility,
  })
  .strict()
  .refine((t) => Object.keys(t).length > 0, 'Nothing to update');
export type TransactionPatchInput = z.infer<typeof transactionPatchSchema>;

const dateRange = <T extends z.ZodRawShape>(shape: T, maxDays: number) =>
  z
    .object(shape)
    .refine(
      (r: { from?: string; to?: string }) =>
        !r.from || !r.to || !isLocalDate(r.from) || !isLocalDate(r.to) || r.from <= r.to,
      { path: ['to'], message: 'The end date must be on or after the start date' },
    )
    .refine(
      (r: { from?: string; to?: string }) =>
        !r.from ||
        !r.to ||
        !isLocalDate(r.from) ||
        !isLocalDate(r.to) ||
        diffDays(r.from, r.to) <= maxDays,
      { path: ['to'], message: `Choose at most ${maxDays + 1} days` },
    );

export const transactionListQuerySchema = dateRange(
  {
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    type: z.enum(['INCOME', 'EXPENSE']).optional(),
    category: z.string().max(32).optional(),
    paymentMethodId: z.uuid().optional(),
    q: z.string().trim().max(80).optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  },
  3660,
);
export type TransactionListQuery = z.infer<typeof transactionListQuerySchema>;

export const transactionExportQuerySchema = dateRange(
  { from: localDateSchema, to: localDateSchema },
  365,
);

export const monthQuerySchema = z.object({ month: monthSchema.optional() });

// ── Budgets ─────────────────────────────────────────────────────────────────

export const budgetLineSchema = z
  .object({
    category: z.enum(EXPENSE_CATEGORY_SLUGS, { message: 'Choose a category' }),
    limit: amountSchema.nullable().optional(),
    reserved: z.boolean().default(false),
  })
  .strict()
  .refine((l) => !l.reserved || Boolean(l.limit), {
    path: ['limit'],
    message: 'Enter the amount to set aside',
  });

export const budgetInputSchema = z
  .object({
    month: monthSchema,
    plannedIncome: optionalAmountSchema('Planned income').nullable().optional(),
    plannedSavings: optionalAmountSchema('Planned savings').default('0.00'),
    alertLevels: z
      .array(z.union(BUDGET_ALERT_LEVELS.map((l) => z.literal(l))))
      .max(3)
      .default([...BUDGET_ALERT_LEVELS])
      .refine((a) => new Set(a).size === a.length, 'Each alert level once'),
    lines: z.array(budgetLineSchema).max(EXPENSE_CATEGORY_SLUGS.length).default([]),
  })
  .strict()
  .superRefine((b, ctx) => {
    const seen = new Set<string>();
    b.lines.forEach((line, index) => {
      if (seen.has(line.category)) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'category'],
          message: 'Each category once',
        });
      }
      seen.add(line.category);
    });
  });
export type BudgetInput = z.infer<typeof budgetInputSchema>;

// ── Bills ───────────────────────────────────────────────────────────────────

const billFields = {
  name: text(1, 80, 'Name'),
  category: z.enum(BILL_CATEGORY_SLUGS, { message: 'Choose a category' }),
  amount: amountSchema,
  frequency: z.enum(BILL_FREQUENCIES, { message: 'Choose how often it is due' }),
  firstDueDate: localDateSchema,
  endDate: localDateSchema.nullable().optional(),
  reminderDaysBefore: z.coerce
    .number()
    .int('Use whole days')
    .min(0, 'Use 0 to 30 days')
    .max(30, 'Use 0 to 30 days'),
  paymentMethodId: z.uuid().nullable().optional(),
  notes: nullableText(500, 'Notes'),
};

const endAfterStart = (b: { firstDueDate?: string; endDate?: string | null }) =>
  !b.endDate || !b.firstDueDate || b.endDate >= b.firstDueDate;

export const billInputSchema = z
  .object({ ...billFields, reminderDaysBefore: billFields.reminderDaysBefore.default(3) })
  .strict()
  .refine(endAfterStart, {
    path: ['endDate'],
    message: 'The end date must be after the first due date',
  })
  .refine((b) => b.frequency !== 'ONE_TIME' || !b.endDate, {
    path: ['endDate'],
    message: 'A one-time bill has no end date',
  });
export type BillInput = z.infer<typeof billInputSchema>;

export const billPatchSchema = z
  .object({
    name: billFields.name.optional(),
    category: billFields.category.optional(),
    amount: amountSchema.optional(),
    frequency: billFields.frequency.optional(),
    firstDueDate: localDateSchema.optional(),
    endDate: billFields.endDate,
    reminderDaysBefore: billFields.reminderDaysBefore.optional(),
    paymentMethodId: billFields.paymentMethodId,
    notes: billFields.notes,
    active: z.boolean().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update');
export type BillPatchInput = z.infer<typeof billPatchSchema>;

export const billPaySchema = z
  .object({
    dueDate: localDateSchema.optional(),
    amount: amountSchema.optional(),
    paidOn: localDateSchema.optional(),
    paymentMethodId: z.uuid().nullable().optional(),
    note: nullableText(200, 'Note'),
  })
  .strict();
export type BillPayInput = z.infer<typeof billPaySchema>;

export const billListQuerySchema = z.object({
  status: z.enum(['active', 'archived', 'all']).default('active'),
});

export const billPaymentParamsSchema = z.object({
  id: z.uuid({ message: 'Invalid id' }),
  paymentId: z.uuid({ message: 'Invalid id' }),
});

// ── Savings ─────────────────────────────────────────────────────────────────

const goalFields = {
  name: text(1, 80, 'Name'),
  targetAmount: amountSchema.nullable().optional(),
  targetDate: localDateSchema.nullable().optional(),
  isEmergencyFund: z.boolean(),
};

export const savingsGoalInputSchema = z
  .object({ ...goalFields, isEmergencyFund: goalFields.isEmergencyFund.default(false) })
  .strict();
export type SavingsGoalInput = z.infer<typeof savingsGoalInputSchema>;

export const savingsGoalPatchSchema = z
  .object({
    name: goalFields.name.optional(),
    targetAmount: goalFields.targetAmount,
    targetDate: goalFields.targetDate,
    isEmergencyFund: goalFields.isEmergencyFund.optional(),
    archived: z.boolean().optional(),
  })
  .strict()
  .refine((g) => Object.keys(g).length > 0, 'Nothing to update');
export type SavingsGoalPatchInput = z.infer<typeof savingsGoalPatchSchema>;

export const savingsEntryInputSchema = z
  .object({
    goalId: z.uuid({ message: 'Choose a goal' }),
    type: z.enum(['CONTRIBUTION', 'WITHDRAWAL'], { message: 'Choose add or withdraw' }),
    amount: amountSchema,
    date: localDateSchema,
    note: nullableText(200, 'Note'),
  })
  .strict();
export type SavingsEntryInput = z.infer<typeof savingsEntryInputSchema>;

export const savingsGoalListQuerySchema = z.object({
  archived: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});
