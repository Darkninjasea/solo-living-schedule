import {
  CHORE_EARLY_DAYS,
  addDays,
  choreCategoryName,
  choreDueDates,
  choreOverdueSince,
  describeChoreSchedule,
  maskToWeekdays,
  todayLocal,
  weekdaysToMask,
  zonedTimeToUtc,
  type ChoreAgendaResponse,
  type ChoreCategory,
  type ChoreCompletionDTO,
  type ChoreDTO,
  type ChoreOccurrenceDTO,
  type ChoreSchedule,
  type HouseholdWidgetData,
  type PersonRef,
  choreTurn,
  resolvePermissions,
} from '@sls/shared';
import type {
  ChoreAgendaQuery,
  ChoreCompleteInput,
  ChoreInput,
  ChorePatchInput,
} from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { AppError } from '../../utils/errors.ts';
import { dbDateToLocal, localDateToDb } from '../finance/finance-common.ts';
import type { NewNotification } from '../notifications/notifications.service.ts';
import { currentActor } from '../../lib/actor.ts';

type ChoreRow = Prisma.ChoreGetPayload<object>;

const scheduleOf = (r: ChoreRow): ChoreSchedule => ({
  frequency: r.frequency,
  every: r.every,
  weekdays: maskToWeekdays(r.weekdaysMask),
  dayOfMonth: r.dayOfMonth,
  startDate: dbDateToLocal(r.startDate),
});

/** Completions are looked up this far back, enough for overdue and "last done". */
const LOOKBACK_DAYS = 400;

export class HouseholdService {
  constructor(private readonly ctx: AppContext) {}

  private get tz() {
    return this.ctx.config.timezone;
  }

  private async doneSet(userId: string, from: string, to: string) {
    const rows = await this.ctx.prisma.choreCompletion.findMany({
      where: { userId, dueDate: { gte: localDateToDb(from), lte: localDateToDb(to) } },
      include: { completedBy: { select: { id: true, displayName: true } } },
    });
    const done = new Map<string, Date>();
    const by = new Map<string, PersonRef | null>();
    for (const r of rows) {
      const key = `${r.choreId}|${dbDateToLocal(r.dueDate)}`;
      done.set(key, r.completedAt);
      by.set(
        key,
        r.completedBy ? { id: r.completedBy.id, displayName: r.completedBy.displayName } : null,
      );
    }
    return Object.assign(done, { by });
  }

  /**
   * V2: the active partner of a workspace owner, and whether they may work on the chores. A
   * chore that is the partner's (or their turn) reminds them instead of the owner.
   */
  private async partnerOf(ownerId: string): Promise<{ id: string; mayHelp: boolean } | null> {
    const ws = await this.ctx.prisma.sharedWorkspace.findUnique({
      where: { ownerId },
      include: {
        members: { where: { status: 'ACTIVE' }, select: { userId: true } },
        permissions: { where: { role: 'PARTNER' } },
      },
    });
    const member = ws?.members[0];
    if (!ws || !member) return null;
    return { id: member.userId, mayHelp: resolvePermissions(ws.permissions)['household.manage'] };
  }

  private toDTO(r: ChoreRow, today: string, done: Map<string, Date>): ChoreDTO {
    const dto = this.baseDTO(r, today, done);
    return {
      ...dto,
      nextTurn: dto.nextDue ? choreTurn(r.assignment, scheduleOf(r), dto.nextDue) : null,
    };
  }

