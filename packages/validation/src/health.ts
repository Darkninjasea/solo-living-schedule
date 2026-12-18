import { z } from 'zod';
import {
  CARE_LEVELS,
  DURATION_UNITS,
  HEALTH_CONSENT_KINDS,
  HEALTH_RECORD_KINDS,
  READING_LIMITS,
  READING_TYPES,
  SEVERITIES,
} from '@sls/shared';
import { localDateSchema, localTimeSchema } from './scheduling.js';

const text = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);
const name = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(120, `${label} must be at most 120 characters`);
const severity = z
  .enum(SEVERITIES)
  .nullable()
  .optional()
  .transform((v) => v ?? null);

export const healthConditionSchema = z
  .object({
    name: name('Condition'),
    since: text(60, 'Since'),
    active: z.boolean().default(true),
    notes: text(1000, 'Notes'),
  })
  .strict();
export type HealthConditionInput = z.infer<typeof healthConditionSchema>;

export const healthAllergySchema = z
  .object({
    name: name('Allergy'),
    reaction: text(200, 'Reaction'),
    severity,
    notes: text(1000, 'Notes'),
  })
  .strict();
export type HealthAllergyInput = z.infer<typeof healthAllergySchema>;

export const healthMedicationSchema = z
  .object({
    name: name('Medication'),
    dose: text(120, 'Dose'),
    schedule: text(120, 'When you take it'),
    prescribedBy: text(120, 'Prescribed by'),
    active: z.boolean().default(true),
    notes: text(1000, 'Notes'),
  })
  .strict();
export type HealthMedicationInput = z.infer<typeof healthMedicationSchema>;

/** "37.5", "120": a number with at most one decimal, normalised. */
const reading = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d)?$/, 'Enter a number with at most one decimal, like 37.5');

export const healthReadingSchema = z
  .object({
    type: z.enum(READING_TYPES),
    value: reading,
    value2: reading
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    date: localDateSchema,
    time: localTimeSchema,
    notes: text(500, 'Notes'),
  })
  .strict()
  .superRefine((r, ctx) => {
    const lim = READING_LIMITS[r.type];
    const v = Number(r.value);
    if (v < lim.min || v > lim.max) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: `That looks like a typing mistake: enter ${lim.min} to ${lim.max}`,
      });
    }
    if (r.type === 'BLOOD_PRESSURE') {
      if (r.value2 === null) {
        ctx.addIssue({ code: 'custom', path: ['value2'], message: 'Enter the lower number too' });
        return;
      }
      const v2 = Number(r.value2);
      if (v2 < lim.min2! || v2 > lim.max2!) {
        ctx.addIssue({
          code: 'custom',
          path: ['value2'],
          message: `That looks like a typing mistake: enter ${lim.min2} to ${lim.max2}`,
        });
      } else if (v2 >= v) {
        ctx.addIssue({
          code: 'custom',
          path: ['value2'],
          message: 'The lower number must be lower than the upper one',
        });
      }
    } else if (r.value2 !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['value2'],
        message: 'Only blood pressure has a second number',
      });
    }
  })
  .transform((r) => ({
    ...r,
    value: String(Number(r.value)),
    value2: r.value2 === null ? null : String(Number(r.value2)),
  }));
export type HealthReadingInput = z.infer<typeof healthReadingSchema>;

export const healthSymptomSchema = z
  .object({
    name: name('Symptom'),
    startedOn: localDateSchema,
    endedOn: localDateSchema
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    severity,
    notes: text(1000, 'Notes'),
  })
  .strict()
  .refine((s) => s.endedOn === null || s.endedOn >= s.startedOn, {
    path: ['endedOn'],
    message: 'It must end on or after the day it started',
    abort: true,
  });
export type HealthSymptomInput = z.infer<typeof healthSymptomSchema>;

export const healthAppointmentSchema = z
  .object({
    title: name('What the appointment is'),
    date: localDateSchema,
    time: localTimeSchema,
    provider: text(120, 'Doctor or clinic'),
    location: text(200, 'Place'),
    reason: text(500, 'Reason'),
    remindMinutesBefore: z
      .number()
      .int()
      .min(0)
      .max(10080, 'At most a week before')
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    notes: text(1000, 'Notes'),
  })
  .strict();
export type HealthAppointmentInput = z.infer<typeof healthAppointmentSchema>;

