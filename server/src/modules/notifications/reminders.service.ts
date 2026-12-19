import {
  describeReminder,
  expandOccurrences,
  formatTime,
  taskOverdueAt,
  toLocalDate,
  toLocalTime,
} from '@sls/shared';
import {
  notificationAllowed,
  parseNotificationPreferences,
  type NotificationType,
} from '@sls/shared';
import type { AppContext } from '../../context.ts';
import type { JobWindow } from '../../services/job-runner.ts';
import {
  exceptionsFromRow,
  scheduleInclude,
  seriesFromRow,
} from '../schedules/schedule-mapping.ts';
import type { BillService } from '../finance/bills.service.ts';
import type { BudgetService } from '../finance/budgets.service.ts';
import type { NewNotification, NotificationService } from './notifications.service.ts';

export interface DispatchResult {
  created: number;
  considered: number;
}

const DAY_MS = 86_400_000;

/**
 * Turns due reminders into notifications. Deterministic and AI-free.
 * Every notification has a dedupe key, so running the same window twice never duplicates
 * anything; that is what makes retries and overlapping windows safe.
 */
/** Any module with time-based notices (inventory expiry, chores, …). */
export interface NoticeSource {
  notices(userId: string, from: Date, to: Date): Promise<NewNotification[]>;
}

export class ReminderService {
  private gate: ((userId: string) => Promise<(type: NotificationType) => boolean>) | null = null;

  /** The owner's automation rules: reminder families switched off are not sent. */
  setGate(gate: (userId: string) => Promise<(type: NotificationType) => boolean>) {
    this.gate = gate;
  }

  constructor(
    private readonly ctx: AppContext,
    private readonly notifications: NotificationService,
    private readonly bills?: BillService,
    private readonly budgets?: BudgetService,
    private readonly sources: NoticeSource[] = [],
  ) {}

  private get timeZone(): string {
    return this.ctx.config.timezone;
  }

  private timeRange(start: Date, end: Date, allDay: boolean): string {
    if (allDay) return 'All day';
    const opts = { timeZone: this.timeZone };
    return `${formatTime(start, opts)} – ${formatTime(end, opts)}`;
  }

  private allowedCache = new Map<string, Promise<(type: NotificationType) => boolean>>();

  /** The automation gate and the person's own notification choices, for one run. */
  private allowedFor(userId: string): Promise<(type: NotificationType) => boolean> {
    let cached = this.allowedCache.get(userId);
    if (!cached) {
      cached = (async () => {
        const allowed = this.gate ? await this.gate(userId) : () => true;
        const settings = await this.ctx.prisma.userSettings.findUnique({
          where: { userId },
          select: { notificationPreferences: true },
        });
        const prefs = parseNotificationPreferences(settings?.notificationPreferences ?? null);
        return (type: NotificationType) => allowed(type) && notificationAllowed(prefs, type);
      })();
      this.allowedCache.set(userId, cached);
    }
    return cached;
  }

  async dispatch({ from, to }: JobWindow): Promise<DispatchResult> {
    this.allowedCache.clear();
    const entries: NewNotification[] = [];
    const users = await this.ctx.prisma.user.findMany({ select: { id: true } });

    for (const { id: userId } of users) {
      const mine: NewNotification[] = [];
      mine.push(...(await this.scheduleReminders(userId, from, to)));
      mine.push(...(await this.taskReminders(userId, from, to)));
      mine.push(...(await this.overdueTasks(userId, from, to)));
      mine.push(...(await this.deadlinesSoon(userId, from, to)));
      if (this.bills) mine.push(...(await this.bills.notices(userId, from, to)));
      if (this.budgets) mine.push(...(await this.budgets.alertNotices(userId, to)));
      for (const source of this.sources) mine.push(...(await source.notices(userId, from, to)));
      if (mine.length === 0) continue;
      // Each person's own choices apply (Settings → Notifications), including to a reminder one
      // account's records send to the other (V2: a chore that's the partner's turn).
      for (const n of mine) {
        if ((await this.allowedFor(n.userId))(n.type)) entries.push(n);
      }
    }
    const created = await this.notifications.createMany(entries);
    return { created, considered: entries.length };
  }

