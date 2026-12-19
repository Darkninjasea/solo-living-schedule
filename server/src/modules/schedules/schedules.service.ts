import {
  defaultVisibility,
  mayChangeVisibility,
  visibleToCaller,
} from '../../lib/request-scope.ts';
import {
  addDays,
  expandOccurrences,
  findConflictsBetween,
  findOverlaps,
  isSeriesOccurrence,
  recurrenceSignature,
  seriesEndDate,
  startOfLocalDay,
  toLocalDate,
  toLocalTime,
  zonedTimeToUtc,
  type SuggestedSlotDTO,
  todayLocal,
  type ExpandedOccurrence,
  type OccurrenceDTO,
  type OccurrenceException,
  type OccurrencesResponse,
  type RoutineOccurrenceDTO,
  type ScheduleConflictDTO,
  type ActivityStatus,
  type ScheduleDTO,
  type ScheduleMutationResponse,
  type SeriesDefinition,
  type TimedItem,
} from '@sls/shared';
import { scheduleInputSchema, type MoveOccurrenceInput, type ScheduleInput } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import { isUniqueConstraintError } from '../../lib/prisma.ts';
import { sha256Hex } from '../../utils/crypto.ts';
import { AppError } from '../../utils/errors.ts';
import { parseWith } from '../../utils/http.ts';
import { toCategoryDTO, type CategoryService } from '../categories/categories.service.ts';
import {
  dbDateToLocal,
  exceptionsFromRow,
  inputFromRow,
  localDateToDb,
  occurrenceId,
  ruleFromRow,
  ruleToColumns,
  scheduleInclude,
  seriesFromRow,
  timesFromInput,
  toScheduleDTO,
  personRef,
  type ScheduleRow,
} from './schedule-mapping.ts';
import { currentActor } from '../../lib/actor.ts';

const DAY_MS = 86_400_000;
/** How far ahead a recurring series is checked for conflicts. */
export const CONFLICT_HORIZON_DAYS = 90;
/** A single occurrence can be moved at most this far from its original time. */
export const MAX_MOVE_DAYS = 30;
const MAX_CONFLICTS_RETURNED = 5;

export interface ExpandedItem {
  id: string;
  row: ScheduleRow;
  occurrence: ExpandedOccurrence;
}

interface ConflictResult {
  conflicts: ScheduleConflictDTO[];
  count: number;
  /** The new or moved occurrence of the first clash */
  first?: TimedItem;
  exclude: ExcludeOptions;
}

interface ExcludeOptions {
  scheduleId?: string;
  occurrence?: { scheduleId: string; originalStartMs: number };
  /** V2: only what the person shares with their partner (for the partner's views). */
  sharedOnly?: boolean;
}

const duplicateError = (title: string, duplicateOf?: string) =>
  new AppError(
    409,
    'DUPLICATE_SCHEDULE',
    `"${title}" already repeats at this time. Edit the existing series instead of adding it again.`,
    undefined,
    undefined,
    duplicateOf ? { duplicateOf } : undefined,
  );

export class ScheduleService {
  constructor(
    private readonly ctx: AppContext,
    private readonly categories: CategoryService,
  ) {}

  private get timeZone(): string {
    return this.ctx.config.timezone;
  }

  // ── Reading ────────────────────────────────────────────────────────────────

  private async getRow(userId: string, id: string): Promise<ScheduleRow> {
    const row = await this.ctx.prisma.schedule.findFirst({
      where: { id, userId, ...visibleToCaller() },
      include: scheduleInclude,
    });
    if (!row) throw AppError.notFound('Schedule not found');
    return row;
  }

  async get(userId: string, id: string): Promise<ScheduleDTO> {
    return toScheduleDTO(await this.getRow(userId, id));
  }

