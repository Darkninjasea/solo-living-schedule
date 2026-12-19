/**
 * The server's daily-management logic, running inside the page for the Claude edition.
 * Ported from server/src/modules/* with the same rules, messages and response shapes:
 * recurrence is expanded on read, overlaps need confirmation, identical repeating series are
 * refused, and nothing is ever changed silently. Shared rules come from @sls/shared and
 * @sls/validation, exactly as on the server.
 */
import type { LocalHabitService } from './habits';
import type { LocalHouseholdService } from './household';
import type { LocalSleepService } from './sleep';
import type { LocalHealthService } from './health';
import type { LocalMealPlanService, LocalNutritionService } from './kitchen';
import {
  APP_CURRENCY,
  APP_TIMEZONE,
  DASHBOARD_WIDGETS,
  getWidgetDefinition,
  PHASES,
  PRIORITY_RANK,
  TASK_CATEGORY_DEFINITIONS,
  addDays,
  describeRecurrence,
  describeReminder,
  expandOccurrences,
  findConflictsBetween,
  findOverlaps,
  formatTime,
  getDefaultDashboardLayout,
  isSeriesOccurrence,
  PARTNER_PERMISSION_KEYS,
  type ActivityStatus,
  isTaskOverdue,
  isWidgetImplemented,
  maskToWeekdays,
  normalizeDashboardLayout,
  recurrenceSignature,
  seriesEndDate,
  startOfLocalDay,
  startOfWeek,
  taskOverdueAt,
  toLocalDate,
  toLocalTime,
  todayLocal,
  weekdaysToMask,
  zonedTimeToUtc,
  type DashboardLayoutItem,
  type DashboardResponse,
  type DashboardWidgetDefinition,
  type DashboardWidgetPayload,
  type SuggestionsWidgetData,
  type ExpandedOccurrence,
  type MeResponse,
  type NotificationDTO,
  type NotificationType,
  type NotificationsResponse,
  type OccurrenceDTO,
  type OccurrenceException,
  type OccurrencesResponse,
  type Paginated,
  type RecurrenceRule,
  type RoutineOccurrenceDTO,
  type ScheduleConflictDTO,
  type ScheduleDTO,
  type ScheduleMutationResponse,
  type ScheduleTodayWidgetData,
  type SeriesDefinition,
  type SettingsResponse,
  type TaskCategoryDTO,
  type TaskDTO,
  type TasksProgressWidgetData,
  type TimedItem,
  type WeeklyProductivityWidgetData,
} from '@sls/shared';
import {
  scheduleInputSchema,
  type MoveOccurrenceInput,
  type ScheduleInput,
  type TaskInput,
  type TaskListQuery,
  type TaskPatchInput,
  type UpdatePreferencesInput,
  type UpdateProfileInput,
} from '@sls/validation';
import type { z } from 'zod';
import { ApiError } from '../services/api-error';
import type { LocalFinance } from './finance';
import type { LocalStore } from './store';
import type { NotificationRow, ProfileRow, ScheduleRow, StepLogRow, TaskRow } from './records';

const TZ = APP_TIMEZONE;
const DAY_MS = 86_400_000;
export const CONFLICT_HORIZON_DAYS = 90;
export const MAX_MOVE_DAYS = 30;
const MAX_CONFLICTS_RETURNED = 5;
/** Account security is about passwords and devices, which the Claude edition doesn't have. */
const HIDDEN_WIDGETS = new Set(['account-security']);

// ── Errors and validation ───────────────────────────────────────────────────

const notFound = (message = 'Not found') => new ApiError(404, 'NOT_FOUND', message);
const invalidField = (path: string, message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, [{ path, message }]);

export function parseWith<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Some fields are invalid',
      result.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.') || '(root)',
        message: issue.message,
      })),
    );
  }
  return result.data;
}

const duplicateError = (title: string, duplicateOf?: string) =>
  new ApiError(
    409,
    'DUPLICATE_SCHEDULE',
    `"${title}" already repeats at this time. Edit the existing series instead of adding it again.`,
    [],
    duplicateOf ? { duplicateOf } : {},
  );

