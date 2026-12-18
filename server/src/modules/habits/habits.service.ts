import {
  addDays,
  daysInMonth,
  daysUntil,
  describeHabitRule,
  formatQuantity,
  goalPeriodRange,
  habitAreaName,
  habitDayState,
  habitStreaks,
  habitWeekProgress,
  maskToWeekdays,
  parseLocalDate,
  parseQuantity,
  startOfWeek,
  todayLocal,
  weekdaysToMask,
  type CheckinStatus,
  type DayState,
  type GoalDTO,
  type GoalDetailResponse,
  type GoalEntryDTO,
  type HabitArea,
  type HabitCalendarResponse,
  type HabitDTO,
  type HabitRule,
  type HabitWidgetData,
} from '@sls/shared';
import type {
  GoalEntryInput,
  GoalInput,
  GoalPatchInput,
  HabitCheckinInput,
  HabitInput,
  HabitPatchInput,
} from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { AppError } from '../../utils/errors.ts';
import { dbDateToLocal, localDateToDb } from '../finance/finance-common.ts';
import type { SettingsService } from '../settings/settings.service.ts';

const habitInclude = {
  routine: { select: { id: true, title: true } },
} satisfies Prisma.HabitInclude;
type HabitRow = Prisma.HabitGetPayload<{ include: typeof habitInclude }>;
const goalInclude = { habit: { select: { id: true, name: true } } } satisfies Prisma.GoalInclude;
type GoalRow = Prisma.GoalGetPayload<{ include: typeof goalInclude }>;

const th = (d: Prisma.Decimal) => parseQuantity(d.toFixed(3));
const ruleOf = (r: HabitRow): HabitRule => ({
  target: r.target,
  timesPerWeek: r.timesPerWeek,
  restWeekdays: maskToWeekdays(r.restWeekdaysMask),
  startDate: dbDateToLocal(r.startDate),
});
/** Check-ins are read this far back: enough for streaks of about three years. */
const LOOKBACK_DAYS = 3 * 366 + 7;

export class HabitService {
  constructor(
    private readonly ctx: AppContext,
    private readonly settings: SettingsService,
  ) {}

  private get tz() {
    return this.ctx.config.timezone;
  }

  private async weekStartsOn(userId: string): Promise<0 | 1> {
    return (await this.settings.getSettings(userId)).settings.weekStartsOn;
  }

  private async checkins(userId: string, habitIds: string[], from: string, to: string) {
    const rows = await this.ctx.prisma.habitCheckin.findMany({
      where: {
        userId,
        habitId: { in: habitIds },
        date: { gte: localDateToDb(from), lte: localDateToDb(to) },
      },
    });
    const byHabit = new Map<string, Map<string, CheckinStatus>>();
    for (const id of habitIds) byHabit.set(id, new Map());
    for (const r of rows) byHabit.get(r.habitId)!.set(dbDateToLocal(r.date), r.status);
    return byHabit;
  }

