import { z } from 'zod';
import {
  REMINDER_OPTIONS,
  ROUTINE_PERIODS,
  SCHEDULE_KINDS,
  ACTIVITY_STATUSES,
  TASK_PRIORITIES,
  compareLocalDates,
  diffDays,
  isLocalDate,
  isLocalTime,
} from '@sls/shared';

export const localDateSchema = z
  .string({ message: 'Date is required' })
  .refine(isLocalDate, 'Use a valid date (YYYY-MM-DD)');

export const localTimeSchema = z
  .string({ message: 'Time is required' })
  .refine(isLocalTime, 'Use a valid time (HH:mm)');

const nullableText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional();

export const recurrenceSchema = z
  .object({
    frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']),
    interval: z.number().int().min(1, 'Repeat at least every 1').max(99, 'Repeat at most every 99'),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional().nullable(),
    until: localDateSchema.optional().nullable(),
    count: z.number().int().min(1).max(999).optional().nullable(),
  })
  .superRefine((rule, ctx) => {
    if (rule.until && rule.count) {
      ctx.addIssue({
        code: 'custom',
        path: ['count'],
        message: 'Choose an end date or a number of times, not both',
      });
    }
    if (rule.frequency !== 'WEEKLY' && rule.weekdays && rule.weekdays.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['weekdays'],
        message: 'Weekdays apply to weekly repeats only',
      });
    }
    if (rule.weekdays && new Set(rule.weekdays).size !== rule.weekdays.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['weekdays'],
        message: 'Each weekday can appear only once',
      });
    }
  });

export const routineStepInputSchema = z.object({
  id: z.uuid().optional(),
  title: z.string().trim().min(1, 'Step name is required').max(120, 'Use at most 120 characters'),
  durationMinutes: z.number().int().min(1).max(600).nullable().optional(),
});

/** Maximum length of a single (non-all-day) occurrence. */
export const MAX_EVENT_DAYS = 14;

/** Field rules without defaults, shared by create (which adds defaults) and patch (which must not). */
const scheduleFieldRules = {
  kind: z.enum(SCHEDULE_KINDS),
  routinePeriod: z.enum(ROUTINE_PERIODS).nullable().optional(),
  title: z.string().trim().min(1, 'Title is required').max(120, 'Use at most 120 characters'),
  description: nullableText(2000, 'Notes'),
  location: nullableText(160, 'Location'),
  categoryId: z.uuid().nullable().optional(),
  allDay: z.boolean(),
  startDate: localDateSchema,
  startTime: localTimeSchema.nullable().optional(),
  endDate: localDateSchema,
  endTime: localTimeSchema.nullable().optional(),
  recurrence: recurrenceSchema.nullable().optional(),
  reminderMinutes: z.number().int().min(0).max(10_080).nullable().optional(),
  steps: z.array(routineStepInputSchema).max(20, 'A routine can have at most 20 steps').optional(),
  priority: z.enum(TASK_PRIORITIES),
  /** Who it is for: the owner (null) or the partner. Checked against the workspace. */
  assigneeId: z.uuid().nullable().optional(),
  /** V2: PRIVATE hides it from the partner. Missing: the default for the person's role. */
  visibility: z.enum(['PRIVATE', 'SHARED']).nullable().optional(),
};

const scheduleFields = {
  ...scheduleFieldRules,
  kind: scheduleFieldRules.kind.default('EVENT'),
  allDay: scheduleFieldRules.allDay.default(false),
  priority: scheduleFieldRules.priority.default('MEDIUM'),
};