export const HEALTH_RECORD_SCHEMAS = {
  conditions: healthConditionSchema,
  allergies: healthAllergySchema,
  medications: healthMedicationSchema,
  readings: healthReadingSchema,
  symptoms: healthSymptomSchema,
  appointments: healthAppointmentSchema,
} as const;
export interface HealthRecordInputMap {
  conditions: HealthConditionInput;
  allergies: HealthAllergyInput;
  medications: HealthMedicationInput;
  readings: HealthReadingInput;
  symptoms: HealthSymptomInput;
  appointments: HealthAppointmentInput;
}

export const healthKindParamSchema = z.object({ kind: z.enum(HEALTH_RECORD_KINDS) });

export const healthProfileSchema = z
  .object({
    history: text(4000, 'History'),
    wellnessGoals: text(2000, 'Wellness goals'),
    notes: text(4000, 'Notes'),
  })
  .strict();
export type HealthProfileInput = z.infer<typeof healthProfileSchema>;

export const healthConsentSchema = z
  .object({ kind: z.enum(HEALTH_CONSENT_KINDS), granted: z.boolean() })
  .strict();
export type HealthConsentInput = z.infer<typeof healthConsentSchema>;

const kindsList = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (!v) return [...HEALTH_RECORD_KINDS];
    const kinds = v.split(',').map((k) => k.trim());
    for (const k of kinds) {
      if (!(HEALTH_RECORD_KINDS as readonly string[]).includes(k)) {
        ctx.addIssue({ code: 'custom', message: `Unknown record type "${k}"` });
        return z.NEVER;
      }
    }
    return kinds as Array<(typeof HEALTH_RECORD_KINDS)[number]>;
  });

export const healthReportQuerySchema = z
  .object({ kinds: kindsList, from: localDateSchema, to: localDateSchema })
  .refine((q) => q.from <= q.to, {
    path: ['to'],
    message: 'The end is before the start',
    abort: true,
  });
export type HealthReportQuery = z.infer<typeof healthReportQuerySchema>;

export const healthSummaryQuerySchema = z
  .object({ from: localDateSchema, to: localDateSchema })
  .refine((q) => q.from <= q.to, {
    path: ['to'],
    message: 'The end is before the start',
    abort: true,
  });

const measurementValue = (min: number, max: number, label: string) =>
  z
    .number({ message: `${label} must be a number` })
    .int()
    .min(min, `${label}: enter ${min} to ${max}`)
    .max(max, `${label}: enter ${min} to ${max}`)
    .nullable()
    .optional()
    .transform((v) => v ?? null);

export const healthCheckInputSchema = z
  .object({
    symptom: z
      .string()
      .trim()
      .min(2, 'Describe what is wrong')
      .max(1000, 'At most 1000 characters'),
    duration: z
      .object({ amount: z.number().int().min(1).max(999), unit: z.enum(DURATION_UNITS) })
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    severity,
    accompanying: text(1000, 'Other symptoms'),
    measurements: z
      .object({
        temperature: reading
          .nullable()
          .optional()
          .transform((v) => v ?? null)
          .refine(
            (v) => v === null || (Number(v) >= 30 && Number(v) <= 45),
            'Temperature: enter 30 to 45',
          ),
        heartRate: measurementValue(20, 250, 'Heart rate'),
        systolic: measurementValue(50, 260, 'Upper number'),
        diastolic: measurementValue(30, 160, 'Lower number'),
      })
      .strict()
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    answers: z
      .array(
        z.object({
          question: z.string().trim().min(1).max(300),
          answer: z.string().trim().max(1000),
        }),
      )
      .max(12)
      .default([]),
    includeRecords: z.boolean().default(false),
  })
  .strict();

export const healthCheckSchema = z
  .object({
    conversationId: z
      .string()
      .uuid()
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    input: healthCheckInputSchema,
  })
  .strict();
export type HealthCheckRequest = z.infer<typeof healthCheckSchema>;

/** What an AI provider must return. Anything else is treated as a failed answer. */
export const healthAiResultSchema = z.object({
  summary: z.string().max(2000).default(''),
  followUpQuestions: z.array(z.string().max(300)).max(5).default([]),
  possibleCauses: z
    .array(z.object({ name: z.string().max(120), explanation: z.string().max(800) }))
    .max(6)
    .default([]),
  warningSigns: z.array(z.string().max(300)).max(10).default([]),
  careLevel: z.enum(CARE_LEVELS),
  careAdvice: z.string().max(1000).default(''),
  selfCare: z.array(z.string().max(300)).max(8).default([]),
  appointmentSummary: z.string().max(2000).default(''),
  uncertainty: z.string().max(1000).default(''),
});
export type HealthAiResult = z.infer<typeof healthAiResultSchema>;