  /** Series that may have occurrences in the range, including occurrences moved into it. */
  private loadSeriesForRange(
    userId: string,
    rangeStart: Date,
    rangeEnd: Date,
    sharedOnly = false,
  ): Promise<ScheduleRow[]> {
    const slack = MAX_MOVE_DAYS * DAY_MS;
    const earliestUntil = localDateToDb(
      addDays(toLocalDate(rangeStart, this.timeZone), -MAX_MOVE_DAYS - 1),
    );
    return this.ctx.prisma.schedule.findMany({
      where: {
        userId,
        ...(sharedOnly ? { visibility: 'SHARED' as const } : visibleToCaller()),
        OR: [
          { recurrenceFrequency: null, startAt: { lt: rangeEnd }, endAt: { gte: rangeStart } },
          {
            recurrenceFrequency: { not: null },
            startAt: { lt: new Date(rangeEnd.getTime() + slack) },
            OR: [{ recurrenceUntil: null }, { recurrenceUntil: { gte: earliestUntil } }],
          },
        ],
      },
      include: scheduleInclude,
    });
  }

  /** Every occurrence overlapping [rangeStart, rangeEnd), sorted by start. */
  async expandRange(
    userId: string,
    rangeStart: Date,
    rangeEnd: Date,
    exclude: ExcludeOptions = {},
  ): Promise<ExpandedItem[]> {
    const rows = await this.loadSeriesForRange(userId, rangeStart, rangeEnd, exclude.sharedOnly);
    const items: ExpandedItem[] = [];
    for (const row of rows) {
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

  /** Checked-off routine steps for the routine occurrences given, keyed by occurrence id. */
  private async routineProgress(
    userId: string,
    items: ExpandedItem[],
  ): Promise<Map<string, RoutineOccurrenceDTO>> {
    const routines = items.filter((i) => i.row.kind === 'ROUTINE');
    const result = new Map<string, RoutineOccurrenceDTO>();
    if (routines.length === 0) return result;

    const dates = routines.map((i) => toLocalDate(i.occurrence.startAt, i.row.timezone)).sort();
    const stepIds = routines.flatMap((i) => i.row.steps.map((s) => s.id));
    const logs = stepIds.length
      ? await this.ctx.prisma.routineStepLog.findMany({
          where: {
            userId,
            stepId: { in: [...new Set(stepIds)] },
            occurrenceDate: { gte: localDateToDb(dates[0]!), lte: localDateToDb(dates.at(-1)!) },
          },
          select: { stepId: true, occurrenceDate: true },
        })
      : [];
    const done = new Set(logs.map((l) => `${l.stepId}|${dbDateToLocal(l.occurrenceDate)}`));

    for (const item of routines) {
      const date = toLocalDate(item.occurrence.startAt, item.row.timezone);
      const steps = item.row.steps.map((s) => ({
        id: s.id,
        title: s.title,
        durationMinutes: s.durationMinutes,
        position: s.position,
        completed: done.has(`${s.id}|${date}`),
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

  toOccurrenceDTO(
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
      category: row.category ? toCategoryDTO(row.category) : null,
      recurring: row.recurrenceFrequency !== null,
      moved: occurrence.moved,
      reminderMinutes: row.reminderMinutes,
      conflictsWith,
      routine,
      status: row.recurrenceFrequency
        ? (row.occurrenceStates.find(
            (st) => st.originalStart.getTime() === occurrence.originalStart.getTime(),
          )?.status ?? 'PENDING')
        : row.status,
      priority: row.priority,
      createdBy: personRef(row.createdBy),
      updatedBy: personRef(row.updatedBy),
      assignee: personRef(row.assignee),
      visibility: row.visibility,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Occurrences between two local dates (end exclusive), with overlaps and routine progress. */
  async listOccurrences(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<OccurrencesResponse> {
    const items = await this.expandRange(
      userId,
      startOfLocalDay(startDate, this.timeZone),
      startOfLocalDay(endDate, this.timeZone),
    );
    const overlaps = findOverlaps(
      items.map((i) => ({
        id: i.id,
        startAt: i.occurrence.startAt,
        endAt: i.occurrence.endAt,
        allDay: i.row.allDay,
      })),
    );
    const routines = await this.routineProgress(userId, items);
    return {
      start: startDate,
      end: endDate,
      timezone: this.timeZone,
      occurrences: items.map((i) =>
        this.toOccurrenceDTO(i, overlaps.get(i.id) ?? [], routines.get(i.id) ?? null),
      ),
    };
  }

  // ── Conflicts and duplicates ───────────────────────────────────────────────

  private candidatesFor(
    series: SeriesDefinition,
    exceptions: OccurrenceException[],
    allDay: boolean,
    now: Date,
  ): TimedItem[] {
    if (allDay) return [];
    if (!series.rule) return [{ id: 'candidate', startAt: series.startAt, endAt: series.endAt }];
    const windowStart = new Date(
      Math.max(
        series.startAt.getTime(),
        startOfLocalDay(todayLocal(now, this.timeZone), this.timeZone).getTime(),
      ),
    );
    const windowEnd = new Date(windowStart.getTime() + CONFLICT_HORIZON_DAYS * DAY_MS);
    return expandOccurrences(series, windowStart, windowEnd, exceptions).map((o, i) => ({
      id: `candidate-${i}`,
      startAt: o.startAt,
      endAt: o.endAt,
    }));
  }

  private async findConflicts(
    userId: string,
    candidates: TimedItem[],
    exclude: ExcludeOptions,
  ): Promise<ConflictResult> {
    const timed = candidates.filter((c) => !c.allDay);
    if (timed.length === 0) return { conflicts: [], count: 0, exclude };
    const windowStart = new Date(Math.min(...timed.map((c) => c.startAt.getTime())));
    const windowEnd = new Date(Math.max(...timed.map((c) => c.endAt.getTime())));
    const existing = await this.expandRange(userId, windowStart, windowEnd, exclude);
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
      first: pairs[0]?.candidate,
      exclude,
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

  /**
   * Never changes anything silently: overlapping times need an explicit confirmation. The
   * refusal lists what overlaps and (V2) suggests free times of the same length that day.
   */
  private async assertConflictsConfirmed(
    userId: string,
    result: ConflictResult,
    confirmed?: boolean,
  ): Promise<void> {
    if (result.count === 0 || confirmed) return;
    const first = result.conflicts[0]!;
    const others = result.count - 1;
    const suggestions = result.first
      ? await this.freeSlotsNear(userId, result.first, result.exclude)
      : [];
    throw new AppError(
      409,
      'SCHEDULE_CONFLICT',
      `This overlaps with "${first.title}"${others > 0 ? ` and ${others} more` : ''}. Save anyway or pick another time.`,
      undefined,
      undefined,
      { conflicts: result.conflicts, conflictCount: result.count, suggestions },
    );
  }

  /**
   * Up to three free times of the same length on the day of the clash (or the next day), between
   * 6 AM and 10 PM, nearest the time asked for first. Only what the caller can see counts.
   */
  async freeSlotsNear(
    userId: string,
    candidate: TimedItem,
    exclude: ExcludeOptions,
    now: Date = new Date(),
  ): Promise<SuggestedSlotDTO[]> {
    const duration = candidate.endAt.getTime() - candidate.startAt.getTime();
    if (duration <= 0 || duration > 16 * 3_600_000) return [];
    const step = 15 * 60_000;
    const firstDay = toLocalDate(candidate.startAt, this.timeZone);
    for (const offset of [0, 1]) {
      const date = addDays(firstDay, offset);
      const from = zonedTimeToUtc(date, '06:00', this.timeZone).getTime();
      const until = zonedTimeToUtc(date, '22:00', this.timeZone).getTime();
      const busy = (
        await this.expandRange(
          userId,
          startOfLocalDay(date, this.timeZone),
          startOfLocalDay(addDays(date, 1), this.timeZone),
          exclude,
        )
      )
        .filter((i) => !i.row.allDay)
        .map((i) => [i.occurrence.startAt.getTime(), i.occurrence.endAt.getTime()] as const);
      const free: number[] = [];
      for (
        let t = Math.ceil(Math.max(from, now.getTime()) / step) * step;
        t + duration <= until;
        t += step
      ) {
        if (!busy.some(([s, e]) => s < t + duration && e > t)) free.push(t);
      }
      const wanted = candidate.startAt.getTime();
      const picks: number[] = [];
      for (const t of free.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))) {
        if (picks.some((p) => Math.abs(p - t) < duration)) continue;
        picks.push(t);
        if (picks.length === 3) break;
      }
      if (picks.length === 0) continue;
      return picks
        .sort((a, b) => a - b)
        .map((t) => {
          const start = new Date(t);
          const end = new Date(t + duration);
          return {
            startAt: start.toISOString(),
            endAt: end.toISOString(),
            startDate: toLocalDate(start, this.timeZone),
            startTime: toLocalTime(start, this.timeZone),
            endDate: toLocalDate(end, this.timeZone),
            endTime: toLocalTime(end, this.timeZone),
          };
        });
    }
    return [];
  }

  private signatureHash(input: ScheduleInput, startAt: Date, endAt: Date): string | null {
    const signature = recurrenceSignature({
      title: input.title,
      kind: input.kind,
      allDay: input.allDay,
      startAt,
      endAt,
      rule: input.recurrence ?? null,
      timeZone: this.timeZone,
    });
    return signature ? sha256Hex(signature) : null;
  }

  /** Rejects a recurring series identical to an existing one whose dates overlap. */
  private async assertNotDuplicate(
    userId: string,
    signature: string | null,
    series: SeriesDefinition,
    title: string,
    excludeId?: string,
  ): Promise<void> {
    if (!signature) return;
    const candidates = await this.ctx.prisma.schedule.findMany({
      where: {
        userId,
        ...visibleToCaller(),
        recurrenceSignature: signature,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      include: scheduleInclude,
    });
    const newStart = toLocalDate(series.startAt, this.timeZone);
    const newEnd = seriesEndDate(series);
    for (const other of candidates) {
      const otherSeries = seriesFromRow(other);
      const otherStart = toLocalDate(other.startAt, other.timezone);
      const otherEnd = seriesEndDate(otherSeries);
      const overlaps =
        (newEnd === null || otherStart <= newEnd) && (otherEnd === null || newStart <= otherEnd);
      if (overlaps) throw duplicateError(title, other.id);
    }
  }

  // ── Writing ────────────────────────────────────────────────────────────────

  async create(
    userId: string,
    input: ScheduleInput,
    now: Date = new Date(),
  ): Promise<ScheduleMutationResponse> {
    const categoryId = await this.categories.resolve(userId, input.categoryId);
    const { startAt, endAt } = timesFromInput(input, this.timeZone);
    const rule = input.recurrence ?? null;
    const series: SeriesDefinition = { startAt, endAt, timeZone: this.timeZone, rule };
    const signature = this.signatureHash(input, startAt, endAt);

    await this.assertNotDuplicate(userId, signature, series, input.title);
    const conflicts = await this.findConflicts(
      userId,
      this.candidatesFor(series, [], input.allDay, now),
      {},
    );
    await this.assertConflictsConfirmed(userId, conflicts, input.confirmConflicts);

    const isRoutine = input.kind === 'ROUTINE';
    try {
      const row = await this.ctx.prisma.schedule.create({
        data: {
          userId,
          kind: input.kind,
          routinePeriod: isRoutine ? (input.routinePeriod ?? null) : null,
          title: input.title,
          description: input.description ?? null,
          location: input.location ?? null,
          categoryId: categoryId ?? null,
          allDay: input.allDay,
          startAt,
          endAt,
          timezone: this.timeZone,
          ...ruleToColumns(rule),
          recurrenceSignature: signature,
          reminderMinutes: input.reminderMinutes ?? null,
          priority: input.priority,
          assigneeId: input.assigneeId ?? null,
          visibility: defaultVisibility(input.visibility),
          createdById: currentActor(userId),
          updatedById: currentActor(userId),
          ...(isRoutine && input.steps?.length
            ? {
                steps: {
                  create: input.steps.map((s, position) => ({
                    title: s.title,
                    durationMinutes: s.durationMinutes ?? null,
                    position,
                  })),
                },
              }
            : {}),
        },
        include: scheduleInclude,
      });
      return { schedule: toScheduleDTO(row), conflicts: conflicts.conflicts };
    } catch (error) {
      if (isUniqueConstraintError(error)) throw duplicateError(input.title);
      throw error;
    }
  }

  /**
   * Updates the whole series. The patch is merged with the stored series and validated as a
   * whole. Changing the timing or the rule resets single-occurrence changes, because their
   * original times no longer exist.
   */
  /**
   * What a patch would really change, so that permissions depend on actual changes: a dialog that
   * sends every field back unchanged does not count as rescheduling.
   */
  async patchChanges(
    userId: string,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<{ timing: boolean; reminder: boolean; assignee: boolean }> {
    const row = await this.getRow(userId, id);
    const { confirmConflicts: _ignored, ...changes } = patch;
    const merged = parseWith(scheduleInputSchema, { ...inputFromRow(row), ...changes });
    const { startAt, endAt } = timesFromInput(merged, this.timeZone);
    return {
      timing:
        startAt.getTime() !== row.startAt.getTime() ||
        endAt.getTime() !== row.endAt.getTime() ||
        merged.allDay !== row.allDay ||
        JSON.stringify(merged.recurrence ?? null) !== JSON.stringify(ruleFromRow(row) ?? null),
      reminder: (merged.reminderMinutes ?? null) !== row.reminderMinutes,
      assignee: (merged.assigneeId ?? null) !== row.assigneeId,
    };
  }

  async update(
    userId: string,
    id: string,
    patch: Record<string, unknown>,
    now: Date = new Date(),
  ): Promise<ScheduleMutationResponse> {
    const row = await this.getRow(userId, id);
    const { confirmConflicts, ...changes } = patch;
    const merged = parseWith(scheduleInputSchema, { ...inputFromRow(row), ...changes });
    const categoryId = await this.categories.resolve(userId, merged.categoryId);

    const { startAt, endAt } = timesFromInput(merged, this.timeZone);
    const rule = merged.recurrence ?? null;
    const timingChanged =
      startAt.getTime() !== row.startAt.getTime() ||
      endAt.getTime() !== row.endAt.getTime() ||
      merged.allDay !== row.allDay ||
      JSON.stringify(rule ?? null) !== JSON.stringify(ruleFromRow(row) ?? null);
    const exceptions = timingChanged ? [] : exceptionsFromRow(row);
    const series: SeriesDefinition = { startAt, endAt, timeZone: this.timeZone, rule };
    const signature = this.signatureHash(merged, startAt, endAt);

    await this.assertNotDuplicate(userId, signature, series, merged.title, id);
    const conflicts = await this.findConflicts(
      userId,
      this.candidatesFor(series, exceptions, merged.allDay, now),
      {
        scheduleId: id,
      },
    );
    await this.assertConflictsConfirmed(userId, conflicts, confirmConflicts === true);

    const isRoutine = merged.kind === 'ROUTINE';
    try {
      await this.ctx.prisma.$transaction(async (tx) => {
        if (timingChanged) await tx.scheduleException.deleteMany({ where: { scheduleId: id } });

        if (!isRoutine) {
          await tx.routineStep.deleteMany({ where: { scheduleId: id } });
        } else if ('steps' in changes || row.kind !== 'ROUTINE') {
          const incoming = merged.steps ?? [];
          const existingIds = new Set(row.steps.map((s) => s.id));
          const keep = incoming.filter((s) => s.id && existingIds.has(s.id)).map((s) => s.id!);
          await tx.routineStep.deleteMany({ where: { scheduleId: id, id: { notIn: keep } } });
          for (const [position, step] of incoming.entries()) {
            const data = {
              title: step.title,
              durationMinutes: step.durationMinutes ?? null,
              position,
            };
            if (step.id && existingIds.has(step.id)) {
              await tx.routineStep.update({ where: { id: step.id }, data });
            } else {
              await tx.routineStep.create({ data: { ...data, scheduleId: id } });
            }
          }
        }

        await tx.schedule.update({
          where: { id },
          data: {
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
            assigneeId: merged.assigneeId ?? null,
            // Only the owner decides who sees it; a partner's edit keeps it as it was.
            ...(mayChangeVisibility() && merged.visibility
              ? { visibility: merged.visibility }
              : {}),
            updatedById: currentActor(userId),
          },
        });
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) throw duplicateError(merged.title);
      throw error;
    }

    return { schedule: await this.get(userId, id), conflicts: conflicts.conflicts };
  }

  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.ctx.prisma.schedule.deleteMany({
      where: { id, userId, ...visibleToCaller() },
    });
    if (count === 0) throw AppError.notFound('Schedule not found');
  }

  private assertOccurrence(row: ScheduleRow, originalStartMs: number) {
    const exception = row.exceptions.find((e) => e.originalStart.getTime() === originalStartMs);
    if (exception?.status === 'CANCELLED') throw AppError.notFound('That occurrence was deleted');
    if (!exception && !isSeriesOccurrence(seriesFromRow(row), new Date(originalStartMs))) {
      throw AppError.notFound('Occurrence not found');
    }
  }

  /** Reschedules one occurrence (drag and drop). One-off events are simply moved. */
  async moveOccurrence(
    userId: string,
    id: string,
    originalStartMs: number,
    input: MoveOccurrenceInput,
  ): Promise<ScheduleMutationResponse> {
    const row = await this.getRow(userId, id);
    if (!row.allDay && (!input.startTime || !input.endTime)) {
      throw AppError.invalidField(input.startTime ? 'endTime' : 'startTime', 'Time is required');
    }
    const { startAt, endAt } = timesFromInput({ ...input, allDay: row.allDay }, row.timezone);
    if (endAt.getTime() <= startAt.getTime())
      throw AppError.invalidField('endTime', 'End time must be after the start time');
    const candidate: TimedItem = { id: 'candidate', startAt, endAt, allDay: row.allDay };

    if (!row.recurrenceFrequency) {
      if (originalStartMs !== row.startAt.getTime())
        throw AppError.notFound('Occurrence not found');
      const conflicts = await this.findConflicts(userId, [candidate], { scheduleId: id });
      await this.assertConflictsConfirmed(userId, conflicts, input.confirmConflicts);
      await this.ctx.prisma.schedule.update({
        where: { id },
        data: { startAt, endAt, updatedById: currentActor(userId) },
      });
      return { schedule: await this.get(userId, id), conflicts: conflicts.conflicts };
    }

    this.assertOccurrence(row, originalStartMs);
    if (Math.abs(startAt.getTime() - originalStartMs) > MAX_MOVE_DAYS * DAY_MS) {
      throw AppError.invalidField(
        'startDate',
        `Move a single occurrence by at most ${MAX_MOVE_DAYS} days. To change every occurrence, edit the series.`,
      );
    }
    const conflicts = await this.findConflicts(userId, [candidate], {
      occurrence: { scheduleId: id, originalStartMs },
    });
    await this.assertConflictsConfirmed(userId, conflicts, input.confirmConflicts);

    const originalStart = new Date(originalStartMs);
    const duration = row.endAt.getTime() - row.startAt.getTime();
    const backToOriginal =
      startAt.getTime() === originalStartMs && endAt.getTime() === originalStartMs + duration;
    if (backToOriginal) {
      await this.ctx.prisma.scheduleException.deleteMany({
        where: { scheduleId: id, originalStart },
      });
    } else {
      await this.ctx.prisma.scheduleException.upsert({
        where: { scheduleId_originalStart: { scheduleId: id, originalStart } },
        create: { scheduleId: id, originalStart, status: 'MOVED', startAt, endAt },
        update: { status: 'MOVED', startAt, endAt },
      });
    }
    await this.ctx.prisma.schedule.update({
      where: { id },
      data: { updatedById: currentActor(userId) },
    });
    return { schedule: await this.get(userId, id), conflicts: conflicts.conflicts };
  }

  /**
   * Marks one occurrence completed, pending, postponed or cancelled. A cancelled activity stays
   * on the calendar, marked as cancelled (deleting is separate).
   */
  async setOccurrenceStatus(
    userId: string,
    id: string,
    originalStartMs: number,
    status: ActivityStatus,
  ): Promise<ScheduleDTO> {
    const row = await this.getRow(userId, id);
    const actor = currentActor(userId);
    if (!row.recurrenceFrequency) {
      if (originalStartMs !== row.startAt.getTime())
        throw AppError.notFound('Occurrence not found');
      await this.ctx.prisma.schedule.update({
        where: { id },
        data: { status, updatedById: actor },
      });
    } else {
      this.assertOccurrence(row, originalStartMs);
      const originalStart = new Date(originalStartMs);
      await this.ctx.prisma.$transaction([
        this.ctx.prisma.scheduleOccurrenceState.upsert({
          where: { scheduleId_originalStart: { scheduleId: id, originalStart } },
          create: { scheduleId: id, originalStart, status, updatedById: actor },
          update: { status, updatedById: actor },
        }),
        this.ctx.prisma.schedule.update({ where: { id }, data: { updatedById: actor } }),
      ]);
    }
    return this.get(userId, id);
  }

  /** Deletes one occurrence of a series (or the event itself when it does not repeat). */
  async cancelOccurrence(userId: string, id: string, originalStartMs: number): Promise<void> {
    const row = await this.getRow(userId, id);
    if (!row.recurrenceFrequency) {
      if (originalStartMs !== row.startAt.getTime())
        throw AppError.notFound('Occurrence not found');
      await this.remove(userId, id);
      return;
    }
    this.assertOccurrence(row, originalStartMs);
    const originalStart = new Date(originalStartMs);
    await this.ctx.prisma.scheduleException.upsert({
      where: { scheduleId_originalStart: { scheduleId: id, originalStart } },
      create: { scheduleId: id, originalStart, status: 'CANCELLED' },
      update: { status: 'CANCELLED', startAt: null, endAt: null },
    });
  }

  /** Checks a routine step off (or back on) for one day. Idempotent. */
  async setStepCompletion(
    userId: string,
    id: string,
    stepId: string,
    date: string,
    completed: boolean,
    now: Date = new Date(),
  ): Promise<RoutineOccurrenceDTO> {
    const row = await this.getRow(userId, id);
    if (row.kind !== 'ROUTINE') throw AppError.notFound('Routine not found');
    if (!row.steps.some((s) => s.id === stepId)) throw AppError.notFound('Step not found');
    if (date > todayLocal(now, row.timezone)) {
      throw AppError.invalidField('date', "You can't check off a day that hasn't happened yet");
    }

    const dayOccurrences = expandOccurrences(
      seriesFromRow(row),
      startOfLocalDay(date, row.timezone),
      startOfLocalDay(addDays(date, 1), row.timezone),
      exceptionsFromRow(row),
    ).filter((o) => toLocalDate(o.startAt, row.timezone) === date);
    const occurrence = dayOccurrences[0];
    if (!occurrence)
      throw AppError.invalidField('date', 'This routine is not scheduled on that day');

    const occurrenceDate = localDateToDb(date);
    if (completed) {
      await this.ctx.prisma.routineStepLog.createMany({
        data: [{ userId, stepId, occurrenceDate }],
        skipDuplicates: true,
      });
    } else {
      await this.ctx.prisma.routineStepLog.deleteMany({
        where: { userId, stepId, occurrenceDate },
      });
    }

    const item: ExpandedItem = {
      id: occurrenceId(row.id, occurrence.originalStart),
      row,
      occurrence,
    };
    return (await this.routineProgress(userId, [item])).get(item.id)!;
  }
}
