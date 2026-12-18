import {
  EMPTY_FACTORS,
  addDays,
  computeSleepSession,
  maskToWeekdays,
  parseSleepCsv,
  sleepAnalytics,
  sleepReminderDates,
  todayLocal,
  weekdaysToMask,
  zonedTimeToUtc,
  type RoomCondition,
  type SleepAnalyticsResponse,
  type SleepFactors,
  type SleepGoalDTO,
  type SleepImportDTO,
  type SleepImportResponse,
  type SleepLogDTO,
  type SleepReminderDTO,
  type SleepWidgetData,
} from '@sls/shared';
import type {
  SleepFactorsInput,
  SleepGoalInput,
  SleepImportInput,
  SleepLogInput,
  SleepLogPatchInput,
  SleepReminderInput,
  SleepReminderPatchInput,
} from '@sls/validation';
import type { AppContext } from '../../context.ts';
import { Prisma } from '../../lib/prisma.ts';
import { Sealer } from '../../lib/sealed.ts';
import { AppError } from '../../utils/errors.ts';
import { dbDateToLocal, localDateToDb } from '../finance/finance-common.ts';
import type { NewNotification } from '../notifications/notifications.service.ts';

const logInclude = { factors: true } satisfies Prisma.SleepLogInclude;
type LogRow = Prisma.SleepLogGetPayload<{ include: typeof logInclude }>;

const factorsOf = (f: LogRow['factors']): SleepFactors =>
  f
    ? {
        caffeineCups: f.caffeineCups,
        exerciseMinutes: f.exerciseMinutes,
        stress: f.stress,
        screenMinutes: f.screenMinutes,
        lateMeal: f.lateMeal,
        room: (f.room as RoomCondition[] | null) ?? null,
        alcoholDrinks: f.alcoholDrinks,
      }
    : EMPTY_FACTORS;

const factorData = (f: SleepFactorsInput) => ({
  caffeineCups: f.caffeineCups ?? null,
  exerciseMinutes: f.exerciseMinutes ?? null,
  stress: f.stress ?? null,
  screenMinutes: f.screenMinutes ?? null,
  lateMeal: f.lateMeal ?? null,
  room: f.room && f.room.length > 0 ? f.room : Prisma.DbNull,
  alcoholDrinks: f.alcoholDrinks ?? null,
});

const REMINDER_TEXT = {
  BEDTIME: { title: 'Bedtime', body: 'Your bedtime reminder.' },
  WIND_DOWN: { title: 'Time to wind down', body: 'Your wind-down reminder before bed.' },
  WAKE_UP: { title: 'Time to get up', body: 'Your wake-up reminder.' },
} as const;

export class SleepService {
  private readonly sealer: Sealer;

  constructor(private readonly ctx: AppContext) {
    this.sealer = new Sealer(ctx.config.healthDataKey);
  }

  private get tz() {
    return this.ctx.config.timezone;
  }

