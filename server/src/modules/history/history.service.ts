import {
  describeRecurrence,
  describeReminder,
  PRIORITY_LABELS,
  type HistoryChange,
  type HistoryEntryDTO,
  type RecurrenceDTO,
  type ScheduleDTO,
  type TaskDTO,
} from '@sls/shared';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { whenText } from '../partner/collab.service.ts';

type Entity = 'TASK' | 'SCHEDULE';
type Action = HistoryEntryDTO['action'];

const HISTORY_LIMIT = 200;
const clip = (s: string | null | undefined, n = 120) =>
  s ? (s.length > n ? `${s.slice(0, n - 1)}…` : s) : null;
const visibilityText = (v: 'PRIVATE' | 'SHARED') => (v === 'PRIVATE' ? 'Private' : 'Shared');
const repeatText = (r: RecurrenceDTO | null, first?: string | null) =>
  r ? describeRecurrence(r, first ?? undefined) : 'Does not repeat';

/**
 * V2: the change history of schedules and tasks (who changed what, from what, to what). Values
 * are stored as the text people read, so a history still makes sense after categories are renamed
 * or the record is deleted. Reading it is checked by whoever can read the record itself.
 */
export class HistoryService {
  constructor(private readonly ctx: AppContext) {}

  async record(entry: {
    ownerId: string;
    entityType: Entity;
    entityId: string;
    actorId: string | null;
    action: Action;
    title: string;
    changes?: HistoryChange[];
  }): Promise<void> {
    // An edit that changed nothing worth showing (e.g. a form sent back unchanged) isn't history.
    if (entry.action === 'updated' && (!entry.changes || entry.changes.length === 0)) return;
    try {
      await this.ctx.prisma.recordHistory.create({
        data: {
          ownerId: entry.ownerId,
          entityType: entry.entityType,
          entityId: entry.entityId,
          actorId: entry.actorId,
          action: entry.action,
          title: entry.title.slice(0, 200),
          changes: (entry.changes ?? []) as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      // History must never stop the change itself.
      this.ctx.logger.error({ err: error, entityId: entry.entityId }, 'Failed to write history');
    }
  }

  async list(ownerId: string, entityType: Entity, entityId: string): Promise<HistoryEntryDTO[]> {
    const rows = await this.ctx.prisma.recordHistory.findMany({
      where: { ownerId, entityType, entityId },
      include: { actor: { select: { id: true, displayName: true } } },
      orderBy: { id: 'desc' },
      take: HISTORY_LIMIT,
    });
    return rows.map((r) => ({
      id: r.id.toString(),
      action: r.action as Action,
      actor: r.actor ? { id: r.actor.id, displayName: r.actor.displayName } : null,
      at: r.createdAt.toISOString(),
      title: r.title,
      changes: Array.isArray(r.changes) ? (r.changes as unknown as HistoryChange[]) : [],
    }));
  }

  /** Who a record is for, as people read it: the assignee, or the owner when nobody is set. */
  private forWhom(p: { displayName: string } | null, ownerName: string) {
    return p?.displayName ?? ownerName;
  }

  taskChanges(before: TaskDTO, after: TaskDTO, ownerName: string): HistoryChange[] {
    const changes: HistoryChange[] = [];
    const add = (field: string, label: string, from: string | null, to: string | null) => {
      if (from !== to) changes.push({ field, label, from, to });
    };
    add('title', 'Title', before.title, after.title);
    add('notes', 'Notes', clip(before.notes), clip(after.notes));
    add('category', 'Category', before.category?.name ?? null, after.category?.name ?? null);
    add('priority', 'Priority', PRIORITY_LABELS[before.priority], PRIORITY_LABELS[after.priority]);
    add(
      'due',
      'Due',
      before.dueDate ? whenText(before.dueDate, before.dueTime) : 'No due date',
      after.dueDate ? whenText(after.dueDate, after.dueTime) : 'No due date',
    );
    add('reminder', 'Reminder', this.instant(before.remindAt), this.instant(after.remindAt));
    add(
      'assignee',
      'For',
      this.forWhom(before.assignee, ownerName),
      this.forWhom(after.assignee, ownerName),
    );
    add(
      'visibility',
      'Who can see it',
      visibilityText(before.visibility),
      visibilityText(after.visibility),
    );
    add(
      'repeat',
      'Repeats',
      repeatText(before.recurrence, before.dueDate),
      repeatText(after.recurrence, after.dueDate),
    );
    return changes;
  }

  scheduleChanges(before: ScheduleDTO, after: ScheduleDTO, ownerName: string): HistoryChange[] {
    const changes: HistoryChange[] = [];
    const add = (field: string, label: string, from: string | null, to: string | null) => {
      if (from !== to) changes.push({ field, label, from, to });
    };
    add('title', 'Title', before.title, after.title);
    add('time', 'When', this.scheduleWhen(before), this.scheduleWhen(after));
    add('repeat', 'Repeats', before.recurrenceText, after.recurrenceText);
    add('location', 'Location', before.location, after.location);
    add('notes', 'Notes', clip(before.description), clip(after.description));
    add('category', 'Category', before.category?.name ?? null, after.category?.name ?? null);
    add('priority', 'Priority', PRIORITY_LABELS[before.priority], PRIORITY_LABELS[after.priority]);
    add(
      'reminder',
      'Reminder',
      describeReminder(before.reminderMinutes),
      describeReminder(after.reminderMinutes),
    );
    add(
      'assignee',
      'For',
      this.forWhom(before.assignee, ownerName),
      this.forWhom(after.assignee, ownerName),
    );
    add(
      'visibility',
      'Who can see it',
      visibilityText(before.visibility),
      visibilityText(after.visibility),
    );
    add(
      'steps',
      'Routine steps',
      before.steps.map((s) => s.title).join(', ') || null,
      after.steps.map((s) => s.title).join(', ') || null,
    );
    return changes;
  }

  /** "Sat 19 Dec, 9:00 AM – 10:00 AM" (all day: the dates only). */
  scheduleWhen(s: Pick<ScheduleDTO, 'allDay' | 'startDate' | 'startTime' | 'endDate' | 'endTime'>) {
    if (s.allDay) {
      return s.startDate === s.endDate
        ? `${whenText(s.startDate)}, all day`
        : `${whenText(s.startDate)} – ${whenText(s.endDate)}, all day`;
    }
    const end =
      s.endDate === s.startDate
        ? whenText(s.endDate, s.endTime).split(', ')[1]
        : whenText(s.endDate, s.endTime);
    return `${whenText(s.startDate, s.startTime)} – ${end}`;
  }

  /** An instant in the owner's time zone, as people read it. */
  instant(iso: string | null): string | null {
    if (!iso) return null;
    return new Intl.DateTimeFormat('en-PH', {
      timeZone: this.ctx.config.timezone,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  }
}
