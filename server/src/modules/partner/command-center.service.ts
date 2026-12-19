import { visibleToCaller } from '../../lib/request-scope.ts';
import {
  addDays,
  startOfLocalDay,
  toLocalDate,
  type CommandCenterDTO,
  type OccurrenceDTO,
  type TaskDTO,
} from '@sls/shared';
import type { AppContext } from '../../context.ts';
import type { ScheduleService } from '../schedules/schedules.service.ts';
import { taskInclude, type TaskService } from '../tasks/tasks.service.ts';
import type { AccessContext } from './access.ts';

/** How many open tasks without a due date today the overview lists. */
const OPEN_TASK_LIMIT = 8;

export interface CenterVisibility {
  schedules: boolean;
  /** Days after today (owner, or "View upcoming events") */
  upcoming: boolean;
  tasks: boolean;
  productivity: boolean;
}

/** An occurrence counts as done when marked completed, or when every routine step is ticked. */
export function isDone(o: OccurrenceDTO): boolean {
  if (o.status === 'COMPLETED') return true;
  return Boolean(
    o.routine && o.routine.totalCount > 0 && o.routine.completedCount === o.routine.totalCount,
  );
}

/**
 * The Partner Assistant Command Center: today at a glance, built only from real records and only
 * from what the signed-in person may see.
 */
export class CommandCenterService {
  constructor(
    private readonly ctx: AppContext,
    private readonly schedules: ScheduleService,
    private readonly tasks: TaskService,
  ) {}

  async overview(
    access: AccessContext,
    can: CenterVisibility,
    now: Date = new Date(),
  ): Promise<CommandCenterDTO> {
    const tz = this.ctx.config.timezone;
    const today = toLocalDate(now, tz);
    const ownerId = access.ownerId;

    // One expansion of the calendar for the whole screen: the last 7 days to the day after tomorrow.
    const occurrences =
      can.schedules || can.productivity
        ? (await this.schedules.listOccurrences(ownerId, addDays(today, -6), addDays(today, 2)))
            .occurrences
        : [];
    const [schedule, tasks, reminders, consistency, notes] = await Promise.all([
      can.schedules ? this.scheduleBlock(occurrences, today, can.upcoming, now) : null,
      can.tasks ? this.taskBlock(ownerId, today, now) : null,
      can.schedules || can.tasks ? this.reminders(ownerId, occurrences, today, can, now) : [],
      can.productivity ? this.consistency(ownerId, occurrences, today, now) : null,
      this.noteCounts(access.workspaceId),
    ]);
    return {
      date: today,
      ownerName: access.ownerName,
      schedule,
      tasks,
      reminders,
      consistency,
      notes,
    };
  }

  private async scheduleBlock(
    all: OccurrenceDTO[],
    today: string,
    upcomingDays: boolean,
    now: Date,
  ) {
    const tz = this.ctx.config.timezone;
    const from = startOfLocalDay(today, tz).getTime();
    const until = startOfLocalDay(addDays(today, upcomingDays ? 2 : 1), tz).getTime();
    const items = all.filter(
      (o) => new Date(o.endAt).getTime() > from && new Date(o.startAt).getTime() < until,
    );
    const t = now.getTime();
    const live = items.filter((o) => o.status !== 'CANCELLED');
    const start = (o: OccurrenceDTO) => new Date(o.startAt).getTime();
    const finish = (o: OccurrenceDTO) => new Date(o.endAt).getTime();
    const todayEnd = startOfLocalDay(addDays(today, 1), this.ctx.config.timezone).getTime();
    return {
      current: live.filter((o) => !o.allDay && !isDone(o) && start(o) <= t && finish(o) > t),
      upcoming: live.filter((o) => !isDone(o) && (o.allDay ? start(o) >= todayEnd : start(o) > t)),
      missed: live.filter(
        (o) => !o.allDay && o.status === 'PENDING' && !isDone(o) && finish(o) <= t,
      ),
      completed: live.filter((o) => isDone(o) && start(o) < todayEnd),
    };
  }

