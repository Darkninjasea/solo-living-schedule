/**
 * Phase 4 habits and goals for the Claude edition, ported from
 * server/src/modules/habits/habits.service.ts with the same rules and response shapes.
 * Check-ins and goal entries live in month documents; a check-in's id comes from the habit and
 * the day, so there is never more than one per day.
 */
import {
  APP_TIMEZONE,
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
  habitCompletionPercent,
  parseLocalDate,
  parseQuantity,
  startOfWeek,
  todayLocal,
  type CheckinStatus,
  type GoalDTO,
  type GoalDetailResponse,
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
import { ApiError } from '../services/api-error';
import type { GoalEntryRow, GoalRow, HabitRow } from './records';
import { newId, stableId, type SettingsService } from './services';
import type { LocalStore } from './store';

const TZ = APP_TIMEZONE;
const validation = (path: string, message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, [{ path, message }]);
const checkinId = (habitId: string, date: string) => stableId(`habit:${habitId}:${date}`);
const ruleOf = (r: HabitRow): HabitRule => ({
  target: r.target,
  timesPerWeek: r.timesPerWeek,
  restWeekdays: r.restWeekdays,
  startDate: r.startDate,
});

export class LocalHabitService {
  constructor(
    private readonly store: LocalStore,
    private readonly settings: SettingsService,
  ) {}

  private checkins(habitId: string): Map<string, CheckinStatus> {
    const map = new Map<string, CheckinStatus>();
    for (const c of this.store.rows.habitlog.values()) {
      if (c.habitId === habitId) map.set(c.date, c.status);
    }
    return map;
  }

  private habitDTO(r: HabitRow, today: string): HabitDTO {
    const rule = ruleOf(r);
    const checkins = this.checkins(r.id);
    const weekStartsOn = this.settings.weekStartsOn();
    const routine = r.routineId ? this.store.rows.schedules.get(r.routineId) : undefined;
    return {
      id: r.id,
      name: r.name,
      area: r.area as HabitArea,
      areaName: habitAreaName(r.area),
      target: r.target,
      timesPerWeek: r.timesPerWeek,
      restWeekdays: r.restWeekdays,
      startDate: r.startDate,
      ruleText: describeHabitRule(rule),
      routineId: routine ? r.routineId : null,
      routineTitle: routine?.title ?? null,
      notes: r.notes,
      archived: r.archived,
      today: habitDayState(rule, today, today, checkins.get(today)),
      streak: habitStreaks(rule, checkins, today, weekStartsOn),
      week: habitWeekProgress(rule, checkins, today, weekStartsOn),
      // Measured habits and reminders need the self-hosted edition.
      unit: null,
      dailyTarget: null,
      todayAmount: null,
      weekAmount: null,
      reminderTime: null,
      percent30: habitCompletionPercent(rule, checkins, today),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  habits(now: Date = new Date()): HabitDTO[] {
    const today = todayLocal(now, TZ);
    return [...this.store.rows.habits.values()]
      .sort(
        (a, b) =>
          Number(a.archived) - Number(b.archived) || a.createdAt.getTime() - b.createdAt.getTime(),
      )
      .map((r) => this.habitDTO(r, today));
  }

  private habitRow(id: string): HabitRow {
    const row = this.store.rows.habits.get(id);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Habit not found');
    return row;
  }

  private checkRoutine(routineId: string | null | undefined) {
    if (!routineId) return;
    const s = this.store.rows.schedules.get(routineId);
    if (!s || s.kind !== 'ROUTINE') throw validation('routineId', 'Choose one of your routines');
  }

  async createHabit(input: HabitInput, now: Date = new Date()): Promise<HabitDTO> {
    this.checkRoutine(input.routineId);
    const row: HabitRow = {
      id: newId(),
      name: input.name,
      area: input.area,
      target: input.target,
      timesPerWeek: input.target === 'WEEKLY' ? input.timesPerWeek : 7,
      restWeekdays: input.target === 'DAILY' ? [...new Set(input.restWeekdays)].sort() : [],
      startDate: input.startDate,
      routineId: input.routineId,
      notes: input.notes ?? null,
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('habits', row);
    return this.habitDTO(row, todayLocal(now, TZ));
  }

  async updateHabit(id: string, patch: HabitPatchInput, now: Date = new Date()): Promise<HabitDTO> {
    const row = this.habitRow(id);
    this.checkRoutine(patch.routineId);
    const next: HabitRow = { ...row, updatedAt: now };
    if (patch.name !== undefined) next.name = patch.name;
    if (patch.area !== undefined) next.area = patch.area;
    if (patch.target !== undefined) next.target = patch.target;
    if (patch.timesPerWeek !== undefined) next.timesPerWeek = patch.timesPerWeek;
    if (patch.restWeekdays !== undefined)
      next.restWeekdays = [...new Set(patch.restWeekdays)].sort();
    if (patch.startDate !== undefined) next.startDate = patch.startDate;
    if (patch.routineId !== undefined) next.routineId = patch.routineId;
    if (patch.notes !== undefined) next.notes = patch.notes ?? null;
    if (patch.archived !== undefined) next.archived = patch.archived;
    await this.store.put('habits', next);
    return this.habitDTO(next, todayLocal(now, TZ));
  }

  /** Its check-ins stay in their month documents, unseen (as with chores). */
  async removeHabit(id: string): Promise<void> {
    this.habitRow(id);
    await this.store.remove('habits', id);
    for (const g of this.store.rows.goals.values()) {
      if (g.habitId === id) await this.store.put('goals', { ...g, habitId: null });
    }
  }

  async checkin(id: string, input: HabitCheckinInput, now: Date = new Date()): Promise<HabitDTO> {
    const today = todayLocal(now, TZ);
    const row = this.habitRow(id);
    if (input.date > today) throw validation('date', "That day hasn't come yet");
    if (input.date < row.startDate) throw validation('date', 'That is before the habit started');
    const cid = checkinId(row.id, input.date);
    if (input.status === null || input.status === undefined) {
      if (this.store.rows.habitlog.has(cid)) await this.store.remove('habitlog', cid);
    } else {
      await this.store.put('habitlog', {
        id: cid,
        habitId: row.id,
        date: input.date,
        status: input.status,
      });
    }
    return this.habitDTO(row, today);
  }

  /** Day states of one habit from..to (inclusive), for reports. */
  days(id: string, from: string, to: string, now: Date = new Date()) {
    const today = todayLocal(now, TZ);
    const row = this.habitRow(id);
    const checkins = this.checkins(row.id);
    const rule = ruleOf(row);
    const out: Array<{ date: string; state: ReturnType<typeof habitDayState> }> = [];
    for (let date = from; date <= to; date = addDays(date, 1)) {
      out.push({ date, state: habitDayState(rule, date, today, checkins.get(date)) });
    }
    return out;
  }

  calendar(id: string, month: string, now: Date = new Date()): HabitCalendarResponse {
    const today = todayLocal(now, TZ);
    const row = this.habitRow(id);
    const { year, month: m } = parseLocalDate(`${month}-01`);
    const checkins = this.checkins(row.id);
    const rule = ruleOf(row);
    const days = Array.from({ length: daysInMonth(year, m) }, (_, i) => {
      const date = addDays(`${month}-01`, i);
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

  widget(now: Date): HabitWidgetData {
    const habits = this.habits(now).filter((h) => !h.archived);
    return {
      date: todayLocal(now, TZ),
      habits: habits.map((h) => ({
        id: h.id,
        name: h.name,
        today: h.today,
        streak: h.streak.current,
        unit: h.streak.unit,
      })),
      doneToday: habits.filter((h) => h.today === 'DONE').length,
      dueToday: habits.filter((h) => h.today === 'OPEN' || h.today === 'DONE').length,
    };
  }

  // ── Goals ──────────────────────────────────────────────────────────────────

  private progressIn(g: GoalRow, from: string, to: string): number {
    let total = 0;
    for (const e of this.store.rows.goallog.values()) {
      if (e.goalId === g.id && e.date >= from && e.date <= to) total += e.amount;
    }
    if (g.habitId && this.store.rows.habits.has(g.habitId)) {
      for (const c of this.store.rows.habitlog.values()) {
        if (c.habitId === g.habitId && c.status === 'DONE' && c.date >= from && c.date <= to) {
          total += 1000;
        }
      }
    }
    return total;
  }

  private goalDTO(g: GoalRow, today: string): GoalDTO {
    const { from, to } = goalPeriodRange(
      g.period,
      g.startDate,
      today,
      this.settings.weekStartsOn(),
    );
    const progress = this.progressIn(g, from < g.startDate ? g.startDate : from, to);
    const habit = g.habitId ? this.store.rows.habits.get(g.habitId) : undefined;
    return {
      id: g.id,
      title: g.title,
      unit: g.unit,
      target: formatQuantity(g.target),
      period: g.period,
      startDate: g.startDate,
      deadline: g.deadline,
      habitId: habit ? g.habitId : null,
      habitName: habit?.name ?? null,
      notes: g.notes,
      archived: g.archived,
      progress: formatQuantity(progress),
      percent: Math.min(100, Math.floor((progress * 100) / g.target)),
      reached: progress >= g.target,
      daysLeft: g.deadline ? daysUntil(today, g.deadline) : null,
      createdAt: g.createdAt.toISOString(),
      updatedAt: g.updatedAt.toISOString(),
    };
  }

  goals(now: Date = new Date()): GoalDTO[] {
    const today = todayLocal(now, TZ);
    return [...this.store.rows.goals.values()]
      .sort(
        (a, b) =>
          Number(a.archived) - Number(b.archived) || a.createdAt.getTime() - b.createdAt.getTime(),
      )
      .map((g) => this.goalDTO(g, today));
  }

  private goalRow(id: string): GoalRow {
    const row = this.store.rows.goals.get(id);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Goal not found');
    return row;
  }

  goal(id: string, now: Date = new Date()): GoalDetailResponse {
    const today = todayLocal(now, TZ);
    const g = this.goalRow(id);
    const history: GoalDetailResponse['history'] = [];
    if (g.period !== 'TOTAL') {
      const weekStart = startOfWeek(today, this.settings.weekStartsOn());
      for (let i = 0; i < 8; i++) {
        const from = g.period === 'DAILY' ? addDays(today, -i) : addDays(weekStart, -7 * i);
        const to = g.period === 'DAILY' ? from : addDays(from, 6);
        if (to < g.startDate) break;
        const p = this.progressIn(g, from < g.startDate ? g.startDate : from, to);
        history.push({ from, to, progress: formatQuantity(p), reached: p >= g.target });
      }
    }
    const entries = [...this.store.rows.goallog.values()]
      .filter((e) => e.goalId === g.id)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 50)
      .map((e) => ({
        id: e.id,
        goalId: e.goalId,
        date: e.date,
        amount: formatQuantity(e.amount),
        note: e.note,
        createdAt: e.createdAt.toISOString(),
      }));
    return { goal: this.goalDTO(g, today), entries, history };
  }

  private checkHabit(habitId: string | null | undefined) {
    if (habitId && !this.store.rows.habits.has(habitId)) {
      throw validation('habitId', 'Choose one of your habits');
    }
  }

  async createGoal(input: GoalInput, now: Date = new Date()): Promise<GoalDTO> {
    this.checkHabit(input.habitId);
    const row: GoalRow = {
      id: newId(),
      title: input.title,
      unit: input.unit,
      target: parseQuantity(input.target),
      period: input.period,
      startDate: input.startDate,
      deadline: input.deadline,
      habitId: input.habitId,
      notes: input.notes ?? null,
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('goals', row);
    return this.goalDTO(row, todayLocal(now, TZ));
  }

  async updateGoal(id: string, patch: GoalPatchInput, now: Date = new Date()): Promise<GoalDTO> {
    const row = this.goalRow(id);
    this.checkHabit(patch.habitId);
    const next: GoalRow = { ...row, updatedAt: now };
    if (patch.title !== undefined) next.title = patch.title;
    if (patch.unit !== undefined) next.unit = patch.unit;
    if (patch.target !== undefined) next.target = parseQuantity(patch.target);
    if (patch.period !== undefined) next.period = patch.period;
    if (patch.startDate !== undefined) next.startDate = patch.startDate;
    if (patch.deadline !== undefined) next.deadline = patch.deadline;
    if (patch.habitId !== undefined) next.habitId = patch.habitId;
    if (patch.notes !== undefined) next.notes = patch.notes ?? null;
    if (patch.archived !== undefined) next.archived = patch.archived;
    await this.store.put('goals', next);
    return this.goalDTO(next, todayLocal(now, TZ));
  }

  async removeGoal(id: string): Promise<void> {
    this.goalRow(id);
    await this.store.remove('goals', id);
  }

  async addEntry(id: string, input: GoalEntryInput, now: Date = new Date()) {
    const g = this.goalRow(id);
    if (input.date > todayLocal(now, TZ)) throw validation('date', "That day hasn't come yet");
    const entry: GoalEntryRow = {
      id: newId(),
      goalId: g.id,
      date: input.date,
      amount: parseQuantity(input.amount),
      note: input.note ?? null,
      createdAt: now,
    };
    await this.store.put('goallog', entry);
    return this.goal(id, now);
  }

  async removeEntry(entryId: string, now: Date = new Date()) {
    const entry = this.store.rows.goallog.get(entryId);
    if (!entry) throw new ApiError(404, 'NOT_FOUND', 'Entry not found');
    await this.store.remove('goallog', entryId);
    return this.goal(entry.goalId, now);
  }
}
