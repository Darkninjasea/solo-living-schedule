/**
 * Phase 5 sleep tracking for the Claude edition, ported from
 * server/src/modules/sleep/sleep.service.ts with the same rules and response shapes.
 *
 * Nights live in month documents. A night's id comes from its date, so logging the same night
 * on two devices at once can only record it once. Notes are kept in the person's private Claude
 * storage; unlike the server edition they are not separately encrypted (see CLAUDE_EDITION.md).
 */
import {
  APP_TIMEZONE,
  EMPTY_FACTORS,
  addDays,
  computeSleepSession,
  parseSleepCsv,
  sleepAnalytics,
  sleepReminderDates,
  todayLocal,
  zonedTimeToUtc,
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
  SleepLogListQuery,
  SleepReminderInput,
  SleepReminderPatchInput,
} from '@sls/validation';
import { ApiError } from '../services/api-error';
import type { SleepImportRow, SleepLogRow, SleepReminderRow } from './records';
import { newId, stableId, type NewNotification } from './services';
import type { LocalStore } from './store';

const TZ = APP_TIMEZONE;
const validation = (path: string, message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, [{ path, message }]);
const notFound = (message: string) => new ApiError(404, 'NOT_FOUND', message);
const DUPLICATE = 'A night is already recorded for this date. Edit it instead.';
const nightId = (date: string) => stableId(`sleep-night:${date}`);

const factorsFrom = (f: SleepFactorsInput): SleepFactors => ({
  caffeineCups: f.caffeineCups ?? null,
  exerciseMinutes: f.exerciseMinutes ?? null,
  stress: f.stress ?? null,
  screenMinutes: f.screenMinutes ?? null,
  lateMeal: f.lateMeal ?? null,
  room: f.room && f.room.length > 0 ? f.room : null,
  alcoholDrinks: f.alcoholDrinks ?? null,
});

const REMINDER_TEXT = {
  BEDTIME: { title: 'Bedtime', body: 'Your bedtime reminder.' },
  WIND_DOWN: { title: 'Time to wind down', body: 'Your wind-down reminder before bed.' },
  WAKE_UP: { title: 'Time to get up', body: 'Your wake-up reminder.' },
} as const;

export class LocalSleepService {
  constructor(private readonly store: LocalStore) {}