export const scheduleInputSchema = z
  .object({
    ...scheduleFields,
    /** Save even though the new time overlaps existing items. */
    confirmConflicts: z.boolean().optional(),
  })
  .superRefine((s, ctx) => {
    // Field-level issues are already reported; skip cross-field checks on invalid dates.
    if (!isLocalDate(s.startDate) || !isLocalDate(s.endDate)) return;
    if (!s.allDay) {
      if (!s.startTime)
        ctx.addIssue({ code: 'custom', path: ['startTime'], message: 'Start time is required' });
      if (!s.endTime)
        ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'End time is required' });
    }
    if (compareLocalDates(s.endDate, s.startDate) < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'End date must be on or after the start date',
      });
    } else if (
      !s.allDay &&
      s.startTime &&
      s.endTime &&
      s.endDate === s.startDate &&
      s.endTime <= s.startTime
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['endTime'],
        message: 'End time must be after the start time',
      });
    } else if (diffDays(s.startDate, s.endDate) > MAX_EVENT_DAYS) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: `An event can last at most ${MAX_EVENT_DAYS} days`,
      });
    }
    if (s.recurrence?.until && compareLocalDates(s.recurrence.until, s.startDate) < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['recurrence', 'until'],
        message: 'The repeat must end after it starts',
      });
    }
    if (s.kind === 'ROUTINE') {
      if (!s.routinePeriod) {
        ctx.addIssue({
          code: 'custom',
          path: ['routinePeriod'],
          message: 'Choose morning or evening',
        });
      }
      if (!s.recurrence) {
        ctx.addIssue({
          code: 'custom',
          path: ['recurrence'],
          message: 'A routine needs to repeat',
        });
      }
      if (s.allDay)
        ctx.addIssue({
          code: 'custom',
          path: ['allDay'],
          message: 'A routine needs a time of day',
        });
    } else {
      if (s.routinePeriod) {
        ctx.addIssue({
          code: 'custom',
          path: ['routinePeriod'],
          message: 'Only routines have a period',
        });
      }
      if (s.steps && s.steps.length > 0) {
        ctx.addIssue({ code: 'custom', path: ['steps'], message: 'Only routines have steps' });
      }
    }
  });

export type ScheduleInput = z.infer<typeof scheduleInputSchema>;

/** PATCH /schedules/:id — any subset; merged with the stored series and validated as a whole. */
export const schedulePatchSchema = z
  .object({
    kind: scheduleFieldRules.kind.optional(),
    routinePeriod: scheduleFieldRules.routinePeriod,
    title: scheduleFieldRules.title.optional(),
    description: scheduleFieldRules.description,
    location: scheduleFieldRules.location,
    categoryId: scheduleFieldRules.categoryId,
    allDay: scheduleFieldRules.allDay.optional(),
    startDate: scheduleFieldRules.startDate.optional(),
    startTime: scheduleFieldRules.startTime,
    endDate: scheduleFieldRules.endDate.optional(),
    endTime: scheduleFieldRules.endTime,
    recurrence: scheduleFieldRules.recurrence,
    reminderMinutes: scheduleFieldRules.reminderMinutes,
    steps: scheduleFieldRules.steps,
    priority: scheduleFieldRules.priority.optional(),
    assigneeId: scheduleFieldRules.assigneeId,
    visibility: scheduleFieldRules.visibility,
    confirmConflicts: z.boolean().optional(),
  })
  .strict();

export type SchedulePatchInput = z.infer<typeof schedulePatchSchema>;

export const moveOccurrenceSchema = z
  .object({
    startDate: localDateSchema,
    startTime: localTimeSchema.nullable().optional(),
    endDate: localDateSchema,
    endTime: localTimeSchema.nullable().optional(),
    confirmConflicts: z.boolean().optional(),
  })
  .refine((m) => compareLocalDates(m.endDate, m.startDate) >= 0, {
    path: ['endDate'],
    message: 'End date must be on or after the start date',
  });

export type MoveOccurrenceInput = z.infer<typeof moveOccurrenceSchema>;

export const MAX_RANGE_DAYS = 62;

export const occurrenceRangeSchema = z
  .object({ start: localDateSchema, end: localDateSchema })
  .refine(
    (r) => !isLocalDate(r.start) || !isLocalDate(r.end) || compareLocalDates(r.end, r.start) > 0,
    {
      path: ['end'],
      message: 'End must be after start',
    },
  )
  .refine(
    (r) =>
      !isLocalDate(r.start) || !isLocalDate(r.end) || diffDays(r.start, r.end) <= MAX_RANGE_DAYS,
    {
      path: ['end'],
      message: `Ask for at most ${MAX_RANGE_DAYS} days at a time`,
    },
  );