  private async taskBlock(ownerId: string, today: string, now: Date) {
    const prisma = this.ctx.prisma;
    const dayStart = startOfLocalDay(today, this.ctx.config.timezone);
    const [open, doneToday] = await Promise.all([
      prisma.task.findMany({
        where: { userId: ownerId, completedAt: null, ...visibleToCaller() },
        include: taskInclude,
        orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
        take: 500,
      }),
      prisma.task.findMany({
        where: { userId: ownerId, completedAt: { gte: dayStart }, ...visibleToCaller() },
        include: taskInclude,
        orderBy: { completedAt: 'desc' },
        take: 50,
      }),
    ]);
    const dtos = open.map((r) => this.tasks.toDTO(r, now));
    const overdue = dtos.filter((d) => d.overdue);
    const dueToday = dtos.filter((d) => !d.overdue && d.dueDate === today);
    const rest = dtos
      .filter((d) => !d.overdue && d.dueDate !== today)
      .sort(byPriorityThenDue)
      .slice(0, OPEN_TASK_LIMIT);
    return {
      overdue,
      dueToday,
      open: rest,
      completedToday: doneToday.map((r) => this.tasks.toDTO(r, now)),
      openCount: dtos.length,
    };
  }

  private async reminders(
    ownerId: string,
    occurrences: OccurrenceDTO[],
    today: string,
    can: CenterVisibility,
    now: Date,
  ): Promise<CommandCenterDTO['reminders']> {
    const t = now.getTime();
    const horizon = t + 24 * 60 * 60 * 1000;
    const out: CommandCenterDTO['reminders'] = [];
    if (can.schedules) {
      for (const o of occurrences) {
        if (o.reminderMinutes === null || o.status !== 'PENDING' || isDone(o)) continue;
        const at = new Date(o.startAt).getTime() - o.reminderMinutes * 60_000;
        // Upcoming days stay hidden from a partner without "View upcoming events".
        if (!can.upcoming && toLocalDate(new Date(o.startAt), this.ctx.config.timezone) !== today)
          continue;
        if (at >= t && at <= horizon) {
          out.push({
            id: o.id,
            title: o.title,
            at: new Date(at).toISOString(),
            kind: 'event',
            link: '/schedule',
          });
        }
      }
    }
    if (can.tasks) {
      const rows = await this.ctx.prisma.task.findMany({
        where: {
          userId: ownerId,
          ...visibleToCaller(),
          completedAt: null,
          remindAt: { gte: now, lte: new Date(horizon) },
        },
        select: { id: true, title: true, remindAt: true },
        take: 50,
      });
      for (const r of rows) {
        out.push({
          id: r.id,
          title: r.title,
          at: r.remindAt!.toISOString(),
          kind: 'task',
          link: '/tasks',
        });
      }
    }
    return out.sort((a, b) => a.at.localeCompare(b.at));
  }

  /** The last 7 days up to now: what was planned and what got done. */
  private async consistency(ownerId: string, items: OccurrenceDTO[], today: string, now: Date) {
    const from = addDays(today, -6);
    const past = items.filter(
      (o) => o.status !== 'CANCELLED' && new Date(o.endAt).getTime() <= now.getTime(),
    );
    const routines = past.filter((o) => o.routine);
    const activities = past.filter((o) => !o.routine);
    const byCategory = new Map<
      string,
      { slug: string; name: string; color: string; completed: number; total: number }
    >();
    for (const o of past) {
      if (!o.category) continue;
      const c = byCategory.get(o.category.id) ?? {
        slug: o.category.slug,
        name: o.category.name,
        color: o.category.color,
        completed: 0,
        total: 0,
      };
      c.total += 1;
      if (isDone(o)) c.completed += 1;
      byCategory.set(o.category.id, c);
    }
    const tasksCompleted = await this.ctx.prisma.task.count({
      where: {
        userId: ownerId,
        ...visibleToCaller(),
        completedAt: { gte: startOfLocalDay(from, this.ctx.config.timezone), lte: now },
      },
    });
    return {
      from,
      to: today,
      activities: { completed: activities.filter(isDone).length, total: activities.length },
      routines: {
        completed: routines.reduce((n, o) => n + (o.routine?.completedCount ?? 0), 0),
        total: routines.reduce((n, o) => n + (o.routine?.totalCount ?? 0), 0),
      },
      tasksCompleted,
      byCategory: [...byCategory.values()].sort((a, b) => b.total - a.total),
    };
  }

  private async noteCounts(workspaceId: string) {
    const [open, important, suggestionsWaiting] = await Promise.all([
      this.ctx.prisma.assistantNote.count({ where: { workspaceId, status: 'OPEN' } }),
      this.ctx.prisma.assistantNote.count({
        where: { workspaceId, status: 'OPEN', important: true },
      }),
      this.ctx.prisma.assistantNote.count({
        where: { workspaceId, status: 'OPEN', kind: 'SUGGESTION' },
      }),
    ]);
    return { open, important, suggestionsWaiting };
  }
}

const PRIORITY_RANK = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;

function byPriorityThenDue(a: TaskDTO, b: TaskDTO): number {
  const p = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (p !== 0) return p;
  return (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999');
}
