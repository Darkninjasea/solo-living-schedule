import {
  addDays,
  describeRecurrence,
  maskToWeekdays,
  startOfLocalDay,
  toLocalDate,
  toLocalTime,
  weekdaysToMask,
  zonedTimeToUtc,
  type OccurrenceException,
  type RecurrenceRule,
  type ScheduleDTO,
  type SeriesDefinition,
} from '@sls/shared';
import type { ScheduleInput } from '@sls/validation';
import type { Prisma } from '../../lib/prisma.ts';
import { toCategoryDTO } from '../categories/categories.service.ts';

const person = { select: { id: true, displayName: true } } as const;

export const scheduleInclude = {
  category: true,
  exceptions: true,
  steps: { orderBy: { position: 'asc' } },
  createdBy: person,
  updatedBy: person,
  assignee: person,
  occurrenceStates: true,
} satisfies Prisma.ScheduleInclude;

export const personRef = (p: { id: string; displayName: string } | null) =>
  p ? { id: p.id, displayName: p.displayName } : null;

export type ScheduleRow = Prisma.ScheduleGetPayload<{ include: typeof scheduleInclude }>;

/** DATE columns travel as UTC midnight. */
export function localDateToDb(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export function dbDateToLocal(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function ruleFromRow(row: {
  recurrenceFrequency: RecurrenceRule['frequency'] | null;
  recurrenceInterval: number;
  recurrenceWeekdays: number | null;
  recurrenceUntil: Date | null;
  recurrenceCount: number | null;
}): RecurrenceRule | null {
  if (!row.recurrenceFrequency) return null;
  return {
    frequency: row.recurrenceFrequency,
    interval: row.recurrenceInterval,
    weekdays: row.recurrenceFrequency === 'WEEKLY' ? maskToWeekdays(row.recurrenceWeekdays) : [],
    until: row.recurrenceUntil ? dbDateToLocal(row.recurrenceUntil) : null,
    count: row.recurrenceCount,
  };
}

export function seriesFromRow(
  row: ScheduleRow | Omit<ScheduleRow, 'category' | 'exceptions' | 'steps'>,
): SeriesDefinition {
  return { startAt: row.startAt, endAt: row.endAt, timeZone: row.timezone, rule: ruleFromRow(row) };
}

export function exceptionsFromRow(row: Pick<ScheduleRow, 'exceptions'>): OccurrenceException[] {
  return row.exceptions.map((e) => ({
    originalStart: e.originalStart,
    status: e.status,
    startAt: e.startAt,
    endAt: e.endAt,
  }));
}

/** Converts validated wall-clock input into UTC instants. All-day events span whole local days. */
export function timesFromInput(
  input: Pick<ScheduleInput, 'allDay' | 'startDate' | 'startTime' | 'endDate' | 'endTime'>,
  timeZone: string,
): { startAt: Date; endAt: Date } {
  if (input.allDay) {
    return {
      startAt: startOfLocalDay(input.startDate, timeZone),
      endAt: startOfLocalDay(addDays(input.endDate, 1), timeZone),
    };
  }
  return {
    startAt: zonedTimeToUtc(input.startDate, input.startTime ?? '00:00', timeZone),
    endAt: zonedTimeToUtc(input.endDate, input.endTime ?? '00:00', timeZone),
  };
}

export function ruleToColumns(rule: ScheduleInput['recurrence']) {
  if (!rule) {
    return {
      recurrenceFrequency: null,
      recurrenceInterval: 1,
      recurrenceWeekdays: null,
      recurrenceUntil: null,
      recurrenceCount: null,
    };
  }
  return {
    recurrenceFrequency: rule.frequency,
    recurrenceInterval: rule.interval,
    recurrenceWeekdays:
      rule.frequency === 'WEEKLY' && rule.weekdays?.length ? weekdaysToMask(rule.weekdays) : null,
    recurrenceUntil: rule.until ? localDateToDb(rule.until) : null,
    recurrenceCount: rule.count ?? null,
  };
}

/** Wall-clock view of a stored series (the inverse of timesFromInput). */
export function localFieldsFromRow(row: {
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  timezone: string;
}) {
  const tz = row.timezone;
  if (row.allDay) {
    const startDate = toLocalDate(row.startAt, tz);
    return {
      startDate,
      startTime: '00:00',
      endDate: addDays(toLocalDate(row.endAt, tz), -1),
      endTime: '00:00',
    };
  }
  return {
    startDate: toLocalDate(row.startAt, tz),
    startTime: toLocalTime(row.startAt, tz),
    endDate: toLocalDate(row.endAt, tz),
    endTime: toLocalTime(row.endAt, tz),
  };
}

/** The stored series expressed as API input, used to merge PATCH requests. */
export function inputFromRow(row: ScheduleRow): ScheduleInput {
  const local = localFieldsFromRow(row);
  const rule = ruleFromRow(row);
  return {
    kind: row.kind,
    routinePeriod: row.routinePeriod,
    title: row.title,
    description: row.description,
    location: row.location,
    categoryId: row.categoryId,
    allDay: row.allDay,
    startDate: local.startDate,
    startTime: row.allDay ? null : local.startTime,
    endDate: local.endDate,
    endTime: row.allDay ? null : local.endTime,
    recurrence: rule,
    reminderMinutes: row.reminderMinutes,
    steps: row.steps.map((s) => ({ id: s.id, title: s.title, durationMinutes: s.durationMinutes })),
    priority: row.priority,
    assigneeId: row.assigneeId,
    visibility: row.visibility,
  };
}

export function toScheduleDTO(row: ScheduleRow): ScheduleDTO {
  const local = localFieldsFromRow(row);
  const rule = ruleFromRow(row);
  return {
    id: row.id,
    kind: row.kind,
    routinePeriod: row.routinePeriod,
    title: row.title,
    description: row.description,
    location: row.location,
    category: row.category ? toCategoryDTO(row.category) : null,
    allDay: row.allDay,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    ...local,
    recurrence: rule
      ? {
          frequency: rule.frequency,
          interval: rule.interval,
          weekdays: rule.weekdays ?? [],
          until: rule.until ?? null,
          count: rule.count ?? null,
        }
      : null,
    recurrenceText: describeRecurrence(rule, local.startDate),
    reminderMinutes: row.reminderMinutes,
    status: row.status,
    priority: row.priority,
    createdBy: personRef(row.createdBy),
    updatedBy: personRef(row.updatedBy),
    assignee: personRef(row.assignee),
    visibility: row.visibility,
    steps: row.steps.map((s) => ({
      id: s.id,
      title: s.title,
      durationMinutes: s.durationMinutes,
      position: s.position,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function occurrenceId(scheduleId: string, originalStart: Date): string {
  return `${scheduleId}.${originalStart.getTime()}`;
}