  private toDTO(r: SleepLogRow): SleepLogDTO {
    const hasStages = r.remMinutes !== null || r.deepMinutes !== null || r.lightMinutes !== null;
    return {
      id: r.id,
      date: r.date,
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
      notes: r.notes,
      factors: r.factors ?? EMPTY_FACTORS,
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

  private nights(from: string, to: string): SleepLogRow[] {
    return [...this.store.rows.sleeplogs.values()].filter((r) => r.date >= from && r.date <= to);
  }

  private onDate(date: string, exceptId?: string) {
    return [...this.store.rows.sleeplogs.values()].find(
      (r) => r.date === date && r.id !== exceptId,
    );
  }

  list(q: SleepLogListQuery, now = new Date()): SleepLogDTO[] {
    const today = todayLocal(now, TZ);
    return this.nights(q.from ?? addDays(today, -59), q.to ?? today)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .map((r) => this.toDTO(r));
  }

  private row(id: string): SleepLogRow {
    const row = this.store.rows.sleeplogs.get(id);
    if (!row) throw notFound('Sleep record not found');
    return row;
  }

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
    if (t.date > todayLocal(now, TZ)) throw validation('date', "That night hasn't happened yet");
    const result = computeSleepSession(t, TZ);
    if (!result.ok) throw validation(result.path, result.message);
    return result.session;
  }

  async create(input: SleepLogInput, now = new Date()): Promise<SleepLogDTO> {
    const times = {
      date: input.date,
      bedtime: input.bedtime,
      asleepTime: input.asleepTime ?? null,
      wakeTime: input.wakeTime,
      awakeMinutes: input.awakeMinutes ?? null,
    };
    const s = this.session(times, now);
    if (this.onDate(input.date)) throw new ApiError(409, 'CONFLICT', DUPLICATE);
    // A night moved to another date keeps its id, so the date's id may already be taken.
    const sid = nightId(input.date);
    const row: SleepLogRow = {
      id: this.store.rows.sleeplogs.has(sid) ? newId() : sid,
      ...times,
      bedAt: s.bedAt,
      asleepAt: s.asleepAt,
      wakeAt: s.wakeAt,
      inBedMinutes: s.inBedMinutes,
      sleepMinutes: s.sleepMinutes,
      awakenings: input.awakenings ?? null,
      napMinutes: input.napMinutes ?? null,
      quality: input.quality ?? null,
      energy: input.energy ?? null,
      notes: input.notes ?? null,
      factors: input.factors ? factorsFrom(input.factors) : null,
      source: 'USER',
      importId: null,
      remMinutes: null,
      deepMinutes: null,
      lightMinutes: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('sleeplogs', row);
    return this.toDTO(row);
  }

  async update(id: string, patch: SleepLogPatchInput, now = new Date()): Promise<SleepLogDTO> {
    const row = this.row(id);
    const times = {
      date: patch.date ?? row.date,
      bedtime: patch.bedtime ?? row.bedtime,
      asleepTime: patch.asleepTime !== undefined ? (patch.asleepTime ?? null) : row.asleepTime,
      wakeTime: patch.wakeTime ?? row.wakeTime,
      awakeMinutes:
        patch.awakeMinutes !== undefined ? (patch.awakeMinutes ?? null) : row.awakeMinutes,
    };
    const s = this.session(times, now);
    if (this.onDate(times.date, row.id)) throw new ApiError(409, 'CONFLICT', DUPLICATE);
    const next: SleepLogRow = {
      ...row,
      ...times,
      bedAt: s.bedAt,
      asleepAt: s.asleepAt,
      wakeAt: s.wakeAt,
      inBedMinutes: s.inBedMinutes,
      sleepMinutes: s.sleepMinutes,
      updatedAt: now,
    };
    if (patch.awakenings !== undefined) next.awakenings = patch.awakenings ?? null;
    if (patch.napMinutes !== undefined) next.napMinutes = patch.napMinutes ?? null;
    if (patch.quality !== undefined) next.quality = patch.quality ?? null;
    if (patch.energy !== undefined) next.energy = patch.energy ?? null;
    if (patch.notes !== undefined) next.notes = patch.notes ?? null;
    if (patch.factors !== undefined) next.factors = factorsFrom(patch.factors);
    await this.store.put('sleeplogs', next);
    return this.toDTO(next);
  }

  async remove(id: string): Promise<void> {
    this.row(id);
    await this.store.remove('sleeplogs', id);
  }

  // Goal

  goal(): SleepGoalDTO {
    const g = this.store.rows.sleepgoal.get('goal');
    const title = (id: string | null | undefined) =>
      id ? (this.store.rows.schedules.get(id)?.title ?? null) : null;
    // A routine that was deleted no longer counts, as ON DELETE SET NULL does on the server.
    const routine = (id: string | null | undefined) =>
      id && this.store.rows.schedules.get(id)?.kind === 'ROUTINE' ? id : null;
    const windDown = routine(g?.windDownRoutineId);
    const wake = routine(g?.wakeRoutineId);
    return {
      bedtime: g?.bedtime ?? null,
      wakeTime: g?.wakeTime ?? null,
      durationMinutes: g?.durationMinutes ?? null,
      windDownRoutineId: windDown,
      windDownRoutineTitle: title(windDown),
      wakeRoutineId: wake,
      wakeRoutineTitle: title(wake),
    };
  }

  private checkRoutine(id: string | null | undefined, field: string) {
    if (!id) return;
    if (this.store.rows.schedules.get(id)?.kind !== 'ROUTINE') {
      throw validation(field, 'Choose one of your routines');
    }
  }

  async setGoal(input: SleepGoalInput): Promise<SleepGoalDTO> {
    this.checkRoutine(input.windDownRoutineId, 'windDownRoutineId');
    this.checkRoutine(input.wakeRoutineId, 'wakeRoutineId');
    const current = this.goal();
    await this.store.put('sleepgoal', {
      id: 'goal',
      bedtime: input.bedtime !== undefined ? input.bedtime : current.bedtime,
      wakeTime: input.wakeTime !== undefined ? input.wakeTime : current.wakeTime,
      durationMinutes:
        input.durationMinutes !== undefined ? input.durationMinutes : current.durationMinutes,
      windDownRoutineId:
        input.windDownRoutineId !== undefined ? input.windDownRoutineId : current.windDownRoutineId,
      wakeRoutineId:
        input.wakeRoutineId !== undefined ? input.wakeRoutineId : current.wakeRoutineId,
    });
    return this.goal();
  }

  // Reminders

  private reminderDTO(r: SleepReminderRow): SleepReminderDTO {
    return {
      id: r.id,
      kind: r.kind,
      time: r.time,
      weekdays: [...new Set(r.weekdays)].sort((a, b) => a - b),
      enabled: r.enabled,
    };
  }

  reminders(): SleepReminderDTO[] {
    return [...this.store.rows.sleepreminders.values()]
      .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
      .map((r) => this.reminderDTO(r));
  }

  async createReminder(input: SleepReminderInput, now = new Date()): Promise<SleepReminderDTO> {
    if (this.store.rows.sleepreminders.size >= 10) {
      throw validation('kind', 'At most 10 sleep reminders');
    }
    const row: SleepReminderRow = {
      id: newId(),
      kind: input.kind,
      time: input.time,
      weekdays: input.weekdays,
      enabled: input.enabled,
      createdAt: now,
    };
    await this.store.put('sleepreminders', row);
    return this.reminderDTO(row);
  }

  async updateReminder(id: string, patch: SleepReminderPatchInput): Promise<SleepReminderDTO> {
    const row = this.store.rows.sleepreminders.get(id);
    if (!row) throw notFound('Reminder not found');
    const next: SleepReminderRow = {
      ...row,
      ...(patch.time !== undefined && { time: patch.time }),
      ...(patch.weekdays !== undefined && { weekdays: patch.weekdays }),
      ...(patch.enabled !== undefined && { enabled: patch.enabled }),
    };
    await this.store.put('sleepreminders', next);
    return this.reminderDTO(next);
  }

  async removeReminder(id: string): Promise<void> {
    if (!this.store.rows.sleepreminders.has(id)) throw notFound('Reminder not found');
    await this.store.remove('sleepreminders', id);
  }

  /** Reminders at their time on their days, for the reminders loop. */
  notices(from: Date, to: Date): NewNotification[] {
    const first = todayLocal(from, TZ);
    const last = todayLocal(to, TZ);
    const result: NewNotification[] = [];
    for (const r of this.store.rows.sleepreminders.values()) {
      if (!r.enabled) continue;
      for (const date of sleepReminderDates(r.weekdays, first, last)) {
        const at = zonedTimeToUtc(date, r.time, TZ);
        if (at <= from || at > to) continue;
        result.push({
          type: 'SLEEP_REMINDER',
          title: REMINDER_TEXT[r.kind].title,
          body: REMINDER_TEXT[r.kind].body,
          link: '/sleep',
          dedupeKey: `sleep:${r.id}:${date}`,
          scheduledFor: at,
        });
      }
    }
    return result;
  }

  // Analytics

  analytics(now = new Date()): SleepAnalyticsResponse {
    const today = todayLocal(now, TZ);
    const goal = this.goal();
    const analytics = sleepAnalytics(
      this.nights(addDays(today, -59), today).map((r) => ({
        date: r.date,
        bedAt: r.bedAt,
        wakeAt: r.wakeAt,
        inBedMinutes: r.inBedMinutes,
        sleepMinutes: r.sleepMinutes,
        quality: r.quality,
        energy: r.energy,
        napMinutes: r.napMinutes,
        factors: r.factors,
      })),
      goal,
      today,
      TZ,
    );
    return { ...analytics, goalSettings: goal };
  }

  widget(now: Date): SleepWidgetData {
    const a = this.analytics(now);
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

  private importDTO(r: SleepImportRow): SleepImportDTO {
    return {
      id: r.id,
      sourceName: r.sourceName,
      fileName: r.fileName,
      records: r.records,
      skipped: r.skipped,
      createdAt: r.createdAt.toISOString(),
    };
  }

  imports(): SleepImportDTO[] {
    return [...this.store.rows.sleepimports.values()]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((r) => this.importDTO(r));
  }

  async importCsv(input: SleepImportInput, now = new Date()): Promise<SleepImportResponse> {
    const today = todayLocal(now, TZ);
    const parsed = parseSleepCsv(input.content);
    const skipped = [...parsed.errors];
    const existing = new Set([...this.store.rows.sleeplogs.values()].map((r) => r.date));
    const importId = newId();
    const rows: SleepLogRow[] = [];
    for (const row of parsed.rows) {
      if (row.date > today) {
        skipped.push({ row: row.row, reason: 'The date is in the future' });
        continue;
      }
      if (existing.has(row.date)) {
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
        TZ,
      );
      if (!s.ok) {
        skipped.push({ row: row.row, reason: s.message });
        continue;
      }
      existing.add(row.date);
      const sid = nightId(row.date);
      rows.push({
        id: this.store.rows.sleeplogs.has(sid) ? newId() : sid,
        date: row.date,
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
        napMinutes: null,
        quality: row.quality,
        energy: null,
        notes: row.notes,
        factors: null,
        source: 'IMPORT',
        importId,
        remMinutes: row.remMinutes,
        deepMinutes: row.deepMinutes,
        lightMinutes: row.lightMinutes,
        createdAt: now,
        updatedAt: now,
      });
    }
    if (rows.length === 0) {
      throw validation('content', skipped[0]?.reason ?? 'No nights to import');
    }
    const log: SleepImportRow = {
      id: importId,
      sourceName: input.sourceName,
      fileName: input.fileName,
      records: rows.length,
      skipped: skipped.length,
      createdAt: now,
    };
    // The import is recorded first, so nights are never left without the import that removes them.
    await this.store.put('sleepimports', log);
    await this.store.putManyMonthly('sleeplogs', rows);
    return { import: this.importDTO(log), created: rows.length, skipped };
  }

  /** Deletes the import and every night it created. */
  async removeImport(id: string): Promise<void> {
    if (!this.store.rows.sleepimports.has(id)) throw notFound('Import not found');
    const ids = [...this.store.rows.sleeplogs.values()]
      .filter((r) => r.importId === id)
      .map((r) => r.id);
    await this.store.removeManyMonthly('sleeplogs', ids);
    await this.store.remove('sleepimports', id);
  }
}
