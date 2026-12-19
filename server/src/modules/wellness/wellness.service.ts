import {
  DEFAULT_ACTIVE_MINUTES_WEEK,
  WELLNESS_DISCLAIMER,
  activeMinutes,
  addDays,
  diffDays,
  exerciseActivityName,
  startOfWeek,
  todayLocal,
  wellnessInsights,
  wellnessTotals,
  zonedTimeToUtc,
  type ExerciseActivity,
  type ExerciseLogDTO,
  type WellnessCheckinDTO,
  type WellnessDay,
  type WellnessGoalsDTO,
  type WellnessTodayResponse,
  type WellnessWeekResponse,
} from '@sls/shared';
import type { CheckinInput, ExerciseInput, WellnessGoalsInput } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { Sealer } from '../../lib/sealed.ts';
import type { SettingsService } from '../settings/settings.service.ts';
import { AppError } from '../../utils/errors.ts';
import { dbDateToLocal, localDateToDb } from '../finance/finance-common.ts';
import type { NewNotification } from '../notifications/notifications.service.ts';

type ExerciseRow = Prisma.ExerciseLogGetPayload<object>;
type CheckinRow = Prisma.WellnessCheckinGetPayload<object>;

/** How far back a check-in or exercise can be logged. */
const MAX_PAST_DAYS = 60;

/**
 * V2: the wellness module. Everything here is personal: there is no shared view, and a partner
 * working in someone's workspace can't open it (partnerGate keeps /wellness owner-only). The
 * journal is sealed with the health-data key.
 */
export class WellnessService {
  private readonly sealer: Sealer;

  constructor(
    private readonly ctx: AppContext,
    private readonly settings: SettingsService,
  ) {
    this.sealer = new Sealer(ctx.config.healthDataKey);
  }

  private get prisma() {
    return this.ctx.prisma;
  }
  private get tz() {
    return this.ctx.config.timezone;
  }

  localToday(now = new Date()): string {
    return todayLocal(now, this.tz);
  }

  private exerciseDTO(r: ExerciseRow): ExerciseLogDTO {
    return {
      id: r.id,
      date: dbDateToLocal(r.date),
      activity: r.activity as ExerciseActivity,
      activityName: exerciseActivityName(r.activity),
      name: r.name,
      minutes: r.minutes,
      intensity: r.intensity,
      notes: r.notes,
      createdAt: r.createdAt.toISOString(),
    };
  }

