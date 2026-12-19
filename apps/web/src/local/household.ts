/**
 * Phase 4 household chores for the Claude edition, ported from
 * server/src/modules/household/household.service.ts with the same rules and response shapes.
 * Ticked-off due dates live in month documents; each one's id comes from the chore and the
 * date, so ticking it on two devices can only record it once.
 */
import {
  APP_TIMEZONE,
  CHORE_EARLY_DAYS,
  addDays,
  choreCategoryName,
  choreDueDates,
  choreOverdueSince,
  describeChoreSchedule,
  todayLocal,
  zonedTimeToUtc,
  type ChoreAgendaResponse,
  type ChoreCategory,
  type ChoreCompletionDTO,
  type ChoreDTO,
  type ChoreOccurrenceDTO,
  type ChoreSchedule,
  type HouseholdWidgetData,
} from '@sls/shared';
import type {
  ChoreAgendaQuery,
  ChoreCompleteInput,
  ChoreInput,
  ChorePatchInput,
} from '@sls/validation';
import { ApiError } from '../services/api-error';
import type { ChoreRow } from './records';
import { newId, stableId, type NewNotification } from './services';
import type { LocalStore } from './store';

const TZ = APP_TIMEZONE;
const validation = (path: string, message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, [{ path, message }]);
const doneId = (choreId: string, date: string) => stableId(`chore-done:${choreId}:${date}`);

const scheduleOf = (r: ChoreRow): ChoreSchedule => ({
  frequency: r.frequency,
  every: r.every,
  weekdays: r.weekdays,
  dayOfMonth: r.dayOfMonth,
  startDate: r.startDate,
});

export class LocalHouseholdService {
  constructor(private readonly store: LocalStore) {}

  private done(choreId: string, date: string) {
    return this.store.rows.chorelog.get(doneId(choreId, date)) ?? null;
  }