  /** Occurrences whose reminder time (start − minutes) falls in (from, to] and that have not ended. */
  private async scheduleReminders(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<NewNotification[]> {
    const rows = await this.ctx.prisma.schedule.findMany({
      where: { userId, reminderMinutes: { not: null } },
      include: scheduleInclude,
    });
    const result: NewNotification[] = [];

    for (const row of rows) {
      const minutes = row.reminderMinutes ?? 0;
      const lead = minutes * 60_000;
      // Occurrences starting in (from + lead, to + lead] have their reminder in (from, to].
      const startFrom = from.getTime() + lead;
      const startTo = to.getTime() + lead;
      const occurrences = expandOccurrences(
        seriesFromRow(row),
        new Date(startFrom),
        new Date(startTo + 1),
        exceptionsFromRow(row),
      );
      for (const occ of occurrences) {
        const start = occ.startAt.getTime();
        if (start <= startFrom || start > startTo) continue;
        if (occ.endAt.getTime() <= to.getTime()) continue; // already over
        const isRoutine = row.kind === 'ROUTINE';
        const when =
          minutes === 0
            ? 'starts now'
            : `starts in ${describeReminder(minutes).replace(' before', '')}`;
        result.push({
          userId,
          type: isRoutine ? 'ROUTINE_REMINDER' : 'EVENT_REMINDER',
          title: `${row.title} ${when}`,
          body: [this.timeRange(occ.startAt, occ.endAt, row.allDay), row.location]
            .filter(Boolean)
            .join(', '),
          link: `/schedule?view=day&date=${toLocalDate(occ.startAt, row.timezone)}`,
          sourceType: 'schedule',
          sourceId: row.id,
          dedupeKey: `schedule:${row.id}:${start}:${minutes}`,
          scheduledFor: new Date(start - lead),
        });
      }
    }
    return result;
  }

  private async taskReminders(userId: string, from: Date, to: Date): Promise<NewNotification[]> {
    const tasks = await this.ctx.prisma.task.findMany({
      where: { userId, completedAt: null, remindAt: { gt: from, lte: to } },
    });
    return tasks.map((task) => ({
      userId,
      type: 'TASK_REMINDER' as const,
      title: `Reminder: ${task.title}`,
      body: task.dueAt
        ? `Due ${toLocalDate(task.dueAt, this.timeZone)}${task.dueHasTime ? ` at ${toLocalTime(task.dueAt, this.timeZone)}` : ''}`
        : null,
      link: '/tasks',
      sourceType: 'task',
      sourceId: task.id,
      dedupeKey: `task-reminder:${task.id}:${task.remindAt!.getTime()}`,
      scheduledFor: task.remindAt,
    }));
  }

  /** Open tasks whose deadline is now 24 hours away (the notice moment falls in (from, to]). */
  private async deadlinesSoon(userId: string, from: Date, to: Date): Promise<NewNotification[]> {
    const tasks = await this.ctx.prisma.task.findMany({
      where: {
        userId,
        completedAt: null,
        dueAt: { gt: new Date(from.getTime() - DAY_MS), lte: new Date(to.getTime() + 2 * DAY_MS) },
      },
    });
    const result: NewNotification[] = [];
    for (const task of tasks) {
      const deadline = taskOverdueAt(task.dueAt!, task.dueHasTime, this.timeZone);
      const noticeAt = deadline.getTime() - DAY_MS;
      if (noticeAt <= from.getTime() || noticeAt > to.getTime()) continue;
      if (deadline.getTime() <= to.getTime()) continue; // already past
      result.push({
        userId,
        type: 'DEADLINE_SOON',
        title: `Due within 24 hours: ${task.title}`,
        body: `Due ${toLocalDate(task.dueAt!, this.timeZone)}${task.dueHasTime ? ` at ${toLocalTime(task.dueAt!, this.timeZone)}` : ''}`,
        link: '/tasks',
        sourceType: 'task',
        sourceId: task.id,
        dedupeKey: `task-deadline:${task.id}:${task.dueAt!.getTime()}`,
        scheduledFor: new Date(noticeAt),
      });
    }
    return result;
  }

  /** Open tasks that became overdue in (from, to]. Re-dated tasks get a fresh notice. */
  private async overdueTasks(userId: string, from: Date, to: Date): Promise<NewNotification[]> {
    const tasks = await this.ctx.prisma.task.findMany({
      where: {
        userId,
        completedAt: null,
        dueAt: { gt: new Date(from.getTime() - 2 * DAY_MS), lte: to },
      },
    });
    const result: NewNotification[] = [];
    for (const task of tasks) {
      const overdueAt = taskOverdueAt(task.dueAt!, task.dueHasTime, this.timeZone);
      if (overdueAt.getTime() <= from.getTime() || overdueAt.getTime() > to.getTime()) continue;
      result.push({
        userId,
        type: 'TASK_OVERDUE',
        title: `Overdue: ${task.title}`,
        body: `Was due ${toLocalDate(task.dueAt!, this.timeZone)}${task.dueHasTime ? ` at ${toLocalTime(task.dueAt!, this.timeZone)}` : ''}`,
        link: '/tasks',
        sourceType: 'task',
        sourceId: task.id,
        dedupeKey: `task-overdue:${task.id}:${task.dueAt!.getTime()}`,
        scheduledFor: overdueAt,
      });
    }
    return result;
  }
}
