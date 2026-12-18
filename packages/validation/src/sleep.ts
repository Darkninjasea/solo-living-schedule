import { z } from 'zod';
import { ROOM_CONDITIONS } from '@sls/shared';
import { localDateSchema, localTimeSchema } from './scheduling.js';

const count = (max: number, label: string) =>
  z
    .number({ message: `${label} must be a number` })
    .int(`${label} must be a whole number`)
    .min(0, `${label} can't be negative`)
    .max(max, `${label} must be at most ${max}`)
    .nullable()
    .optional();
const rating = (label: string) =>
  z.number().int().min(1, `${label} is 1 to 5`).max(5, `${label} is 1 to 5`).nullable().optional();

export const sleepFactorsSchema = z
  .object({
    caffeineCups: count(20, 'Caffeine'),
    exerciseMinutes: count(600, 'Exercise'),
    stress: rating('Stress'),
    screenMinutes: count(720, 'Screen time'),
    lateMeal: z.boolean().nullable().optional(),
    room: z.array(z.enum(ROOM_CONDITIONS)).max(5).nullable().optional(),
    alcoholDrinks: count(30, 'Alcohol'),
  })
  .strict();
export type SleepFactorsInput = z.infer<typeof sleepFactorsSchema>;

const sleepFields = {
  date: localDateSchema,
  bedtime: localTimeSchema,
  asleepTime: localTimeSchema.nullable().optional(),
  wakeTime: localTimeSchema,
  awakenings: count(50, 'Awakenings'),
  awakeMinutes: count(720, 'Minutes awake'),
  napMinutes: count(600, 'Nap'),
  quality: rating('Sleep quality'),
  energy: rating('Morning energy'),
  notes: z
    .string()
    .trim()
    .max(1000, 'Notes must be at most 1000 characters')
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
  factors: sleepFactorsSchema.optional(),
};

export const sleepLogInputSchema = z.object(sleepFields).strict();
export type SleepLogInput = z.infer<typeof sleepLogInputSchema>;

export const sleepLogPatchSchema = z
  .object({
    date: sleepFields.date.optional(),
    bedtime: sleepFields.bedtime.optional(),
    asleepTime: sleepFields.asleepTime,
    wakeTime: sleepFields.wakeTime.optional(),
    awakenings: sleepFields.awakenings,
    awakeMinutes: sleepFields.awakeMinutes,
    napMinutes: sleepFields.napMinutes,
    quality: sleepFields.quality,
    energy: sleepFields.energy,
    notes: sleepFields.notes,
    factors: sleepFields.factors,
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type SleepLogPatchInput = z.infer<typeof sleepLogPatchSchema>;

export const sleepLogListQuerySchema = z.object({
  from: localDateSchema.optional(),
  to: localDateSchema.optional(),
});
export type SleepLogListQuery = z.infer<typeof sleepLogListQuerySchema>;

export const sleepGoalSchema = z
  .object({
    bedtime: localTimeSchema.nullable(),
    wakeTime: localTimeSchema.nullable(),
    durationMinutes: z
      .number()
      .int()
      .min(60, 'At least 1 hour')
      .max(960, 'At most 16 hours')
      .nullable(),
    windDownRoutineId: z.uuid().nullable(),
    wakeRoutineId: z.uuid().nullable(),
  })
  .partial()
  .strict();
export type SleepGoalInput = z.infer<typeof sleepGoalSchema>;

export const sleepReminderInputSchema = z
  .object({
    kind: z.enum(['BEDTIME', 'WIND_DOWN', 'WAKE_UP'], { message: 'Choose a reminder type' }),
    time: localTimeSchema,
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    enabled: z.boolean().default(true),
  })
  .strict();
export type SleepReminderInput = z.infer<typeof sleepReminderInputSchema>;

export const sleepReminderPatchSchema = z
  .object({
    time: localTimeSchema.optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    enabled: z.boolean().optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type SleepReminderPatchInput = z.infer<typeof sleepReminderPatchSchema>;

export const sleepImportSchema = z
  .object({
    sourceName: z.string().trim().min(1, 'Say where the file came from').max(60),
    fileName: z.string().trim().min(1).max(200),
    content: z.string().min(1, 'The file is empty').max(1_000_000, 'The file is larger than 1 MB'),
  })
  .strict();
export type SleepImportInput = z.infer<typeof sleepImportSchema>;