  private toDTO(r: ChoreRow, today: string): ChoreDTO {
    const s = scheduleOf(r);
    const isDone = (d: string) => this.done(r.id, d) !== null;
    const last = [...this.store.rows.chorelog.values()]
      .filter((c) => c.choreId === r.id)
      .map((c) => c.date)
      .sort()
      .at(-1);
    return {
      id: r.id,
      title: r.title,
      category: r.category as ChoreCategory,
      categoryName: choreCategoryName(r.category),
      frequency: r.frequency,
      every: r.every,
      weekdays: s.weekdays,
      dayOfMonth: r.dayOfMonth,
      startDate: r.startDate,
      scheduleText: describeChoreSchedule(s),
      reminderTime: r.reminderTime,
      notes: r.notes,
      active: r.active,
      nextDue: r.active
        ? (choreDueDates(s, today, addDays(today, 366)).find((d) => !isDone(d)) ?? null)
        : null,
      lastDone: last ?? null,
      overdueSince: r.active ? choreOverdueSince(s, today, isDone) : null,
      // One person's edition: always "either of you", nobody else's turn.
      assignment: 'ANYONE',
      nextTurn: null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  list(now: Date = new Date()): ChoreDTO[] {
    const today = todayLocal(now, TZ);
    return [...this.store.rows.chores.values()]
      .sort((a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title))
      .map((r) => this.toDTO(r, today));
  }

  private row(id: string): ChoreRow {
    const row = this.store.rows.chores.get(id);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Chore not found');
    return row;
  }

  async create(input: ChoreInput, now: Date = new Date()): Promise<ChoreDTO> {
    const row: ChoreRow = {
      id: newId(),
      title: input.title,
      category: input.category,
      frequency: input.frequency,
      every: input.every,
      weekdays: [...new Set(input.weekdays)].sort(),
      dayOfMonth: input.dayOfMonth,
      startDate: input.startDate,
      reminderTime: input.reminderTime,
      notes: input.notes ?? null,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put('chores', row);
    return this.toDTO(row, todayLocal(now, TZ));
  }

  async update(id: string, patch: ChorePatchInput, now: Date = new Date()): Promise<ChoreDTO> {
    const row = this.row(id);
    const next: ChoreRow = { ...row, updatedAt: now };
    if (patch.title !== undefined) next.title = patch.title;
    if (patch.category !== undefined) next.category = patch.category;
    if (patch.frequency !== undefined) next.frequency = patch.frequency;
    if (patch.every !== undefined) next.every = patch.every;
    if (patch.weekdays !== undefined) next.weekdays = [...new Set(patch.weekdays)].sort();
    if (patch.dayOfMonth !== undefined) next.dayOfMonth = patch.dayOfMonth;
    if (patch.startDate !== undefined) next.startDate = patch.startDate;
    if (patch.reminderTime !== undefined) next.reminderTime = patch.reminderTime;
    if (patch.notes !== undefined) next.notes = patch.notes ?? null;
    if (patch.active !== undefined) next.active = patch.active;
    await this.store.put('chores', next);
    return this.toDTO(next, todayLocal(now, TZ));
  }

  /**
   * Its ticked-off dates stay in their month documents, unseen: removing them one by one could
   * take hundreds of writes for a daily chore, and nothing reads them without the chore.
   */
  async remove(id: string): Promise<void> {
    this.row(id);
    await this.store.remove('chores', id);
  }

  agenda(q: ChoreAgendaQuery, now: Date = new Date()): ChoreAgendaResponse {
    const today = todayLocal(now, TZ);
    const occurrence = (r: ChoreRow, date: string, overdue: boolean): ChoreOccurrenceDTO => {
      const done = this.done(r.id, date);
      return {
        choreId: r.id,
        title: r.title,
        category: r.category as ChoreCategory,
        date,
        done: done !== null,
        completedAt: done?.completedAt.toISOString() ?? null,
        overdue: overdue && done === null,
        turn: 'ANYONE',
        completedBy: null,
      };
    };
    const items: ChoreOccurrenceDTO[] = [];
    const overdue: ChoreOccurrenceDTO[] = [];
    for (const r of this.store.rows.chores.values()) {
      if (!r.active) continue;
      const s = scheduleOf(r);
      const since = choreOverdueSince(s, today, (d) => this.done(r.id, d) !== null);
      if (since && since < q.from) overdue.push(occurrence(r, since, true));
      for (const date of choreDueDates(s, q.from, q.to))
        items.push(occurrence(r, date, date === since));
    }
    const order = (a: ChoreOccurrenceDTO, b: ChoreOccurrenceDTO) =>
      a.date.localeCompare(b.date) || a.title.localeCompare(b.title);
    return { from: q.from, to: q.to, overdue: overdue.sort(order), items: items.sort(order) };
  }

  async complete(id: string, input: ChoreCompleteInput, now: Date = new Date()): Promise<ChoreDTO> {
    const today = todayLocal(now, TZ);
    const row = this.row(id);
    if (choreDueDates(scheduleOf(row), input.date, input.date).length === 0) {
      throw validation('date', 'This chore is not due on that day');
    }
    if (input.date > addDays(today, CHORE_EARLY_DAYS)) {
      throw validation('date', 'That is too far ahead to tick off');
    }
    if (this.done(row.id, input.date))
      throw new ApiError(409, 'CONFLICT', 'Already done for that day');
    await this.store.put('chorelog', {
      id: doneId(row.id, input.date),
      choreId: row.id,
      date: input.date,
      completedAt: now,
      note: input.note ?? null,
    });
    return this.toDTO(row, today);
  }

  async undo(id: string, date: string, now: Date = new Date()): Promise<ChoreDTO> {
    const row = this.row(id);
    if (!this.done(row.id, date)) throw new ApiError(404, 'NOT_FOUND', 'Not done for that day');
    await this.store.remove('chorelog', doneId(row.id, date));
    return this.toDTO(row, todayLocal(now, TZ));
  }

  history(id: string): ChoreCompletionDTO[] {
    const row = this.row(id);
    return [...this.store.rows.chorelog.values()]
      .filter((c) => c.choreId === row.id)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 50)
      .map((c) => ({
        id: c.id,
        choreId: c.choreId,
        dueDate: c.date,
        completedAt: c.completedAt.toISOString(),
        note: c.note,
        completedBy: null,
      }));
  }

  notices(from: Date, to: Date): NewNotification[] {
    const first = todayLocal(from, TZ);
    const last = todayLocal(to, TZ);
    const result: NewNotification[] = [];
    for (const r of this.store.rows.chores.values()) {
      if (!r.active || !r.reminderTime) continue;
      for (const date of choreDueDates(scheduleOf(r), first, last)) {
        const at = zonedTimeToUtc(date, r.reminderTime, TZ);
        if (at <= from || at > to || this.done(r.id, date)) continue;
        result.push({
          type: 'CHORE_REMINDER',
          title: r.title,
          body: `${choreCategoryName(r.category)}, due today`,
          link: '/household',
          dedupeKey: `chore:${r.id}:${date}`,
          scheduledFor: at,
        });
      }
    }
    return result;
  }

  todayWidget(now: Date): HouseholdWidgetData {
    const today = todayLocal(now, TZ);
    const agenda = this.agenda({ from: today, to: today }, now);
    return { date: today, today: agenda.items, overdue: agenda.overdue.length };
  }
}