  private baseDTO(r: ChoreRow, today: string, done: Map<string, Date>): ChoreDTO {
    const s = scheduleOf(r);
    const isDone = (d: string) => done.has(`${r.id}|${d}`);
    const doneDates = [...done.keys()]
      .filter((k) => k.startsWith(`${r.id}|`))
      .map((k) => k.slice(r.id.length + 1))
      .sort();
    return {
      id: r.id,
      title: r.title,
      category: r.category as ChoreCategory,
      categoryName: choreCategoryName(r.category),
      frequency: r.frequency,
      every: r.every,
      weekdays: s.weekdays,
      dayOfMonth: r.dayOfMonth,
      startDate: s.startDate,
      scheduleText: describeChoreSchedule(s),
      reminderTime: r.reminderTime,
      notes: r.notes,
      active: r.active,
      nextDue: r.active
        ? (choreDueDates(s, today, addDays(today, 366)).find((d) => !isDone(d)) ?? null)
        : null,
      lastDone: doneDates.at(-1) ?? null,
      overdueSince: r.active ? choreOverdueSince(s, today, isDone) : null,
      assignment: r.assignment,
      nextTurn: null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async list(userId: string, now = new Date()): Promise<ChoreDTO[]> {
    const today = todayLocal(now, this.tz);
    const rows = await this.ctx.prisma.chore.findMany({
      where: { userId },
      orderBy: [{ active: 'desc' }, { title: 'asc' }],
    });
    const done = await this.doneSet(userId, addDays(today, -LOOKBACK_DAYS), addDays(today, 366));
    return rows.map((r) => this.toDTO(r, today, done));
  }

  private async row(userId: string, id: string): Promise<ChoreRow> {
    const row = await this.ctx.prisma.chore.findFirst({ where: { id, userId } });
    if (!row) throw AppError.notFound('Chore not found');
    return row;
  }

  private async one(userId: string, id: string, now: Date): Promise<ChoreDTO> {
    const today = todayLocal(now, this.tz);
    const row = await this.row(userId, id);
    const done = await this.doneSet(userId, addDays(today, -LOOKBACK_DAYS), addDays(today, 366));
    return this.toDTO(row, today, done);
  }

  async create(userId: string, input: ChoreInput, now = new Date()): Promise<ChoreDTO> {
    const row = await this.ctx.prisma.chore.create({
      data: {
        userId,
        title: input.title,
        category: input.category,
        frequency: input.frequency,
        every: input.every,
        weekdaysMask: weekdaysToMask(input.weekdays),
        dayOfMonth: input.dayOfMonth,
        startDate: localDateToDb(input.startDate),
        reminderTime: input.reminderTime,
        notes: input.notes ?? null,
        assignment: input.assignment,
      },
    });
    return this.one(userId, row.id, now);
  }

  async update(userId: string, id: string, patch: ChorePatchInput, now = new Date()) {
    const row = await this.row(userId, id);
    const data: Prisma.ChoreUpdateInput = {};
    if (patch.title !== undefined) data.title = patch.title;
    if (patch.category !== undefined) data.category = patch.category;
    if (patch.frequency !== undefined) data.frequency = patch.frequency;
    if (patch.every !== undefined) data.every = patch.every;
    if (patch.weekdays !== undefined) data.weekdaysMask = weekdaysToMask(patch.weekdays);
    if (patch.dayOfMonth !== undefined) data.dayOfMonth = patch.dayOfMonth;
    if (patch.startDate !== undefined) data.startDate = localDateToDb(patch.startDate);
    if (patch.reminderTime !== undefined) data.reminderTime = patch.reminderTime;
    if (patch.notes !== undefined) data.notes = patch.notes ?? null;
    if (patch.assignment !== undefined) data.assignment = patch.assignment;
    if (patch.active !== undefined) data.active = patch.active;
    await this.ctx.prisma.chore.update({ where: { id: row.id }, data });
    return this.one(userId, id, now);
  }

  async remove(userId: string, id: string): Promise<void> {
    const row = await this.row(userId, id);
    await this.ctx.prisma.chore.deleteMany({ where: { id: row.id, userId } });
  }

  async agenda(
    userId: string,
    q: ChoreAgendaQuery,
    now = new Date(),
  ): Promise<ChoreAgendaResponse> {
    const today = todayLocal(now, this.tz);
    const rows = await this.ctx.prisma.chore.findMany({ where: { userId, active: true } });
    const done = await this.doneSet(userId, addDays(q.from, -LOOKBACK_DAYS), q.to);
    const occurrence = (r: ChoreRow, date: string, overdue: boolean): ChoreOccurrenceDTO => {
      const completedAt = done.get(`${r.id}|${date}`) ?? null;
      return {
        choreId: r.id,
        title: r.title,
        category: r.category as ChoreCategory,
        date,
        done: completedAt !== null,
        completedAt: completedAt?.toISOString() ?? null,
        overdue: overdue && completedAt === null,
        turn: choreTurn(r.assignment, scheduleOf(r), date),
        completedBy: done.by.get(`${r.id}|${date}`) ?? null,
      };
    };
    const items: ChoreOccurrenceDTO[] = [];
    const overdue: ChoreOccurrenceDTO[] = [];
    for (const r of rows) {
      const s = scheduleOf(r);
      const since = choreOverdueSince(s, today, (d) => done.has(`${r.id}|${d}`));
      if (since && since < q.from) overdue.push(occurrence(r, since, true));
      for (const date of choreDueDates(s, q.from, q.to)) {
        items.push(occurrence(r, date, date === since));
      }
    }
    const order = (a: ChoreOccurrenceDTO, b: ChoreOccurrenceDTO) =>
      a.date.localeCompare(b.date) || a.title.localeCompare(b.title);
    return { from: q.from, to: q.to, overdue: overdue.sort(order), items: items.sort(order) };
  }

  /** Ticks off one due date. Only real due dates, up to a few days early. Once only. */
  async complete(userId: string, id: string, input: ChoreCompleteInput, now = new Date()) {
    const today = todayLocal(now, this.tz);
    const row = await this.row(userId, id);
    if (choreDueDates(scheduleOf(row), input.date, input.date).length === 0) {
      throw AppError.invalidField('date', 'This chore is not due on that day');
    }
    if (input.date > addDays(today, CHORE_EARLY_DAYS)) {
      throw AppError.invalidField('date', 'That is too far ahead to tick off');
    }
    try {
      await this.ctx.prisma.choreCompletion.create({
        data: {
          userId,
          choreId: row.id,
          dueDate: localDateToDb(input.date),
          note: input.note ?? null,
          completedById: currentActor(userId),
        },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        throw AppError.conflict('Already done for that day');
      }
      throw error;
    }
    return this.one(userId, id, now);
  }

  async undo(userId: string, id: string, date: string, now = new Date()) {
    const row = await this.row(userId, id);
    const { count } = await this.ctx.prisma.choreCompletion.deleteMany({
      where: { choreId: row.id, userId, dueDate: localDateToDb(date) },
    });
    if (count === 0) throw AppError.notFound('Not done for that day');
    return this.one(userId, id, now);
  }

  async history(userId: string, id: string): Promise<ChoreCompletionDTO[]> {
    const row = await this.row(userId, id);
    const rows = await this.ctx.prisma.choreCompletion.findMany({
      where: { choreId: row.id, userId },
      include: { completedBy: { select: { id: true, displayName: true } } },
      orderBy: [{ dueDate: 'desc' }],
      take: 50,
    });
    return rows.map((c) => ({
      id: c.id,
      choreId: c.choreId,
      dueDate: dbDateToLocal(c.dueDate),
      completedAt: c.completedAt.toISOString(),
      note: c.note,
      completedBy: c.completedBy
        ? { id: c.completedBy.id, displayName: c.completedBy.displayName }
        : null,
    }));
  }

  /**
   * A reminder at the chore's time on each due day, unless it's already done. It goes to whoever
   * the chore is for that day: the owner, or (V2) the partner when it's theirs or their turn and
   * they may work on the household. Runs once per account, as the owner of their own chores.
   */
  async notices(userId: string, from: Date, to: Date): Promise<NewNotification[]> {
    const rows = await this.ctx.prisma.chore.findMany({
      where: { userId, active: true, reminderTime: { not: null } },
    });
    if (rows.length === 0) return [];
    const partner = rows.some((r) => r.assignment === 'PARTNER' || r.assignment === 'TAKE_TURNS')
      ? await this.partnerOf(userId)
      : null;
    const first = todayLocal(from, this.tz);
    const last = todayLocal(to, this.tz);
    const done = await this.doneSet(userId, first, last);
    const result: NewNotification[] = [];
    for (const r of rows) {
      for (const date of choreDueDates(scheduleOf(r), first, last)) {
        const at = zonedTimeToUtc(date, r.reminderTime!, this.tz);
        if (at <= from || at > to || done.has(`${r.id}|${date}`)) continue;
        const theirs =
          choreTurn(r.assignment, scheduleOf(r), date) === 'PARTNER' && partner?.mayHelp;
        result.push({
          userId: theirs ? partner!.id : userId,
          type: 'CHORE_REMINDER',
          title: r.title,
          body: `${choreCategoryName(r.category)}, ${theirs ? 'your turn today' : 'due today'}`,
          link: theirs ? '/household?space=workspace' : '/household',
          sourceType: 'chore',
          sourceId: r.id,
          dedupeKey: `chore:${r.id}:${date}`,
          scheduledFor: at,
        });
      }
    }
    return result;
  }

  async todayWidget(userId: string, now: Date): Promise<HouseholdWidgetData> {
    const today = todayLocal(now, this.tz);
    const agenda = await this.agenda(userId, { from: today, to: today }, now);
    return { date: today, today: agenda.items, overdue: agenda.overdue.length };
  }
}