  private habitDTO(
    r: HabitRow,
    checkins: Map<string, CheckinStatus>,
    today: string,
    weekStartsOn: 0 | 1,
  ): HabitDTO {
    const rule = ruleOf(r);
    return {
      id: r.id,
      name: r.name,
      area: r.area as HabitArea,
      areaName: habitAreaName(r.area),
      target: r.target,
      timesPerWeek: r.timesPerWeek,
      restWeekdays: rule.restWeekdays,
      startDate: rule.startDate,
      ruleText: describeHabitRule(rule),
      routineId: r.routine?.id ?? null,
      routineTitle: r.routine?.title ?? null,
      notes: r.notes,
      archived: r.archived,
      today: habitDayState(rule, today, today, checkins.get(today)),
      streak: habitStreaks(rule, checkins, today, weekStartsOn),
      week: habitWeekProgress(rule, checkins, today, weekStartsOn),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async habits(userId: string, now = new Date()): Promise<HabitDTO[]> {
    const today = todayLocal(now, this.tz);
    const weekStartsOn = await this.weekStartsOn(userId);
    const rows = await this.ctx.prisma.habit.findMany({
      where: { userId },
      include: habitInclude,
      orderBy: [{ archived: 'asc' }, { createdAt: 'asc' }],
    });
    const all = await this.checkins(
      userId,
      rows.map((r) => r.id),
      addDays(today, -LOOKBACK_DAYS),
      addDays(today, 7),
    );
    return rows.map((r) => this.habitDTO(r, all.get(r.id)!, today, weekStartsOn));
  }

  private async habitRow(userId: string, id: string): Promise<HabitRow> {
    const row = await this.ctx.prisma.habit.findFirst({
      where: { id, userId },
      include: habitInclude,
    });
    if (!row) throw AppError.notFound('Habit not found');
    return row;
  }

  private async habit(userId: string, id: string, now: Date): Promise<HabitDTO> {
    const today = todayLocal(now, this.tz);
    const row = await this.habitRow(userId, id);
    const all = await this.checkins(
      userId,
      [id],
      addDays(today, -LOOKBACK_DAYS),
      addDays(today, 7),
    );
    return this.habitDTO(row, all.get(id)!, today, await this.weekStartsOn(userId));
  }

  private async checkRoutine(userId: string, routineId: string | null | undefined) {
    if (!routineId) return;
    const routine = await this.ctx.prisma.schedule.findFirst({
      where: { id: routineId, userId, kind: 'ROUTINE' },
    });
    if (!routine) throw AppError.invalidField('routineId', 'Choose one of your routines');
  }

  async createHabit(userId: string, input: HabitInput, now = new Date()): Promise<HabitDTO> {
    await this.checkRoutine(userId, input.routineId);
    const row = await this.ctx.prisma.habit.create({
      data: {
        userId,
        name: input.name,
        area: input.area,
        target: input.target,
        timesPerWeek: input.target === 'WEEKLY' ? input.timesPerWeek : 7,
        restWeekdaysMask: input.target === 'DAILY' ? weekdaysToMask(input.restWeekdays) : 0,
        startDate: localDateToDb(input.startDate),
        routineId: input.routineId,
        notes: input.notes ?? null,
      },
    });
    return this.habit(userId, row.id, now);
  }

  async updateHabit(userId: string, id: string, patch: HabitPatchInput, now = new Date()) {
    const row = await this.habitRow(userId, id);
    await this.checkRoutine(userId, patch.routineId);
    const data: Prisma.HabitUncheckedUpdateInput = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.area !== undefined) data.area = patch.area;
    if (patch.target !== undefined) data.target = patch.target;
    if (patch.timesPerWeek !== undefined) data.timesPerWeek = patch.timesPerWeek;
    if (patch.restWeekdays !== undefined)
      data.restWeekdaysMask = weekdaysToMask(patch.restWeekdays);
    if (patch.startDate !== undefined) data.startDate = localDateToDb(patch.startDate);
    if (patch.routineId !== undefined) data.routineId = patch.routineId;
    if (patch.notes !== undefined) data.notes = patch.notes ?? null;
    if (patch.archived !== undefined) data.archived = patch.archived;
    await this.ctx.prisma.habit.update({ where: { id: row.id }, data });
    return this.habit(userId, id, now);
  }

  async removeHabit(userId: string, id: string): Promise<void> {
    const row = await this.habitRow(userId, id);
    await this.ctx.prisma.habit.deleteMany({ where: { id: row.id, userId } });
  }

  /** Sets one day: done, rest, or nothing. Not in the future, not before the habit started. */
  async checkin(userId: string, id: string, input: HabitCheckinInput, now = new Date()) {
    const today = todayLocal(now, this.tz);
    const row = await this.habitRow(userId, id);
    if (input.date > today) throw AppError.invalidField('date', "That day hasn't come yet");
    if (input.date < dbDateToLocal(row.startDate)) {
      throw AppError.invalidField('date', 'That is before the habit started');
    }
    const date = localDateToDb(input.date);
    if (input.status === null) {
      await this.ctx.prisma.habitCheckin.deleteMany({ where: { habitId: row.id, userId, date } });
    } else {
      await this.ctx.prisma.habitCheckin.upsert({
        where: { habitId_date: { habitId: row.id, date } },
        create: { userId, habitId: row.id, date, status: input.status },
        update: { status: input.status },
      });
    }
    return this.habit(userId, id, now);
  }

  /** Day states of one habit from..to (inclusive), for reports. */
  async days(userId: string, id: string, from: string, to: string, now = new Date()) {
    const today = todayLocal(now, this.tz);
    const row = await this.habitRow(userId, id);
    const checkins = (await this.checkins(userId, [id], from, to)).get(id)!;
    const rule = ruleOf(row);
    const out: Array<{ date: string; state: DayState }> = [];
    for (let date = from; date <= to; date = addDays(date, 1)) {
      out.push({ date, state: habitDayState(rule, date, today, checkins.get(date)) });
    }
    return out;
  }

  async calendar(
    userId: string,
    id: string,
    month: string,
    now = new Date(),
  ): Promise<HabitCalendarResponse> {
    const today = todayLocal(now, this.tz);
    const row = await this.habitRow(userId, id);
    const { year, month: m } = parseLocalDate(`${month}-01`);
    const first = `${month}-01`;
    const last = addDays(first, daysInMonth(year, m) - 1);
    const checkins = (await this.checkins(userId, [id], first, last)).get(id)!;
    const rule = ruleOf(row);
    const days = Array.from({ length: daysInMonth(year, m) }, (_, i) => {
      const date = addDays(first, i);
      return { date, state: habitDayState(rule, date, today, checkins.get(date)) };
    });
    return {
      habitId: id,
      month,
      days,
      done: days.filter((d) => d.state === 'DONE').length,
      rest: days.filter((d) => d.state === 'REST').length,
      missed: days.filter((d) => d.state === 'MISSED').length,
    };
  }

  async widget(userId: string, now: Date): Promise<HabitWidgetData> {
    const today = todayLocal(now, this.tz);
    const habits = (await this.habits(userId, now)).filter((h) => !h.archived);
    const due = habits.filter((h) => h.today === 'OPEN' || h.today === 'DONE');
    return {
      date: today,
      habits: habits.map((h) => ({
        id: h.id,
        name: h.name,
        today: h.today,
        streak: h.streak.current,
        unit: h.streak.unit,
      })),
      doneToday: habits.filter((h) => h.today === 'DONE').length,
      dueToday: due.length,
    };
  }

  // ── Goals ──────────────────────────────────────────────────────────────────

  /** Manual entries in the range, plus one per done day of a linked habit. */
  private async progressIn(
    userId: string,
    row: GoalRow,
    from: string,
    to: string,
  ): Promise<number> {
    const range = { gte: localDateToDb(from), lte: localDateToDb(to) };
    const sum = await this.ctx.prisma.goalEntry.aggregate({
      where: { goalId: row.id, userId, date: range },
      _sum: { amount: true },
    });
    let total = sum._sum.amount ? th(sum._sum.amount) : 0;
    if (row.habitId) {
      const done = await this.ctx.prisma.habitCheckin.count({
        where: { habitId: row.habitId, userId, status: 'DONE', date: range },
      });
      total += done * 1000;
    }
    return total;
  }

  private async goalDTO(
    userId: string,
    row: GoalRow,
    today: string,
    weekStartsOn: 0 | 1,
  ): Promise<GoalDTO> {
    const startDate = dbDateToLocal(row.startDate);
    const { from, to } = goalPeriodRange(row.period, startDate, today, weekStartsOn);
    const progress = await this.progressIn(userId, row, from < startDate ? startDate : from, to);
    const target = th(row.target);
    const deadline = row.deadline ? dbDateToLocal(row.deadline) : null;
    return {
      id: row.id,
      title: row.title,
      unit: row.unit,
      target: formatQuantity(target),
      period: row.period,
      startDate,
      deadline,
      habitId: row.habit?.id ?? null,
      habitName: row.habit?.name ?? null,
      notes: row.notes,
      archived: row.archived,
      progress: formatQuantity(progress),
      percent: Math.min(100, Math.floor((progress * 100) / target)),
      reached: progress >= target,
      daysLeft: deadline ? daysUntil(today, deadline) : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async goals(userId: string, now = new Date()): Promise<GoalDTO[]> {
    const today = todayLocal(now, this.tz);
    const weekStartsOn = await this.weekStartsOn(userId);
    const rows = await this.ctx.prisma.goal.findMany({
      where: { userId },
      include: goalInclude,
      orderBy: [{ archived: 'asc' }, { createdAt: 'asc' }],
    });
    return Promise.all(rows.map((r) => this.goalDTO(userId, r, today, weekStartsOn)));
  }

  private async goalRow(userId: string, id: string): Promise<GoalRow> {
    const row = await this.ctx.prisma.goal.findFirst({
      where: { id, userId },
      include: goalInclude,
    });
    if (!row) throw AppError.notFound('Goal not found');
    return row;
  }

  async goal(userId: string, id: string, now = new Date()): Promise<GoalDetailResponse> {
    const today = todayLocal(now, this.tz);
    const weekStartsOn = await this.weekStartsOn(userId);
    const row = await this.goalRow(userId, id);
    const entries = await this.ctx.prisma.goalEntry.findMany({
      where: { goalId: row.id, userId },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 50,
    });
    const history: GoalDetailResponse['history'] = [];
    if (row.period !== 'TOTAL') {
      const target = th(row.target);
      const startDate = dbDateToLocal(row.startDate);
      for (let i = 0; i < 8; i++) {
        const from =
          row.period === 'DAILY'
            ? addDays(today, -i)
            : addDays(startOfWeek(today, weekStartsOn), -7 * i);
        const to = row.period === 'DAILY' ? from : addDays(from, 6);
        if (to < startDate) break;
        const p = await this.progressIn(userId, row, from < startDate ? startDate : from, to);
        history.push({ from, to, progress: formatQuantity(p), reached: p >= target });
      }
    }
    return {
      goal: await this.goalDTO(userId, row, today, weekStartsOn),
      entries: entries.map((e) => this.entryDTO(e)),
      history,
    };
  }

  private entryDTO(e: Prisma.GoalEntryGetPayload<object>): GoalEntryDTO {
    return {
      id: e.id,
      goalId: e.goalId,
      date: dbDateToLocal(e.date),
      amount: formatQuantity(th(e.amount)),
      note: e.note,
      createdAt: e.createdAt.toISOString(),
    };
  }

  private async checkHabit(userId: string, habitId: string | null | undefined) {
    if (!habitId) return;
    const habit = await this.ctx.prisma.habit.findFirst({ where: { id: habitId, userId } });
    if (!habit) throw AppError.invalidField('habitId', 'Choose one of your habits');
  }

  async createGoal(userId: string, input: GoalInput, now = new Date()) {
    await this.checkHabit(userId, input.habitId);
    const row = await this.ctx.prisma.goal.create({
      data: {
        userId,
        title: input.title,
        unit: input.unit,
        target: input.target,
        period: input.period,
        startDate: localDateToDb(input.startDate),
        deadline: input.deadline ? localDateToDb(input.deadline) : null,
        habitId: input.habitId,
        notes: input.notes ?? null,
      },
    });
    return (await this.goal(userId, row.id, now)).goal;
  }

  async updateGoal(userId: string, id: string, patch: GoalPatchInput, now = new Date()) {
    const row = await this.goalRow(userId, id);
    await this.checkHabit(userId, patch.habitId);
    const data: Prisma.GoalUncheckedUpdateInput = {};
    if (patch.title !== undefined) data.title = patch.title;
    if (patch.unit !== undefined) data.unit = patch.unit;
    if (patch.target !== undefined) data.target = patch.target;
    if (patch.period !== undefined) data.period = patch.period;
    if (patch.startDate !== undefined) data.startDate = localDateToDb(patch.startDate);
    if (patch.deadline !== undefined)
      data.deadline = patch.deadline ? localDateToDb(patch.deadline) : null;
    if (patch.habitId !== undefined) data.habitId = patch.habitId;
    if (patch.notes !== undefined) data.notes = patch.notes ?? null;
    if (patch.archived !== undefined) data.archived = patch.archived;
    await this.ctx.prisma.goal.update({ where: { id: row.id }, data });
    return (await this.goal(userId, id, now)).goal;
  }

  async removeGoal(userId: string, id: string): Promise<void> {
    const row = await this.goalRow(userId, id);
    await this.ctx.prisma.goal.deleteMany({ where: { id: row.id, userId } });
  }

  async addEntry(userId: string, id: string, input: GoalEntryInput, now = new Date()) {
    const row = await this.goalRow(userId, id);
    if (input.date > todayLocal(now, this.tz)) {
      throw AppError.invalidField('date', "That day hasn't come yet");
    }
    await this.ctx.prisma.goalEntry.create({
      data: {
        userId,
        goalId: row.id,
        date: localDateToDb(input.date),
        amount: input.amount,
        note: input.note ?? null,
      },
    });
    return this.goal(userId, id, now);
  }

  async removeEntry(userId: string, entryId: string, now = new Date()) {
    const entry = await this.ctx.prisma.goalEntry.findFirst({ where: { id: entryId, userId } });
    if (!entry) throw AppError.notFound('Entry not found');
    await this.ctx.prisma.goalEntry.delete({ where: { id: entry.id } });
    return this.goal(userId, entry.goalId, now);
  }
}