  toDTO(r: LogRow): SleepLogDTO {
    const hasStages = r.remMinutes !== null || r.deepMinutes !== null || r.lightMinutes !== null;
    return {
      id: r.id,
      date: dbDateToLocal(r.date),
      bedtime: r.bedtime,
      asleepTime: r.asleepTime,
      wakeTime: r.wakeTime,
      bedAt: r.bedAt.toISOString(),
      wakeAt: r.wakeAt.toISOString(),
      inBedMinutes: r.inBedMinutes,
      sleepMinutes: r.sleepMinutes,
      awakenings: r.awakenings,
      awakeMinutes: r.awakeMinutes,
      napMinutes: r.napMinutes,
      quality: r.quality,
      energy: r.energy,
      notes: this.sealer.open(r.notesSealed),
      factors: factorsOf(r.factors),
      source: r.source,
      importId: r.importId,
      stages:
        r.source === 'IMPORT' && hasStages
          ? { remMinutes: r.remMinutes, deepMinutes: r.deepMinutes, lightMinutes: r.lightMinutes }
          : null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async list(userId: string, q: { from?: string; to?: string }, now = new Date()) {
    const today = todayLocal(now, this.tz);
    const rows = await this.ctx.prisma.sleepLog.findMany({
      where: {
        userId,
        date: {
          gte: localDateToDb(q.from ?? addDays(today, -59)),
          lte: localDateToDb(q.to ?? today),
        },
      },
      include: logInclude,
      orderBy: [{ date: 'desc' }],
    });
    return rows.map((r) => this.toDTO(r));
  }

  private async row(userId: string, id: string): Promise<LogRow> {
    const row = await this.ctx.prisma.sleepLog.findFirst({
      where: { id, userId },
      include: logInclude,
    });
    if (!row) throw AppError.notFound('Sleep record not found');
    return row;
  }

  /** Validates the times as a whole and computes the night. */
  private session(
    t: {
      date: string;
      bedtime: string;
      asleepTime: string | null;
      wakeTime: string;
      awakeMinutes: number | null;
    },
    now: Date,
  ) {
    if (t.date > todayLocal(now, this.tz)) {
      throw AppError.invalidField('date', "That night hasn't happened yet");
    }
    const result = computeSleepSession(t, this.tz);
    if (!result.ok) throw AppError.invalidField(result.path, result.message);
    return result.session;
  }

  private duplicate(error: unknown): never {
    if ((error as { code?: string }).code === 'P2002') {
      throw AppError.conflict('A night is already recorded for this date. Edit it instead.');
    }
    throw error;
  }

  async create(userId: string, input: SleepLogInput, now = new Date()): Promise<SleepLogDTO> {
    const times = {
      date: input.date,
      bedtime: input.bedtime,
      asleepTime: input.asleepTime ?? null,
      wakeTime: input.wakeTime,
      awakeMinutes: input.awakeMinutes ?? null,
    };
    const s = this.session(times, now);
    try {
      const row = await this.ctx.prisma.sleepLog.create({
        data: {
          userId,
          date: localDateToDb(input.date),
          bedtime: input.bedtime,
          asleepTime: times.asleepTime,
          wakeTime: input.wakeTime,
          bedAt: s.bedAt,
          asleepAt: s.asleepAt,
          wakeAt: s.wakeAt,
          inBedMinutes: s.inBedMinutes,
          sleepMinutes: s.sleepMinutes,
          awakenings: input.awakenings ?? null,
          awakeMinutes: times.awakeMinutes,
          napMinutes: input.napMinutes ?? null,
          quality: input.quality ?? null,
          energy: input.energy ?? null,
          notesSealed: this.sealer.seal(input.notes ?? null),
          ...(input.factors && { factors: { create: factorData(input.factors) } }),
        },
        include: logInclude,
      });
      return this.toDTO(row);
    } catch (error) {
      this.duplicate(error);
    }
  }

  async update(userId: string, id: string, patch: SleepLogPatchInput, now = new Date()) {
    const row = await this.row(userId, id);
    const times = {
      date: patch.date ?? dbDateToLocal(row.date),
      bedtime: patch.bedtime ?? row.bedtime,
      asleepTime: patch.asleepTime !== undefined ? (patch.asleepTime ?? null) : row.asleepTime,
      wakeTime: patch.wakeTime ?? row.wakeTime,
      awakeMinutes:
        patch.awakeMinutes !== undefined ? (patch.awakeMinutes ?? null) : row.awakeMinutes,
    };
    const s = this.session(times, now);
    const data: Prisma.SleepLogUpdateInput = {
      date: localDateToDb(times.date),
      bedtime: times.bedtime,
      asleepTime: times.asleepTime,
      wakeTime: times.wakeTime,
      awakeMinutes: times.awakeMinutes,
      bedAt: s.bedAt,
      asleepAt: s.asleepAt,
      wakeAt: s.wakeAt,
      inBedMinutes: s.inBedMinutes,
      sleepMinutes: s.sleepMinutes,
    };
    if (patch.awakenings !== undefined) data.awakenings = patch.awakenings ?? null;
    if (patch.napMinutes !== undefined) data.napMinutes = patch.napMinutes ?? null;
    if (patch.quality !== undefined) data.quality = patch.quality ?? null;
    if (patch.energy !== undefined) data.energy = patch.energy ?? null;
    if (patch.notes !== undefined) data.notesSealed = this.sealer.seal(patch.notes ?? null);
    if (patch.factors !== undefined) {
      const f = factorData(patch.factors);
      data.factors = { upsert: { create: f, update: f } };
    }
    try {
      const updated = await this.ctx.prisma.sleepLog.update({
        where: { id: row.id },
        data,
        include: logInclude,
      });
      return this.toDTO(updated);
    } catch (error) {
      this.duplicate(error);
    }
  }

  async remove(userId: string, id: string): Promise<void> {
    const row = await this.row(userId, id);
    await this.ctx.prisma.sleepLog.deleteMany({ where: { id: row.id, userId } });
  }

  // Goal

  async goal(userId: string): Promise<SleepGoalDTO> {
    const g = await this.ctx.prisma.sleepGoal.findUnique({
      where: { userId },
      include: {
        windDownRoutine: { select: { title: true } },
        wakeRoutine: { select: { title: true } },
      },
    });
    return {
      bedtime: g?.bedtime ?? null,
      wakeTime: g?.wakeTime ?? null,
      durationMinutes: g?.durationMinutes ?? null,
      windDownRoutineId: g?.windDownRoutineId ?? null,
      windDownRoutineTitle: g?.windDownRoutine?.title ?? null,
      wakeRoutineId: g?.wakeRoutineId ?? null,
      wakeRoutineTitle: g?.wakeRoutine?.title ?? null,
    };
  }

  private async checkRoutine(userId: string, id: string | null | undefined, field: string) {
    if (!id) return;
    const s = await this.ctx.prisma.schedule.findFirst({ where: { id, userId, kind: 'ROUTINE' } });
    if (!s) throw AppError.invalidField(field, 'Choose one of your routines');
  }

  async setGoal(userId: string, input: SleepGoalInput): Promise<SleepGoalDTO> {
    await this.checkRoutine(userId, input.windDownRoutineId, 'windDownRoutineId');
    await this.checkRoutine(userId, input.wakeRoutineId, 'wakeRoutineId');
    const data = {
      ...(input.bedtime !== undefined && { bedtime: input.bedtime }),
      ...(input.wakeTime !== undefined && { wakeTime: input.wakeTime }),
      ...(input.durationMinutes !== undefined && { durationMinutes: input.durationMinutes }),
      ...(input.windDownRoutineId !== undefined && { windDownRoutineId: input.windDownRoutineId }),
      ...(input.wakeRoutineId !== undefined && { wakeRoutineId: input.wakeRoutineId }),
    };
    await this.ctx.prisma.sleepGoal.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return this.goal(userId);
  }

  // Reminders

  private reminderDTO(r: Prisma.SleepReminderGetPayload<object>): SleepReminderDTO {
    return {
      id: r.id,
      kind: r.kind,
      time: r.time,
      weekdays: maskToWeekdays(r.weekdaysMask),
      enabled: r.enabled,
    };
  }

  async reminders(userId: string): Promise<SleepReminderDTO[]> {
    const rows = await this.ctx.prisma.sleepReminder.findMany({
      where: { userId },
      orderBy: [{ time: 'asc' }],
    });
    return rows.map((r) => this.reminderDTO(r));
  }

  async createReminder(userId: string, input: SleepReminderInput) {
    const count = await this.ctx.prisma.sleepReminder.count({ where: { userId } });
    if (count >= 10) throw AppError.invalidField('kind', 'At most 10 sleep reminders');
    const row = await this.ctx.prisma.sleepReminder.create({
      data: {
        userId,
        kind: input.kind,
        time: input.time,
        weekdaysMask: weekdaysToMask(input.weekdays),
        enabled: input.enabled,
      },
    });
    return this.reminderDTO(row);
  }

  async updateReminder(userId: string, id: string, patch: SleepReminderPatchInput) {
    const row = await this.ctx.prisma.sleepReminder.findFirst({ where: { id, userId } });
    if (!row) throw AppError.notFound('Reminder not found');
    const updated = await this.ctx.prisma.sleepReminder.update({
      where: { id: row.id },
      data: {
        ...(patch.time !== undefined && { time: patch.time }),
        ...(patch.weekdays !== undefined && { weekdaysMask: weekdaysToMask(patch.weekdays) }),
        ...(patch.enabled !== undefined && { enabled: patch.enabled }),
      },
    });
    return this.reminderDTO(updated);
  }

  async removeReminder(userId: string, id: string): Promise<void> {
    const { count } = await this.ctx.prisma.sleepReminder.deleteMany({ where: { id, userId } });
    if (count === 0) throw AppError.notFound('Reminder not found');
  }

  /** Reminders at their time on their days, for the reminders job. */
  async notices(userId: string, from: Date, to: Date): Promise<NewNotification[]> {
    const rows = await this.ctx.prisma.sleepReminder.findMany({ where: { userId, enabled: true } });
    const result: NewNotification[] = [];
    const first = todayLocal(from, this.tz);
    const last = todayLocal(to, this.tz);
    for (const r of rows) {
      for (const date of sleepReminderDates(maskToWeekdays(r.weekdaysMask), first, last)) {
        const at = zonedTimeToUtc(date, r.time, this.tz);
        if (at <= from || at > to) continue;
        result.push({
          userId,
          type: 'SLEEP_REMINDER',
          title: REMINDER_TEXT[r.kind].title,
          body: REMINDER_TEXT[r.kind].body,
          link: '/sleep',
          sourceType: 'sleep-reminder',
          sourceId: r.id,
          dedupeKey: `sleep:${r.id}:${date}`,
          scheduledFor: at,
        });
      }
    }
    return result;
  }

  // Analytics

  async analytics(userId: string, now = new Date()): Promise<SleepAnalyticsResponse> {
    const today = todayLocal(now, this.tz);
    const [rows, goal] = await Promise.all([
      this.ctx.prisma.sleepLog.findMany({
        where: {
          userId,
          date: { gte: localDateToDb(addDays(today, -59)), lte: localDateToDb(today) },
        },
        include: logInclude,
      }),
      this.goal(userId),
    ]);
    const analytics = sleepAnalytics(
      rows.map((r) => ({
        date: dbDateToLocal(r.date),
        bedAt: r.bedAt,
        wakeAt: r.wakeAt,
        inBedMinutes: r.inBedMinutes,
        sleepMinutes: r.sleepMinutes,
        quality: r.quality,
        energy: r.energy,
        napMinutes: r.napMinutes,
        factors: r.factors ? factorsOf(r.factors) : null,
      })),
      goal,
      today,
      this.tz,
    );
    return { ...analytics, goalSettings: goal };
  }

  async widget(userId: string, now: Date): Promise<SleepWidgetData> {
    const a = await this.analytics(userId, now);
    return {
      date: a.today,
      lastNight: a.lastNight
        ? { sleepMinutes: a.lastNight.sleepMinutes, inBedMinutes: a.lastNight.inBedMinutes }
        : null,
      weekAvgSleepMinutes: a.week.avgSleepMinutes,
      nights: a.week.nights,
      bedtimeSpreadMinutes: a.consistency.bedtimeSpreadMinutes,
      goalMinutes: a.goal.durationMinutes,
    };
  }

  // Imports

  private importDTO(r: Prisma.SleepImportLogGetPayload<object>): SleepImportDTO {
    return {
      id: r.id,
      sourceName: r.sourceName,
      fileName: r.fileName,
      records: r.records,
      skipped: r.skipped,
      createdAt: r.createdAt.toISOString(),
    };
  }

  async imports(userId: string): Promise<SleepImportDTO[]> {
    const rows = await this.ctx.prisma.sleepImportLog.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }],
    });
    return rows.map((r) => this.importDTO(r));
  }

  /**
   * Imports nights from a CSV file. Rows that can't be read, nights in the future and dates that
   * already have a night are skipped with a reason; nothing is overwritten.
   */
  async importCsv(
    userId: string,
    input: SleepImportInput,
    now = new Date(),
  ): Promise<SleepImportResponse> {
    const today = todayLocal(now, this.tz);
    const parsed = parseSleepCsv(input.content);
    const skipped = [...parsed.errors];
    const existing = new Set(
      (
        await this.ctx.prisma.sleepLog.findMany({
          where: { userId, date: { in: parsed.rows.map((r) => localDateToDb(r.date)) } },
          select: { date: true },
        })
      ).map((r) => dbDateToLocal(r.date)),
    );
    const seen = new Set<string>();
    const toCreate: Prisma.SleepLogCreateManyInput[] = [];
    for (const row of parsed.rows) {
      if (row.date > today) {
        skipped.push({ row: row.row, reason: 'The date is in the future' });
        continue;
      }
      if (existing.has(row.date) || seen.has(row.date)) {
        skipped.push({ row: row.row, reason: 'A night is already recorded for this date' });
        continue;
      }
      const s = computeSleepSession(
        {
          date: row.date,
          bedtime: row.bedtime,
          asleepTime: row.asleepTime,
          wakeTime: row.wakeTime,
          awakeMinutes: row.awakeMinutes,
        },
        this.tz,
      );
      if (!s.ok) {
        skipped.push({ row: row.row, reason: s.message });
        continue;
      }
      seen.add(row.date);
      toCreate.push({
        userId,
        date: localDateToDb(row.date),
        bedtime: row.bedtime,
        asleepTime: row.asleepTime,
        wakeTime: row.wakeTime,
        bedAt: s.session.bedAt,
        asleepAt: s.session.asleepAt,
        wakeAt: s.session.wakeAt,
        inBedMinutes: s.session.inBedMinutes,
        sleepMinutes: s.session.sleepMinutes,
        awakenings: row.awakenings,
        awakeMinutes: row.awakeMinutes,
        quality: row.quality,
        notesSealed: this.sealer.seal(row.notes),
        source: 'IMPORT',
        remMinutes: row.remMinutes,
        deepMinutes: row.deepMinutes,
        lightMinutes: row.lightMinutes,
      });
    }
    if (toCreate.length === 0) {
      throw AppError.invalidField('content', skipped[0]?.reason ?? 'No nights to import');
    }
    const log = await this.ctx.prisma.$transaction(async (tx) => {
      const created = await tx.sleepImportLog.create({
        data: {
          userId,
          sourceName: input.sourceName,
          fileName: input.fileName,
          records: 0,
          skipped: 0,
        },
      });
      const { count } = await tx.sleepLog.createMany({
        data: toCreate.map((r) => ({ ...r, importId: created.id })),
        skipDuplicates: true,
      });
      return tx.sleepImportLog.update({
        where: { id: created.id },
        data: { records: count, skipped: skipped.length + (toCreate.length - count) },
      });
    });
    return { import: this.importDTO(log), created: log.records, skipped };
  }

  /** Deletes the import and every night it created. */
  async removeImport(userId: string, id: string): Promise<void> {
    const { count } = await this.ctx.prisma.sleepImportLog.deleteMany({ where: { id, userId } });
    if (count === 0) throw AppError.notFound('Import not found');
  }
}