  private checkinDTO(r: CheckinRow): WellnessCheckinDTO {
    return {
      id: r.id,
      date: dbDateToLocal(r.date),
      mood: r.mood,
      energy: r.energy,
      stress: r.stress,
      journal: r.journalSealed ? this.sealer.open(r.journalSealed) : null,
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  private checkDate(date: string, now: Date) {
    const today = todayLocal(now, this.tz);
    if (date > today) throw AppError.invalidField('date', "That day hasn't come yet");
    if (diffDays(date, today) > MAX_PAST_DAYS) {
      throw AppError.invalidField('date', `Log days within the last ${MAX_PAST_DAYS} days`);
    }
  }

  async goals(userId: string): Promise<WellnessGoalsDTO> {
    const [goal, sleep, nutrition] = await Promise.all([
      this.prisma.wellnessGoal.findUnique({ where: { userId } }),
      this.prisma.sleepGoal.findUnique({ where: { userId }, select: { durationMinutes: true } }),
      this.prisma.nutritionTarget.findUnique({ where: { userId }, select: { waterMl: true } }),
    ]);
    return {
      activeMinutesWeek: goal?.activeMinutesWeek ?? DEFAULT_ACTIVE_MINUTES_WEEK,
      activeDaysWeek: goal?.activeDaysWeek ?? null,
      checkinReminder: goal?.checkinReminder ?? null,
      sleepMinutes: sleep?.durationMinutes ?? null,
      waterMl: nutrition?.waterMl ?? null,
    };
  }

  async setGoals(userId: string, input: WellnessGoalsInput): Promise<WellnessGoalsDTO> {
    const data = {
      activeMinutesWeek: input.activeMinutesWeek,
      activeDaysWeek: input.activeDaysWeek ?? null,
      checkinReminder: input.checkinReminder ?? null,
    };
    await this.prisma.wellnessGoal.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return this.goals(userId);
  }

  async today(userId: string, now = new Date()): Promise<WellnessTodayResponse> {
    const date = todayLocal(now, this.tz);
    const day = localDateToDb(date);
    const [checkin, exercise, water, goals] = await Promise.all([
      this.prisma.wellnessCheckin.findUnique({ where: { userId_date: { userId, date: day } } }),
      this.prisma.exerciseLog.findMany({
        where: { userId, date: day },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.waterLog.aggregate({ where: { userId, date: day }, _sum: { ml: true } }),
      this.goals(userId),
    ]);
    return {
      date,
      checkin: checkin ? this.checkinDTO(checkin) : null,
      exercise: exercise.map((r) => this.exerciseDTO(r)),
      waterMl: water._sum.ml ?? 0,
      goals,
    };
  }

  // ── Exercise ──

  async exercise(userId: string, from: string, to: string): Promise<ExerciseLogDTO[]> {
    const rows = await this.prisma.exerciseLog.findMany({
      where: { userId, date: { gte: localDateToDb(from), lte: localDateToDb(to) } },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((r) => this.exerciseDTO(r));
  }

  async addExercise(
    userId: string,
    input: ExerciseInput,
    now = new Date(),
  ): Promise<ExerciseLogDTO> {
    this.checkDate(input.date, now);
    const row = await this.prisma.exerciseLog.create({
      data: {
        userId,
        date: localDateToDb(input.date),
        activity: input.activity,
        name: input.name ?? null,
        minutes: input.minutes,
        intensity: input.intensity,
        notes: input.notes ?? null,
      },
    });
    return this.exerciseDTO(row);
  }

  async updateExercise(userId: string, id: string, input: ExerciseInput, now = new Date()) {
    this.checkDate(input.date, now);
    const claimed = await this.prisma.exerciseLog.updateMany({
      where: { id, userId },
      data: {
        date: localDateToDb(input.date),
        activity: input.activity,
        name: input.name ?? null,
        minutes: input.minutes,
        intensity: input.intensity,
        notes: input.notes ?? null,
      },
    });
    if (claimed.count === 0) throw AppError.notFound('Exercise not found');
    return this.exerciseDTO(await this.prisma.exerciseLog.findUniqueOrThrow({ where: { id } }));
  }

  async removeExercise(userId: string, id: string): Promise<void> {
    const gone = await this.prisma.exerciseLog.deleteMany({ where: { id, userId } });
    if (gone.count === 0) throw AppError.notFound('Exercise not found');
  }

  // ── Check-ins ──

  async checkins(userId: string, from: string, to: string): Promise<WellnessCheckinDTO[]> {
    const rows = await this.prisma.wellnessCheckin.findMany({
      where: { userId, date: { gte: localDateToDb(from), lte: localDateToDb(to) } },
      orderBy: { date: 'desc' },
    });
    return rows.map((r) => this.checkinDTO(r));
  }

  /** One check-in a day; saving again replaces that day's. */
  async saveCheckin(
    userId: string,
    input: CheckinInput,
    now = new Date(),
  ): Promise<WellnessCheckinDTO> {
    this.checkDate(input.date, now);
    const date = localDateToDb(input.date);
    const data = {
      mood: input.mood,
      energy: input.energy,
      stress: input.stress,
      journalSealed: this.sealer.seal(input.journal ?? null),
    };
    const row = await this.prisma.wellnessCheckin.upsert({
      where: { userId_date: { userId, date } },
      create: { userId, date, ...data },
      update: data,
    });
    return this.checkinDTO(row);
  }

  async removeCheckin(userId: string, date: string): Promise<void> {
    const gone = await this.prisma.wellnessCheckin.deleteMany({
      where: { userId, date: localDateToDb(date) },
    });
    if (gone.count === 0) throw AppError.notFound('No check-in that day');
  }

  // ── The week ──

  async week(
    userId: string,
    start: string | undefined,
    now = new Date(),
  ): Promise<WellnessWeekResponse> {
    const today = todayLocal(now, this.tz);
    const { weekStartsOn } = (await this.settings.getSettings(userId)).settings;
    const first = startOfWeek(start ?? today, weekStartsOn);
    const last = addDays(first, 6);
    const range = { gte: localDateToDb(first), lte: localDateToDb(last) };
    const [sleep, water, exercise, checkins, goals] = await Promise.all([
      this.prisma.sleepLog.findMany({
        where: { userId, date: range },
        select: { date: true, sleepMinutes: true },
      }),
      this.prisma.waterLog.groupBy({
        by: ['date'],
        where: { userId, date: range },
        _sum: { ml: true },
      }),
      this.prisma.exerciseLog.findMany({
        where: { userId, date: range },
        select: { date: true, minutes: true, intensity: true },
      }),
      this.prisma.wellnessCheckin.findMany({
        where: { userId, date: range },
        select: { date: true, mood: true, energy: true, stress: true },
      }),
      this.goals(userId),
    ]);
    const days: WellnessDay[] = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(first, i);
      const nights = sleep.filter((s) => dbDateToLocal(s.date) === date);
      const sessions = exercise.filter((e) => dbDateToLocal(e.date) === date);
      const c = checkins.find((x) => dbDateToLocal(x.date) === date);
      return {
        date,
        sleepMinutes: nights.length ? nights.reduce((a, n) => a + n.sleepMinutes, 0) : null,
        waterMl: water.find((w) => dbDateToLocal(w.date) === date)?._sum.ml ?? 0,
        exerciseMinutes: sessions.reduce((a, s) => a + s.minutes, 0),
        activeMinutes: activeMinutes(sessions),
        mood: c?.mood ?? null,
        energy: c?.energy ?? null,
        stress: c?.stress ?? null,
      };
    });
    const totals = wellnessTotals(days, goals, exercise.length);
    const elapsed = today < first ? 0 : today > last ? 7 : diffDays(first, today) + 1;
    return {
      start: first,
      end: last,
      days,
      goals,
      totals,
      insights: wellnessInsights(days, goals, totals, elapsed),
      disclaimer: WELLNESS_DISCLAIMER,
    };
  }

  /** The daily check-in reminder, at the time chosen, if that day has no check-in yet. */
  async notices(userId: string, from: Date, to: Date): Promise<NewNotification[]> {
    const goal = await this.prisma.wellnessGoal.findUnique({ where: { userId } });
    if (!goal?.checkinReminder) return [];
    const result: NewNotification[] = [];
    for (
      let date = todayLocal(from, this.tz);
      date <= todayLocal(to, this.tz);
      date = addDays(date, 1)
    ) {
      const at = zonedTimeToUtc(date, goal.checkinReminder, this.tz);
      if (at <= from || at > to) continue;
      const done = await this.prisma.wellnessCheckin.findUnique({
        where: { userId_date: { userId, date: localDateToDb(date) } },
        select: { id: true },
      });
      if (done) continue;
      result.push({
        userId,
        type: 'WELLNESS_REMINDER',
        title: 'How are you today?',
        body: 'A 20-second check-in: mood, energy and stress.',
        link: '/wellness#checkin',
        sourceType: 'wellness',
        sourceId: userId,
        dedupeKey: `wellness:checkin:${userId}:${date}`,
        scheduledFor: at,
      });
    }
    return result;
  }
}