// ── Ids ─────────────────────────────────────────────────────────────────────

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The same key always gives the same UUID, so two devices never create a reminder twice. */
export function stableId(key: string): string {
  const parts: string[] = [];
  for (const seed of [0x811c9dc5, 0x01000193, 0x9e3779b1, 0x85ebca6b]) {
    let h = seed >>> 0;
    for (let i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d) >>> 0;
    parts.push(h.toString(16).padStart(8, '0'));
  }
  const hex = parts.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ── Categories ──────────────────────────────────────────────────────────────

/** The nine built-in categories, with fixed ids so every device agrees on them. */
export const CATEGORIES: TaskCategoryDTO[] = TASK_CATEGORY_DEFINITIONS.map((c, index) => ({
  id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  slug: c.slug,
  name: c.name,
  color: c.color,
}));
const categoryById = new Map(CATEGORIES.map((c) => [c.id, c]));
const categoryOf = (id: string | null) => (id ? (categoryById.get(id) ?? null) : null);

function resolveCategory(id: string | null | undefined): string | null | undefined {
  if (id === undefined || id === null) return id;
  if (!categoryById.has(id)) throw invalidField('categoryId', 'Choose one of your categories');
  return id;
}

// ── Schedule mapping ────────────────────────────────────────────────────────

function ruleFromRow(row: ScheduleRow): RecurrenceRule | null {
  if (!row.recurrenceFrequency) return null;
  return {
    frequency: row.recurrenceFrequency,
    interval: row.recurrenceInterval,
    weekdays: row.recurrenceFrequency === 'WEEKLY' ? maskToWeekdays(row.recurrenceWeekdays) : [],
    until: row.recurrenceUntil,
    count: row.recurrenceCount,
  };
}

const seriesFromRow = (row: ScheduleRow): SeriesDefinition => ({
  startAt: row.startAt,
  endAt: row.endAt,
  timeZone: row.timezone,
  rule: ruleFromRow(row),
});

const exceptionsFromRow = (row: ScheduleRow): OccurrenceException[] =>
  row.exceptions.map((e) => ({
    originalStart: e.originalStart,
    status: e.status,
    startAt: e.startAt,
    endAt: e.endAt,
  }));

function timesFromInput(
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

function ruleToColumns(rule: ScheduleInput['recurrence']) {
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
    recurrenceUntil: rule.until ?? null,
    recurrenceCount: rule.count ?? null,
  };
}

function localFieldsFromRow(row: ScheduleRow) {
  const tz = row.timezone;
  if (row.allDay) {
    return {
      startDate: toLocalDate(row.startAt, tz),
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

function inputFromRow(row: ScheduleRow): ScheduleInput {
  const local = localFieldsFromRow(row);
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
    recurrence: ruleFromRow(row),
    reminderMinutes: row.reminderMinutes,
    steps: row.steps.map((s) => ({ id: s.id, title: s.title, durationMinutes: s.durationMinutes })),
    priority: row.priority,
    assigneeId: null,
  };
}

function toScheduleDTO(row: ScheduleRow): ScheduleDTO {
  const local = localFieldsFromRow(row);
  const rule = ruleFromRow(row);
  return {
    id: row.id,
    kind: row.kind,
    routinePeriod: row.routinePeriod,
    title: row.title,
    description: row.description,
    location: row.location,
    category: categoryOf(row.categoryId),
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
    steps: row.steps.map((s) => ({
      id: s.id,
      title: s.title,
      durationMinutes: s.durationMinutes,
      position: s.position,
    })),
    status: row.status,
    priority: row.priority,
    createdBy: null,
    updatedBy: null,
    assignee: null,
    visibility: 'PRIVATE',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const occurrenceId = (scheduleId: string, originalStart: Date) =>
  `${scheduleId}.${originalStart.getTime()}`;

const stepLogId = (scheduleId: string, date: string) => `${scheduleId}_${date.slice(0, 7)}`;

interface ExpandedItem {
  id: string;
  row: ScheduleRow;
  occurrence: ExpandedOccurrence;
}

interface ExcludeOptions {
  scheduleId?: string;
  occurrence?: { scheduleId: string; originalStartMs: number };
}

// ── Schedules ───────────────────────────────────────────────────────────────

export class ScheduleService {
  constructor(private readonly store: LocalStore) {}

  private getRow(id: string): ScheduleRow {
    const row = this.store.rows.schedules.get(id);
    if (!row) throw notFound('Schedule not found');
    return row;
  }

  get(id: string): ScheduleDTO {
    return toScheduleDTO(this.getRow(id));
  }

  private loadSeriesForRange(rangeStart: Date, rangeEnd: Date): ScheduleRow[] {
    const slack = MAX_MOVE_DAYS * DAY_MS;
    const earliestUntil = addDays(toLocalDate(rangeStart, TZ), -MAX_MOVE_DAYS - 1);
    return [...this.store.rows.schedules.values()].filter((row) =>
      row.recurrenceFrequency === null
        ? row.startAt.getTime() < rangeEnd.getTime() && row.endAt.getTime() >= rangeStart.getTime()
        : row.startAt.getTime() < rangeEnd.getTime() + slack &&
          (row.recurrenceUntil === null || row.recurrenceUntil >= earliestUntil),
    );
  }

  expandRange(rangeStart: Date, rangeEnd: Date, exclude: ExcludeOptions = {}): ExpandedItem[] {
    const items: ExpandedItem[] = [];
    for (const row of this.loadSeriesForRange(rangeStart, rangeEnd)) {
      if (row.id === exclude.scheduleId) continue;
      for (const occurrence of expandOccurrences(
        seriesFromRow(row),
        rangeStart,
        rangeEnd,
        exceptionsFromRow(row),
      )) {
        if (
          exclude.occurrence &&
          exclude.occurrence.scheduleId === row.id &&
          exclude.occurrence.originalStartMs === occurrence.originalStart.getTime()
        ) {
          continue;
        }
        items.push({ id: occurrenceId(row.id, occurrence.originalStart), row, occurrence });
      }
    }
    return items.sort(
      (a, b) =>
        a.occurrence.startAt.getTime() - b.occurrence.startAt.getTime() ||
        Number(b.row.allDay) - Number(a.row.allDay) ||
        a.row.title.localeCompare(b.row.title),
    );
  }

  /** Step ids checked off for one routine on one local date (only steps that still exist). */
  checkedSteps(row: ScheduleRow, date: string): Set<string> {
    const log = this.store.rows.steplogs.get(stepLogId(row.id, date));
    const ids = new Set(log?.days[date] ?? []);
    return new Set(row.steps.filter((s) => ids.has(s.id)).map((s) => s.id));
  }

  private routineProgress(items: ExpandedItem[]): Map<string, RoutineOccurrenceDTO> {
    const result = new Map<string, RoutineOccurrenceDTO>();
    for (const item of items) {
      if (item.row.kind !== 'ROUTINE') continue;
      const date = toLocalDate(item.occurrence.startAt, item.row.timezone);
      const done = this.checkedSteps(item.row, date);
      const steps = item.row.steps.map((s) => ({
        id: s.id,
        title: s.title,
        durationMinutes: s.durationMinutes,
        position: s.position,
        completed: done.has(s.id),
      }));
      result.set(item.id, {
        date,
        steps,
        completedCount: steps.filter((s) => s.completed).length,
        totalCount: steps.length,
      });
    }
    return result;
  }

  private toOccurrenceDTO(
    item: ExpandedItem,
    conflictsWith: string[],
    routine: RoutineOccurrenceDTO | null,
  ): OccurrenceDTO {
    const { row, occurrence } = item;
    return {
      id: item.id,
      scheduleId: row.id,
      originalStart: occurrence.originalStart.getTime(),
      startAt: occurrence.startAt.toISOString(),
      endAt: occurrence.endAt.toISOString(),
      allDay: row.allDay,
      title: row.title,
      description: row.description,
      location: row.location,
      kind: row.kind,
      routinePeriod: row.routinePeriod,
      category: categoryOf(row.categoryId),
      recurring: row.recurrenceFrequency !== null,
      moved: occurrence.moved,
      reminderMinutes: row.reminderMinutes,
      conflictsWith,
      routine,
      status: row.recurrenceFrequency
        ? (row.states[occurrence.originalStart.toISOString()] ?? 'PENDING')
        : row.status,
      priority: row.priority,
      createdBy: null,
      updatedBy: null,
      assignee: null,
      visibility: 'PRIVATE',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  listOccurrences(startDate: string, endDate: string): OccurrencesResponse {
    const items = this.expandRange(startOfLocalDay(startDate, TZ), startOfLocalDay(endDate, TZ));
    const overlaps = findOverlaps(
      items.map((i) => ({
        id: i.id,
        startAt: i.occurrence.startAt,
        endAt: i.occurrence.endAt,
        allDay: i.row.allDay,
      })),
    );
    const routines = this.routineProgress(items);
    return {
      start: startDate,
      end: endDate,
      timezone: TZ,
      occurrences: items.map((i) =>
        this.toOccurrenceDTO(i, overlaps.get(i.id) ?? [], routines.get(i.id) ?? null),
      ),
    };
  }

  // Conflicts and duplicates

  private candidatesFor(
    series: SeriesDefinition,
    exceptions: OccurrenceException[],
    allDay: boolean,
    now: Date,
  ): TimedItem[] {
    if (allDay) return [];
    if (!series.rule) return [{ id: 'candidate', startAt: series.startAt, endAt: series.endAt }];
    const windowStart = new Date(
      Math.max(series.startAt.getTime(), startOfLocalDay(todayLocal(now, TZ), TZ).getTime()),
    );
    const windowEnd = new Date(windowStart.getTime() + CONFLICT_HORIZON_DAYS * DAY_MS);
    return expandOccurrences(series, windowStart, windowEnd, exceptions).map((o, i) => ({
      id: `candidate-${i}`,
      startAt: o.startAt,
      endAt: o.endAt,
    }));
  }

  private findConflicts(
    candidates: TimedItem[],
    exclude: ExcludeOptions,
  ): { conflicts: ScheduleConflictDTO[]; count: number } {
    const timed = candidates.filter((c) => !c.allDay);
    if (timed.length === 0) return { conflicts: [], count: 0 };
    const windowStart = new Date(Math.min(...timed.map((c) => c.startAt.getTime())));
    const windowEnd = new Date(Math.max(...timed.map((c) => c.endAt.getTime())));
    const existing = this.expandRange(windowStart, windowEnd, exclude);
    const byId = new Map(existing.map((e) => [e.id, e]));
    const pairs = findConflictsBetween(
      timed,
      existing.map((e) => ({
        id: e.id,
        startAt: e.occurrence.startAt,
        endAt: e.occurrence.endAt,
        allDay: e.row.allDay,
      })),
    );
    return {
      count: pairs.length,
      conflicts: pairs.slice(0, MAX_CONFLICTS_RETURNED).map(({ candidate, existing: other }) => {
        const item = byId.get(other.id)!;
        return {
          occurrenceId: other.id,
          scheduleId: item.row.id,
          title: item.row.title,
          startAt: other.startAt.toISOString(),
          endAt: other.endAt.toISOString(),
          overlapsStartAt: candidate.startAt.toISOString(),
        };
      }),
    };
  }

  private assertConflictsConfirmed(
    result: { conflicts: ScheduleConflictDTO[]; count: number },
    confirmed?: boolean,
  ) {
    if (result.count === 0 || confirmed) return;
    const first = result.conflicts[0]!;
    const others = result.count - 1;
    throw new ApiError(
      409,
      'SCHEDULE_CONFLICT',
      `This overlaps with "${first.title}"${others > 0 ? ` and ${others} more` : ''}. Save anyway or pick another time.`,
      [],
      { conflicts: result.conflicts, conflictCount: result.count },
    );
  }

  private signature(input: ScheduleInput, startAt: Date, endAt: Date): string | null {
    return recurrenceSignature({
      title: input.title,
      kind: input.kind,
      allDay: input.allDay,
      startAt,
      endAt,
      rule: input.recurrence ?? null,
      timeZone: TZ,
    });
  }

  private assertNotDuplicate(
    signature: string | null,
    series: SeriesDefinition,
    title: string,
    excludeId?: string,
  ) {
    if (!signature) return;
    const newStart = toLocalDate(series.startAt, TZ);
    const newEnd = seriesEndDate(series);
    for (const other of this.store.rows.schedules.values()) {
      if (other.recurrenceSignature !== signature || other.id === excludeId) continue;
      const otherStart = toLocalDate(other.startAt, other.timezone);
      const otherEnd = seriesEndDate(seriesFromRow(other));
      const overlaps =
        (newEnd === null || otherStart <= newEnd) && (otherEnd === null || newStart <= otherEnd);
      if (overlaps) throw duplicateError(title, other.id);
    }
  }

  // Writing

  async create(input: ScheduleInput, now: Date = new Date()): Promise<ScheduleMutationResponse> {
    const categoryId = resolveCategory(input.categoryId);
    const { startAt, endAt } = timesFromInput(input, TZ);
    const rule = input.recurrence ?? null;
    const series: SeriesDefinition = { startAt, endAt, timeZone: TZ, rule };
    const signature = this.signature(input, startAt, endAt);

    this.assertNotDuplicate(signature, series, input.title);
    const conflicts = this.findConflicts(this.candidatesFor(series, [], input.allDay, now), {});
    this.assertConflictsConfirmed(conflicts, input.confirmConflicts);

    const isRoutine = input.kind === 'ROUTINE';
    const row: ScheduleRow = {
      id: newId(),
      kind: input.kind,
      routinePeriod: isRoutine ? (input.routinePeriod ?? null) : null,
      title: input.title,
      description: input.description ?? null,
      location: input.location ?? null,
      categoryId: categoryId ?? null,
      allDay: input.allDay,
      startAt,
      endAt,
      timezone: TZ,
      ...ruleToColumns(rule),
      recurrenceSignature: signature,
      reminderMinutes: input.reminderMinutes ?? null,
      priority: input.priority,
      status: 'PENDING',
      states: {},
      exceptions: [],
      steps: isRoutine
        ? (input.steps ?? []).map((s, position) => ({
            id: newId(),
            title: s.title,
            durationMinutes: s.durationMinutes ?? null,
            position,
          }))
        : [],
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('schedules', row);
    return { schedule: toScheduleDTO(row), conflicts: conflicts.conflicts };
  }

  async update(
    id: string,
    patch: Record<string, unknown>,
    now: Date = new Date(),
  ): Promise<ScheduleMutationResponse> {
    const row = this.getRow(id);
    const { confirmConflicts, ...changes } = patch;
    const merged = parseWith(scheduleInputSchema, { ...inputFromRow(row), ...changes });
    const categoryId = resolveCategory(merged.categoryId);

    const { startAt, endAt } = timesFromInput(merged, TZ);
    const rule = merged.recurrence ?? null;
    const timingChanged =
      startAt.getTime() !== row.startAt.getTime() ||
      endAt.getTime() !== row.endAt.getTime() ||
      merged.allDay !== row.allDay ||
      JSON.stringify(rule ?? null) !== JSON.stringify(ruleFromRow(row) ?? null);
    const exceptions = timingChanged ? [] : row.exceptions;
    const series: SeriesDefinition = { startAt, endAt, timeZone: TZ, rule };
    const signature = this.signature(merged, startAt, endAt);

    this.assertNotDuplicate(signature, series, merged.title, id);
    const conflicts = this.findConflicts(
      this.candidatesFor(series, exceptionsFromRow({ ...row, exceptions }), merged.allDay, now),
      { scheduleId: id },
    );
    this.assertConflictsConfirmed(conflicts, confirmConflicts === true);

    const isRoutine = merged.kind === 'ROUTINE';
    let steps = row.steps;
    if (!isRoutine) {
      steps = [];
    } else if ('steps' in changes || row.kind !== 'ROUTINE') {
      const existingIds = new Set(row.steps.map((s) => s.id));
      steps = (merged.steps ?? []).map((step, position) => ({
        id: step.id && existingIds.has(step.id) ? step.id : newId(),
        title: step.title,
        durationMinutes: step.durationMinutes ?? null,
        position,
      }));
    }

    const updated: ScheduleRow = {
      ...row,
      kind: merged.kind,
      routinePeriod: isRoutine ? (merged.routinePeriod ?? null) : null,
      title: merged.title,
      description: merged.description ?? null,
      location: merged.location ?? null,
      categoryId: categoryId ?? null,
      allDay: merged.allDay,
      startAt,
      endAt,
      ...ruleToColumns(rule),
      recurrenceSignature: signature,
      reminderMinutes: merged.reminderMinutes ?? null,
      priority: merged.priority,
      exceptions,
      steps,
      updatedAt: now,
    };
    await this.store.put('schedules', updated);
    return { schedule: toScheduleDTO(updated), conflicts: conflicts.conflicts };
  }

  async remove(id: string): Promise<void> {
    this.getRow(id);
    await this.store.remove('schedules', id);
    // Step check-offs belong to the routine and go with it.
    for (const log of [...this.store.rows.steplogs.values()]) {
      if (log.scheduleId === id) await this.store.remove('steplogs', log.id);
    }
  }

  private assertOccurrence(row: ScheduleRow, originalStartMs: number) {
    const exception = row.exceptions.find((e) => e.originalStart.getTime() === originalStartMs);
    if (exception?.status === 'CANCELLED') throw notFound('That occurrence was deleted');
    if (!exception && !isSeriesOccurrence(seriesFromRow(row), new Date(originalStartMs))) {
      throw notFound('Occurrence not found');
    }
  }

  async moveOccurrence(
    id: string,
    originalStartMs: number,
    input: MoveOccurrenceInput,
    now: Date = new Date(),
  ): Promise<ScheduleMutationResponse> {
    const row = this.getRow(id);
    if (!row.allDay && (!input.startTime || !input.endTime)) {
      throw invalidField(input.startTime ? 'endTime' : 'startTime', 'Time is required');
    }
    const { startAt, endAt } = timesFromInput({ ...input, allDay: row.allDay }, row.timezone);
    if (endAt.getTime() <= startAt.getTime())
      throw invalidField('endTime', 'End time must be after the start time');
    const candidate: TimedItem = { id: 'candidate', startAt, endAt, allDay: row.allDay };

    if (!row.recurrenceFrequency) {
      if (originalStartMs !== row.startAt.getTime()) throw notFound('Occurrence not found');
      const conflicts = this.findConflicts([candidate], { scheduleId: id });
      this.assertConflictsConfirmed(conflicts, input.confirmConflicts);
      const updated = { ...row, startAt, endAt, updatedAt: now };
      await this.store.put('schedules', updated);
      return { schedule: toScheduleDTO(updated), conflicts: conflicts.conflicts };
    }

    this.assertOccurrence(row, originalStartMs);
    if (Math.abs(startAt.getTime() - originalStartMs) > MAX_MOVE_DAYS * DAY_MS) {
      throw invalidField(
        'startDate',
        `Move a single occurrence by at most ${MAX_MOVE_DAYS} days. To change every occurrence, edit the series.`,
      );
    }
    const conflicts = this.findConflicts([candidate], {
      occurrence: { scheduleId: id, originalStartMs },
    });
    this.assertConflictsConfirmed(conflicts, input.confirmConflicts);

    const duration = row.endAt.getTime() - row.startAt.getTime();
    const backToOriginal =
      startAt.getTime() === originalStartMs && endAt.getTime() === originalStartMs + duration;
    const others = row.exceptions.filter((e) => e.originalStart.getTime() !== originalStartMs);
    const exceptions = backToOriginal
      ? others
      : [
          ...others,
          { originalStart: new Date(originalStartMs), status: 'MOVED' as const, startAt, endAt },
        ];
    const updated = { ...row, exceptions, updatedAt: now };
    await this.store.put('schedules', updated);
    return { schedule: toScheduleDTO(updated), conflicts: conflicts.conflicts };
  }

  /** Marks one occurrence pending, completed, postponed or cancelled (it stays on the calendar). */
  async setOccurrenceStatus(
    id: string,
    originalStartMs: number,
    status: ActivityStatus,
    now: Date = new Date(),
  ): Promise<ScheduleDTO> {
    const row = this.getRow(id);
    let next: ScheduleRow;
    if (!row.recurrenceFrequency) {
      if (originalStartMs !== row.startAt.getTime()) throw notFound('Occurrence not found');
      next = { ...row, status, updatedAt: now };
    } else {
      const exception = row.exceptions.find((e) => e.originalStart.getTime() === originalStartMs);
      if (exception?.status === 'CANCELLED') throw notFound('That occurrence was deleted');
      if (!exception && !isSeriesOccurrence(seriesFromRow(row), new Date(originalStartMs))) {
        throw notFound('Occurrence not found');
      }
      next = {
        ...row,
        states: { ...row.states, [new Date(originalStartMs).toISOString()]: status },
        updatedAt: now,
      };
    }
    await this.store.put('schedules', next);
    return toScheduleDTO(next);
  }

  async cancelOccurrence(id: string, originalStartMs: number, now: Date = new Date()) {
    const row = this.getRow(id);
    if (!row.recurrenceFrequency) {
      if (originalStartMs !== row.startAt.getTime()) throw notFound('Occurrence not found');
      await this.remove(id);
      return;
    }
    this.assertOccurrence(row, originalStartMs);
    const exceptions = [
      ...row.exceptions.filter((e) => e.originalStart.getTime() !== originalStartMs),
      {
        originalStart: new Date(originalStartMs),
        status: 'CANCELLED' as const,
        startAt: null,
        endAt: null,
      },
    ];
    await this.store.put('schedules', { ...row, exceptions, updatedAt: now });
  }

  async setStepCompletion(
    id: string,
    stepId: string,
    date: string,
    completed: boolean,
    now: Date = new Date(),
  ): Promise<RoutineOccurrenceDTO> {
    const row = this.getRow(id);
    if (row.kind !== 'ROUTINE') throw notFound('Routine not found');
    if (!row.steps.some((s) => s.id === stepId)) throw notFound('Step not found');
    if (date > todayLocal(now, row.timezone)) {
      throw invalidField('date', "You can't check off a day that hasn't happened yet");
    }
    const occurrence = expandOccurrences(
      seriesFromRow(row),
      startOfLocalDay(date, row.timezone),
      startOfLocalDay(addDays(date, 1), row.timezone),
      exceptionsFromRow(row),
    ).find((o) => toLocalDate(o.startAt, row.timezone) === date);
    if (!occurrence) throw invalidField('date', 'This routine is not scheduled on that day');

    const logId = stepLogId(row.id, date);
    const existing = this.store.rows.steplogs.get(logId);
    const log: StepLogRow = existing
      ? { ...existing, days: { ...existing.days } }
      : { id: logId, scheduleId: row.id, month: date.slice(0, 7), days: {} };
    const ids = new Set(log.days[date] ?? []);
    const changed = completed ? !ids.has(stepId) : ids.has(stepId);
    if (completed) ids.add(stepId);
    else ids.delete(stepId);
    if (ids.size > 0) log.days[date] = [...ids];
    else delete log.days[date];

    if (changed) {
      if (Object.keys(log.days).length === 0) await this.store.remove('steplogs', logId);
      else await this.store.put('steplogs', log);
    }

    const item: ExpandedItem = {
      id: occurrenceId(row.id, occurrence.originalStart),
      row,
      occurrence,
    };
    return this.routineProgress([item]).get(item.id)!;
  }

  /** Steps checked off on a local date, counting only steps that still exist. */
  stepsCompletedOn(date: string): number {
    let total = 0;
    for (const row of this.store.rows.schedules.values()) {
      if (row.kind === 'ROUTINE') total += this.checkedSteps(row, date).size;
    }
    return total;
  }
}

// ── Tasks ───────────────────────────────────────────────────────────────────

export class TaskService {
  constructor(private readonly store: LocalStore) {}

  toDTO(row: TaskRow, now: Date = new Date()): TaskDTO {
    return {
      id: row.id,
      title: row.title,
      notes: row.notes,
      category: categoryOf(row.categoryId),
      priority: row.priority,
      dueAt: row.dueAt?.toISOString() ?? null,
      dueDate: row.dueAt ? toLocalDate(row.dueAt, TZ) : null,
      dueTime: row.dueAt && row.dueHasTime ? toLocalTime(row.dueAt, TZ) : null,
      remindAt: row.remindAt?.toISOString() ?? null,
      completedAt: row.completedAt?.toISOString() ?? null,
      overdue: isTaskOverdue(row, now, TZ),
      createdBy: null,
      updatedBy: null,
      assignee: null,
      visibility: 'PRIVATE',
      completedBy: null,
      recurrence: null,
      recurrenceText: null,
      seriesIndex: 1,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private dueFields(dueDate: string | null | undefined, dueTime: string | null | undefined) {
    if (!dueDate) return { dueAt: null, dueHasTime: false };
    if (!dueTime) return { dueAt: startOfLocalDay(dueDate, TZ), dueHasTime: false };
    return { dueAt: zonedTimeToUtc(dueDate, dueTime, TZ), dueHasTime: true };
  }

  private getRow(id: string): TaskRow {
    const row = this.store.rows.tasks.get(id);
    if (!row) throw notFound('Task not found');
    return row;
  }

  get(id: string): TaskDTO {
    return this.toDTO(this.getRow(id));
  }

  all(): TaskRow[] {
    return [...this.store.rows.tasks.values()];
  }

  list(query: TaskListQuery, now: Date = new Date()): Paginated<TaskDTO> {
    let rows = this.all().filter(
      (t) =>
        (!query.categoryId || t.categoryId === query.categoryId) &&
        (!query.priority || t.priority === query.priority) &&
        (query.status === 'open'
          ? t.completedAt === null
          : query.status === 'completed'
            ? t.completedAt !== null
            : true),
    );
    if (query.status === 'completed') {
      rows = rows.sort(
        (a, b) => b.completedAt!.getTime() - a.completedAt!.getTime() || (a.id < b.id ? 1 : -1),
      );
    } else {
      rows = rows.sort((a, b) => {
        if (Boolean(a.completedAt) !== Boolean(b.completedAt)) return a.completedAt ? 1 : -1;
        const ad = a.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
        const bd = b.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
        if (ad !== bd) return ad - bd;
        const pr = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
        if (pr !== 0) return pr;
        return a.createdAt.getTime() - b.createdAt.getTime();
      });
    }
    const start = (query.page - 1) * query.pageSize;
    return {
      items: rows.slice(start, start + query.pageSize).map((r) => this.toDTO(r, now)),
      page: query.page,
      pageSize: query.pageSize,
      total: rows.length,
      totalPages: Math.max(1, Math.ceil(rows.length / query.pageSize)),
    };
  }

  async create(input: TaskInput, now: Date = new Date()): Promise<TaskDTO> {
    const categoryId = resolveCategory(input.categoryId);
    const row: TaskRow = {
      id: newId(),
      title: input.title,
      notes: input.notes ?? null,
      categoryId: categoryId ?? null,
      priority: input.priority,
      ...this.dueFields(input.dueDate, input.dueTime),
      remindAt: input.remindAt ? new Date(input.remindAt) : null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('tasks', row);
    return this.toDTO(row, now);
  }

  async update(id: string, patch: TaskPatchInput, now: Date = new Date()): Promise<TaskDTO> {
    const row = this.getRow(id);
    const next: TaskRow = { ...row, updatedAt: now };
    if (patch.title !== undefined) next.title = patch.title;
    if (patch.notes !== undefined) next.notes = patch.notes;
    if (patch.priority !== undefined) next.priority = patch.priority;
    if (patch.categoryId !== undefined) next.categoryId = resolveCategory(patch.categoryId) ?? null;
    if (patch.remindAt !== undefined)
      next.remindAt = patch.remindAt ? new Date(patch.remindAt) : null;

    if (patch.dueDate !== undefined || patch.dueTime !== undefined) {
      const currentDate = row.dueAt ? toLocalDate(row.dueAt, TZ) : null;
      const currentTime = row.dueAt && row.dueHasTime ? toLocalTime(row.dueAt, TZ) : null;
      const dueDate = patch.dueDate !== undefined ? patch.dueDate : currentDate;
      const dueTime = dueDate ? (patch.dueTime !== undefined ? patch.dueTime : currentTime) : null;
      if (!dueDate && patch.dueTime) throw invalidField('dueTime', 'Pick a due date for the time');
      Object.assign(next, this.dueFields(dueDate, dueTime));
    }
    await this.store.put('tasks', next);
    return this.toDTO(next, now);
  }

  async setCompleted(id: string, completed: boolean, now: Date = new Date()): Promise<TaskDTO> {
    const row = this.getRow(id);
    if (completed === Boolean(row.completedAt)) return this.toDTO(row, now);
    const next = { ...row, completedAt: completed ? now : null, updatedAt: now };
    await this.store.put('tasks', next);
    return this.toDTO(next, now);
  }

  async remove(id: string): Promise<void> {
    this.getRow(id);
    await this.store.remove('tasks', id);
  }
}

// ── Notifications ───────────────────────────────────────────────────────────

export interface NewNotification {
  type: NotificationType;
  title: string;
  body?: string | null;
  link?: string | null;
  dedupeKey: string;
  scheduledFor?: Date | null;
}

function notificationDTO(row: NotificationRow): NotificationDTO {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    scheduledFor: row.scheduledFor?.toISOString() ?? null,
    readAt: row.readAt?.toISOString() ?? null,
    actor: null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Old notifications are pruned so the list stays bounded; recent ones are always kept. */
const KEEP_NOTIFICATIONS = 300;
const KEEP_NOTIFICATION_DAYS = 30;
const PROTECT_NOTIFICATION_DAYS = 2;

export class NotificationService {
  constructor(private readonly store: LocalStore) {}

  private sorted(): NotificationRow[] {
    return [...this.store.rows.notifications.values()].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1),
    );
  }

  async createMany(entries: NewNotification[], now: Date = new Date()): Promise<number> {
    const existing = new Set([...this.store.rows.notifications.values()].map((n) => n.dedupeKey));
    let created = 0;
    for (const e of entries) {
      const dedupeKey = e.dedupeKey.slice(0, 191);
      if (existing.has(dedupeKey)) continue;
      existing.add(dedupeKey);
      await this.store.put('notifications', {
        id: stableId(dedupeKey),
        type: e.type,
        title: e.title.slice(0, 160),
        body: e.body ? e.body.slice(0, 500) : null,
        link: e.link ?? null,
        dedupeKey,
        scheduledFor: e.scheduledFor ?? null,
        readAt: null,
        createdAt: now,
      });
      created++;
    }
    return created;
  }

  async prune(now: Date = new Date()): Promise<void> {
    const rows = this.sorted();
    const protectAfter = now.getTime() - PROTECT_NOTIFICATION_DAYS * DAY_MS;
    const keepAfter = now.getTime() - KEEP_NOTIFICATION_DAYS * DAY_MS;
    for (const [index, row] of rows.entries()) {
      const t = row.createdAt.getTime();
      if (t > protectAfter) continue;
      if (index >= KEEP_NOTIFICATIONS || t < keepAfter) {
        await this.store.remove('notifications', row.id);
      }
    }
  }

  unreadCount(): number {
    let count = 0;
    for (const n of this.store.rows.notifications.values()) if (!n.readAt) count++;
    return count;
  }

  list({
    unreadOnly,
    page,
    pageSize,
  }: {
    unreadOnly: boolean;
    page: number;
    pageSize: number;
  }): NotificationsResponse {
    const rows = this.sorted().filter((n) => !unreadOnly || !n.readAt);
    return {
      items: rows.slice((page - 1) * pageSize, page * pageSize).map(notificationDTO),
      page,
      pageSize,
      total: rows.length,
      totalPages: Math.max(1, Math.ceil(rows.length / pageSize)),
      unreadCount: this.unreadCount(),
    };
  }

  async markRead(id: string, now: Date = new Date()): Promise<NotificationDTO> {
    const row = this.store.rows.notifications.get(id);
    if (!row) throw notFound('Notification not found');
    if (row.readAt) return notificationDTO(row);
    const next = { ...row, readAt: now };
    await this.store.put('notifications', next);
    return notificationDTO(next);
  }

  async markAllRead(now: Date = new Date()): Promise<number> {
    let count = 0;
    for (const row of [...this.store.rows.notifications.values()]) {
      if (row.readAt) continue;
      await this.store.put('notifications', { ...row, readAt: now });
      count++;
    }
    return count;
  }
}

// ── Reminders ───────────────────────────────────────────────────────────────

/**
 * Turns due reminders into notifications while the app is open. Every notification has a
 * dedupe key (and an id derived from it), so overlapping windows and several open devices
 * never create the same reminder twice. Reminders older than the lookback are skipped.
 */
export class ReminderService {
  constructor(
    private readonly store: LocalStore,
    private readonly notifications: NotificationService,
    private readonly finance?: LocalFinance,
    private readonly sources: Array<{ notices(from: Date, to: Date): NewNotification[] }> = [],
  ) {}

  private timeRange(start: Date, end: Date, allDay: boolean): string {
    if (allDay) return 'All day';
    return `${formatTime(start, { timeZone: TZ })} – ${formatTime(end, { timeZone: TZ })}`;
  }

  collect(from: Date, to: Date): NewNotification[] {
    return [
      ...this.scheduleReminders(from, to),
      ...this.taskReminders(from, to),
      ...this.overdue(from, to),
      ...(this.finance ? this.finance.bills.notices(from, to) : []),
      ...(this.finance ? this.finance.budgets.alertNotices(to) : []),
      ...this.sources.flatMap((s) => s.notices(from, to)),
    ];
  }

  private gate: (() => (type: NotificationType) => boolean) | null = null;

  /** The owner's automation rules: reminder families switched off are not sent. */
  setGate(gate: () => (type: NotificationType) => boolean) {
    this.gate = gate;
  }

  async dispatch(from: Date, to: Date): Promise<number> {
    const allowed = this.gate ? this.gate() : () => true;
    const entries = this.collect(from, to).filter((n) => allowed(n.type));
    const created = await this.notifications.createMany(entries, to);
    await this.notifications.prune(to);
    return created;
  }

  private scheduleReminders(from: Date, to: Date): NewNotification[] {
    const result: NewNotification[] = [];
    for (const row of this.store.rows.schedules.values()) {
      if (row.reminderMinutes === null) continue;
      const minutes = row.reminderMinutes;
      const lead = minutes * 60_000;
      const startFrom = from.getTime() + lead;
      const startTo = to.getTime() + lead;
      for (const occ of expandOccurrences(
        seriesFromRow(row),
        new Date(startFrom),
        new Date(startTo + 1),
        exceptionsFromRow(row),
      )) {
        const start = occ.startAt.getTime();
        if (start <= startFrom || start > startTo) continue;
        if (occ.endAt.getTime() <= to.getTime()) continue;
        const when =
          minutes === 0
            ? 'starts now'
            : `starts in ${describeReminder(minutes).replace(' before', '')}`;
        result.push({
          type: row.kind === 'ROUTINE' ? 'ROUTINE_REMINDER' : 'EVENT_REMINDER',
          title: `${row.title} ${when}`,
          body: [this.timeRange(occ.startAt, occ.endAt, row.allDay), row.location]
            .filter(Boolean)
            .join(', '),
          link: `/schedule?view=day&date=${toLocalDate(occ.startAt, row.timezone)}`,
          dedupeKey: `schedule:${row.id}:${start}:${minutes}`,
          scheduledFor: new Date(start - lead),
        });
      }
    }
    return result;
  }

  private taskReminders(from: Date, to: Date): NewNotification[] {
    return [...this.store.rows.tasks.values()]
      .filter(
        (t) =>
          !t.completedAt &&
          t.remindAt &&
          t.remindAt.getTime() > from.getTime() &&
          t.remindAt.getTime() <= to.getTime(),
      )
      .map((task) => ({
        type: 'TASK_REMINDER' as const,
        title: `Reminder: ${task.title}`,
        body: task.dueAt
          ? `Due ${toLocalDate(task.dueAt, TZ)}${task.dueHasTime ? ` at ${toLocalTime(task.dueAt, TZ)}` : ''}`
          : null,
        link: '/tasks',
        dedupeKey: `task-reminder:${task.id}:${task.remindAt!.getTime()}`,
        scheduledFor: task.remindAt,
      }));
  }

  private overdue(from: Date, to: Date): NewNotification[] {
    const result: NewNotification[] = [];
    for (const task of this.store.rows.tasks.values()) {
      if (task.completedAt || !task.dueAt) continue;
      const overdueAt = taskOverdueAt(task.dueAt, task.dueHasTime, TZ);
      if (overdueAt.getTime() <= from.getTime() || overdueAt.getTime() > to.getTime()) continue;
      result.push({
        type: 'TASK_OVERDUE',
        title: `Overdue: ${task.title}`,
        body: `Was due ${toLocalDate(task.dueAt, TZ)}${task.dueHasTime ? ` at ${toLocalTime(task.dueAt, TZ)}` : ''}`,
        link: '/tasks',
        dedupeKey: `task-overdue:${task.id}:${task.dueAt.getTime()}`,
        scheduledFor: overdueAt,
      });
    }
    return result;
  }
}

// ── Settings, identity and dashboard ────────────────────────────────────────

export class SettingsService {
  constructor(private readonly store: LocalStore) {}

  private profile(now: Date = new Date()): ProfileRow {
    return (
      this.store.profile ?? {
        displayName: null,
        weekStartsOn: 1,
        dashboardLayout: null,
        createdAt: now,
      }
    );
  }

  displayName(): string {
    return this.store.profile?.displayName || this.store.identity?.name || 'Owner';
  }

  weekStartsOn(): 0 | 1 {
    return this.profile().weekStartsOn;
  }

  layout(): DashboardLayoutItem[] {
    return normalizeDashboardLayout(this.profile().dashboardLayout).filter(
      (item) => !HIDDEN_WIDGETS.has(item.id),
    );
  }

  me(startedAt: Date): MeResponse {
    const createdAt = (this.store.profile?.createdAt ?? startedAt).toISOString();
    return {
      user: {
        id: this.store.identity?.id ?? 'owner',
        email: '',
        username: null,
        displayName: this.displayName(),
        // Inside Claude there's no sign-up: the person is always set up and verified.
        emailVerified: true,
        setupCompleted: true,
        avatarUrl: null,
        isAdmin: true,
        createdAt,
        lastLoginAt: null,
      },
      session: {
        id: 'claude',
        createdAt: startedAt.toISOString(),
        expiresAt: new Date(startedAt.getTime() + 365 * DAY_MS).toISOString(),
      },
      // One private person here: always the owner, with no partner (that needs the server).
      access: {
        role: 'OWNER',
        workspaceId: 'claude',
        ownerId: this.store.identity?.id ?? 'owner',
        ownerName: this.displayName(),
        partner: null,
        permissions: [...PARTNER_PERMISSION_KEYS],
        roleLabel: 'Owner',
      },
      space: 'personal',
      partnerOf: null,
    };
  }

  get(): SettingsResponse {
    return {
      profile: { displayName: this.displayName(), email: '' },
      settings: {
        timezone: TZ,
        currency: APP_CURRENCY,
        locale: 'en-PH',
        weekStartsOn: this.weekStartsOn(),
        dashboardLayout: this.layout(),
      },
    };
  }

  private async save(change: Partial<ProfileRow>) {
    await this.store.putProfile({ ...this.profile(), ...change });
  }

  async updateProfile(input: UpdateProfileInput): Promise<SettingsResponse> {
    if (input.displayName !== undefined) await this.save({ displayName: input.displayName });
    return this.get();
  }

  async updatePreferences(input: UpdatePreferencesInput): Promise<SettingsResponse> {
    if (input.weekStartsOn !== undefined) await this.save({ weekStartsOn: input.weekStartsOn });
    return this.get();
  }

  async saveLayout(layout: DashboardLayoutItem[]): Promise<DashboardLayoutItem[]> {
    await this.save({ dashboardLayout: normalizeDashboardLayout(layout) });
    return this.layout();
  }

  async resetLayout(): Promise<DashboardLayoutItem[]> {
    await this.save({ dashboardLayout: null });
    return getDefaultDashboardLayout().filter((item) => !HIDDEN_WIDGETS.has(item.id));
  }
}

export class DashboardService {
  private suggestions: (() => Promise<SuggestionsWidgetData['items']>) | null = null;

  /** Phase 6 recommendations, set once the intelligence service exists. */
  setSuggestions(fn: () => Promise<SuggestionsWidgetData['items']>) {
    this.suggestions = fn;
  }

  /** The dashboard with the suggestions widget filled in. */
  async getWithSuggestions(now: Date = new Date()): Promise<DashboardResponse> {
    const res = this.get(now);
    const i = res.widgets.findIndex((w) => w.id === 'smart-suggestions' && w.status === 'ready');
    if (i >= 0 && this.suggestions) {
      const items = await this.suggestions();
      res.widgets[i] = {
        id: 'smart-suggestions',
        status: 'ready',
        data: { items: items.slice(0, 4), total: items.length },
      };
    }
    return res;
  }

  constructor(
    private readonly settings: SettingsService,
    private readonly schedules: ScheduleService,
    private readonly tasks: TaskService,
    private readonly finance?: LocalFinance,
    private readonly kitchen: {
      nutrition?: LocalNutritionService;
      mealPlans?: LocalMealPlanService;
      household?: LocalHouseholdService;
      habits?: LocalHabitService;
      sleep?: LocalSleepService;
      health?: LocalHealthService;
    } = {},
  ) {}

  get(now: Date = new Date()): DashboardResponse {
    // V2 widgets that need the server (partner, shared money, wellness) aren't offered here.
    const layout = this.settings.layout().filter((i) => !getWidgetDefinition(i.id).serverOnly);
    const visible = new Set(layout.filter((i) => i.visible).map((i) => i.id));
    return {
      generatedAt: now.toISOString(),
      timezone: TZ,
      currency: APP_CURRENCY,
      owner: { displayName: this.settings.displayName() },
      layout,
      widgets: DASHBOARD_WIDGETS.filter((def) => visible.has(def.id)).map((def) =>
        this.build(def, now),
      ),
    };
  }

  private build(def: DashboardWidgetDefinition, now: Date): DashboardWidgetPayload {
    const notYet = {
      id: def.id,
      status: 'not_implemented' as const,
      availableInPhase: def.phase,
      phaseName: PHASES[def.phase],
    };
    if (!isWidgetImplemented(def.id)) return notYet;
    try {
      switch (def.id) {
        case 'schedule-today':
          return { id: 'schedule-today', status: 'ready', data: this.scheduleToday(now) };
        case 'tasks-progress':
          return { id: 'tasks-progress', status: 'ready', data: this.tasksProgress(now) };
        case 'weekly-productivity':
          return { id: 'weekly-productivity', status: 'ready', data: this.weeklyProductivity(now) };
        case 'daily-allowance':
          if (!this.finance) return notYet;
          return {
            id: 'daily-allowance',
            status: 'ready',
            data: this.finance.budgets.dailyAllowance(now),
          };
        case 'monthly-budget':
          if (!this.finance) return notYet;
          return {
            id: 'monthly-budget',
            status: 'ready',
            data: this.finance.budgets.monthlyBudget(now),
          };
        case 'upcoming-bills':
          if (!this.finance) return notYet;
          return { id: 'upcoming-bills', status: 'ready', data: this.finance.bills.upcoming(now) };
        case 'savings-progress':
          if (!this.finance) return notYet;
          return { id: 'savings-progress', status: 'ready', data: this.finance.savings.progress() };
        case 'smart-suggestions':
          // Filled in by withSuggestions(): recommendations are read asynchronously.
          return { id: 'smart-suggestions', status: 'ready', data: { items: [], total: 0 } };
        case 'wellness-reminders':
          if (!this.kitchen.health) return notYet;
          return {
            id: 'wellness-reminders',
            status: 'ready',
            data: this.kitchen.health.widget(now),
          };
        case 'sleep-summary':
          if (!this.kitchen.sleep) return notYet;
          return { id: 'sleep-summary', status: 'ready', data: this.kitchen.sleep.widget(now) };
        case 'habit-completion':
          if (!this.kitchen.habits) return notYet;
          return { id: 'habit-completion', status: 'ready', data: this.kitchen.habits.widget(now) };
        case 'household-reminders':
          if (!this.kitchen.household) return notYet;
          return {
            id: 'household-reminders',
            status: 'ready',
            data: this.kitchen.household.todayWidget(now),
          };
        case 'planned-meals':
          if (!this.kitchen.mealPlans) return notYet;
          return {
            id: 'planned-meals',
            status: 'ready',
            data: this.kitchen.mealPlans.todayWidget(now),
          };
        case 'nutrition-today':
          if (!this.kitchen.nutrition) return notYet;
          return {
            id: 'nutrition-today',
            status: 'ready',
            data: this.kitchen.nutrition.todayWidget(now),
          };
        default:
          return notYet;
      }
    } catch {
      return {
        id: def.id,
        status: 'error',
        message: 'This widget could not be loaded. Please try again.',
      };
    }
  }

  scheduleToday(now: Date): ScheduleTodayWidgetData {
    const date = todayLocal(now, TZ);
    const { occurrences } = this.schedules.listOccurrences(date, addDays(date, 1));
    const items = occurrences.map((o) => ({
      occurrenceId: o.id,
      scheduleId: o.scheduleId,
      title: o.title,
      kind: o.kind,
      routinePeriod: o.routinePeriod,
      startAt: o.startAt,
      endAt: o.endAt,
      allDay: o.allDay,
      category: o.category,
      conflict: o.conflictsWith.length > 0,
      routineProgress: o.routine
        ? { completed: o.routine.completedCount, total: o.routine.totalCount }
        : null,
    }));
    const next = items.find((i) => !i.allDay && new Date(i.endAt).getTime() > now.getTime());
    return { date, items, nextUpId: next?.occurrenceId ?? null };
  }

  tasksProgress(now: Date): TasksProgressWidgetData {
    const date = todayLocal(now, TZ);
    const dayStart = startOfLocalDay(date, TZ).getTime();
    const dayEnd = startOfLocalDay(addDays(date, 1), TZ).getTime();
    const all = this.tasks.all();
    const inDay = (d: Date | null) => !!d && d.getTime() >= dayStart && d.getTime() < dayEnd;

    const dueToday = all.filter((t) => inDay(t.dueAt)).length;
    const completedToday = all.filter((t) => inDay(t.completedAt)).length;
    const openCandidates = all.filter(
      (t) => !t.completedAt && t.dueAt && t.dueAt.getTime() < dayEnd,
    );
    const overdue = openCandidates.filter((t) => isTaskOverdue(t, now, TZ));
    const total = completedToday + openCandidates.length;
    const top = [...openCandidates]
      .sort((a, b) => {
        const ao = isTaskOverdue(a, now, TZ) ? 0 : 1;
        const bo = isTaskOverdue(b, now, TZ) ? 0 : 1;
        if (ao !== bo) return ao - bo;
        const pr = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
        if (pr !== 0) return pr;
        return (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0);
      })
      .slice(0, 5)
      .map((t) => this.tasks.toDTO(t, now));

    return {
      date,
      dueToday,
      completedToday,
      overdue: overdue.length,
      percent: total === 0 ? null : Math.round((completedToday / total) * 100),
      top,
    };
  }

  weeklyProductivity(now: Date): WeeklyProductivityWidgetData {
    const today = todayLocal(now, TZ);
    const weekStart = startOfWeek(today, this.settings.weekStartsOn());
    const weekEnd = addDays(weekStart, 7);
    const dates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
    const completed = this.tasks.all().filter((t) => t.completedAt);
    const { occurrences } = this.schedules.listOccurrences(weekStart, weekEnd);

    const days = dates.map((date) => ({
      date,
      tasksCompleted: completed.filter((t) => toLocalDate(t.completedAt!, TZ) === date).length,
      routineStepsCompleted: this.schedules.stepsCompletedOn(date),
      routineStepsPlanned: occurrences
        .filter((o) => o.routine && o.routine.date === date)
        .reduce((sum, o) => sum + (o.routine?.totalCount ?? 0), 0),
    }));
    const soFar = days.filter((d) => d.date <= today);
    const planned = soFar.reduce((sum, d) => sum + d.routineStepsPlanned, 0);
    const done = soFar.reduce((sum, d) => sum + d.routineStepsCompleted, 0);
    return {
      weekStart,
      weekEnd: addDays(weekStart, 6),
      days,
      tasksCompleted: days.reduce((sum, d) => sum + d.tasksCompleted, 0),
      routineCompletionRate: planned === 0 ? null : Math.min(1, done / planned),
    };
  }
}