export const scheduleIdParamsSchema = z.object({ id: z.uuid({ message: 'Invalid id' }) });

export const occurrenceParamsSchema = z.object({
  id: z.uuid({ message: 'Invalid id' }),
  originalStart: z.coerce.number().int().min(0).max(8_640_000_000_000_000),
});

export const stepCompletionParamsSchema = z.object({
  id: z.uuid({ message: 'Invalid id' }),
  stepId: z.uuid({ message: 'Invalid step id' }),
  date: localDateSchema,
});

// ── Tasks ────────────────────────────────────────────────────────────────────

const taskFields = {
  title: z.string().trim().min(1, 'Title is required').max(200, 'Use at most 200 characters'),
  notes: nullableText(2000, 'Notes'),
  categoryId: z.uuid().nullable().optional(),
  priority: z.enum(TASK_PRIORITIES).default('MEDIUM'),
  dueDate: localDateSchema.nullable().optional(),
  dueTime: localTimeSchema.nullable().optional(),
  remindAt: z.iso
    .datetime({ offset: true, message: 'Use an ISO 8601 date-time' })
    .nullable()
    .optional(),
  /** Who should do it: the owner (null) or the partner. Checked against the workspace. */
  assigneeId: z.uuid().nullable().optional(),
  /** V2: PRIVATE hides it from the partner. Missing: the default for the person's role. */
  visibility: z.enum(['PRIVATE', 'SHARED']).nullable().optional(),
  /** V2: repeat after completion (needs a due date) */
  recurrence: recurrenceSchema.nullable().optional(),
};

const dueTimeNeedsDate = (t: { dueDate?: string | null; dueTime?: string | null }) =>
  !(t.dueTime && !t.dueDate);

const repeatNeedsDate = (t: { dueDate?: string | null; recurrence?: unknown }) =>
  !(t.recurrence && !t.dueDate);

export const taskInputSchema = z
  .object(taskFields)
  .strict()
  .refine(dueTimeNeedsDate, { path: ['dueTime'], message: 'Pick a due date for the time' })
  .refine(repeatNeedsDate, {
    path: ['recurrence'],
    message: 'Pick a due date for a repeating task',
  });

export type TaskInput = z.infer<typeof taskInputSchema>;

export const taskPatchSchema = z
  .object({
    title: taskFields.title.optional(),
    notes: taskFields.notes,
    categoryId: taskFields.categoryId,
    priority: z.enum(TASK_PRIORITIES).optional(),
    dueDate: taskFields.dueDate,
    dueTime: taskFields.dueTime,
    remindAt: taskFields.remindAt,
    assigneeId: taskFields.assigneeId,
    visibility: taskFields.visibility,
    recurrence: taskFields.recurrence,
  })
  .strict()
  .refine((t) => Object.keys(t).length > 0, 'Nothing to update');

export type TaskPatchInput = z.infer<typeof taskPatchSchema>;

export const taskListQuerySchema = z.object({
  status: z.enum(['open', 'completed', 'all']).default('open'),
  categoryId: z.uuid().optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  /** Only tasks added by the partner, or by the owner */
  createdBy: z.enum(['partner', 'owner']).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(100),
});

export type TaskListQuery = z.infer<typeof taskListQuerySchema>;

// ── Search ───────────────────────────────────────────────────────────────────

export const searchQuerySchema = z.object({
  q: z.string().trim().min(2, 'Type at least two letters').max(80),
});

// ── Notifications & preferences ─────────────────────────────────────────────

export const notificationListQuerySchema = z.object({
  unreadOnly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const updatePreferencesSchema = z
  .object({
    weekStartsOn: z.union([z.literal(0), z.literal(1)]).optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');

export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;

/** Reminder values offered in the UI (any minute value 0–10080 is accepted by the API). */
export const SUGGESTED_REMINDERS = REMINDER_OPTIONS;

export const activityStatusSchema = z.object({
  status: z.enum(ACTIVITY_STATUSES, { message: 'Choose a status' }),
});
