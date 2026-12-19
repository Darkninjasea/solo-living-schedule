import type { Request } from 'express';
import {
  formatLocalTime12,
  notificationAllowed,
  parseNotificationPreferences,
  type NotificationPreferences,
  type NotificationType,
  type ScheduleConflictDTO,
  type ScheduleDTO,
} from '@sls/shared';
import type { NotificationPreferencesInput } from '@sls/validation';
import { randomUUID } from 'node:crypto';
import type { AppContext } from '../../context.ts';
import type { AuditAction, AuditService } from '../../services/audit.service.ts';
import { AppError } from '../../utils/errors.ts';
import type { NotificationService } from '../notifications/notifications.service.ts';
import { getAccess, type AccessContext } from './access.ts';
import type { LiveHub, LiveTopic } from './live.ts';

export interface CollabNotice {
  /** V2: a private record never notifies the other person. */
  visibility?: 'PRIVATE' | 'SHARED';
  type: NotificationType;
  title: string;
  body?: string | null;
  link: string;
  sourceType: string;
  sourceId: string;
}

/** "Wed 17 Dec, 5:00 PM" from local date and time fields. */
export function whenText(date: string | null, time?: string | null): string {
  if (!date) return '';
  const day = new Intl.DateTimeFormat('en-PH', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(`${date}T12:00:00Z`));
  return time ? `${day}, ${formatLocalTime12(time)}` : day;
}

/**
 * What happens after a shared action: the activity log (with who did it), a notification for the
 * other person (if their preferences allow it) and a live update for their open screens.
 */
export class CollaborationService {
  constructor(
    private readonly ctx: AppContext,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    readonly live: LiveHub,
  ) {}

  get timeZone(): string {
    return this.ctx.config.timezone;
  }

  /** The other person: the owner when the partner acts, the active partner when the owner acts. */
  otherPerson(access: AccessContext): string | null {
    if (access.role === 'PARTNER') return access.ownerId;
    return access.partner?.id ?? null;
  }

  /** Assignees must be someone in this workspace (null means the owner). */
  checkAssignee(req: Request, assigneeId: string | null | undefined) {
    if (assigneeId === undefined || assigneeId === null) return;
    const access = getAccess(req);
    if (assigneeId !== access.ownerId && assigneeId !== access.partner?.id) {
      throw AppError.invalidField('assigneeId', 'Choose someone in your shared workspace.');
    }
  }

  /** A partner must confirm deletions explicitly (?confirm=true), not only in a dialog. */
  requireConfirmation(req: Request, what: string) {
    if (getAccess(req).role === 'PARTNER' && req.query.confirm !== 'true') {
      throw new AppError(409, 'CONFIRMATION_REQUIRED', `Confirm that you want to delete ${what}.`);
    }
  }

  async preferences(userId: string): Promise<NotificationPreferences> {
    const row = await this.ctx.prisma.userSettings.findUnique({
      where: { userId },
      select: { notificationPreferences: true },
    });
    return parseNotificationPreferences(row?.notificationPreferences);
  }

  async setPreferences(userId: string, patch: NotificationPreferencesInput) {
    const current = await this.preferences(userId);
    const next: NotificationPreferences = {
      types: { ...current.types, ...(patch.types ?? {}) } as NotificationPreferences['types'],
      browser: patch.browser ?? current.browser,
      email: patch.email ?? current.email,
    };
    await this.ctx.prisma.userSettings.upsert({
      where: { userId },
      create: { userId, notificationPreferences: next as object },
      update: { notificationPreferences: next as object },
    });
    return next;
  }

  /** Records, notifies and broadcasts one shared action. Never throws for the side effects. */
  async after(
    req: Request,
    action: {
      action: AuditAction;
      entityType: string;
      entityId: string;
      topic: LiveTopic;
      metadata?: Record<string, unknown>;
      notice?: CollabNotice | null;
    },
  ) {
    const access = getAccess(req);
    await this.audit.record({
      action: action.action,
      userId: access.actorId,
      req,
      entityType: action.entityType,
      entityId: action.entityId,
      metadata: {
        role: access.role,
        // The activity feed shows someone's own records only while they're shared.
        ...(action.notice?.visibility ? { visibility: action.notice.visibility } : {}),
        ...(action.metadata ?? {}),
      },
    });
    if (action.notice) await this.notify(access, action.notice);
    this.live.publish(access.workspaceId, { topic: action.topic, actorId: access.actorId });
  }

  /**
   * V2: a schedule was saved over another one (after "Save anyway"). Tell the other person when
   * it affects them: a partner's change always lands in the owner's calendar; the owner's change
   * affects the partner when what it overlaps is shared and theirs (made by or for them).
   */
  async notifyConflict(
    req: Request,
    schedule: ScheduleDTO,
    conflicts: ScheduleConflictDTO[],
    when: { date: string; time: string | null },
  ) {
    if (conflicts.length === 0 || schedule.visibility === 'PRIVATE') return;
    const access = getAccess(req);
    const other = this.otherPerson(access);
    if (!other) return;
    let overlapped = conflicts[0]!.title;
    if (access.role !== 'PARTNER') {
      const rows = await this.ctx.prisma.schedule.findMany({
        where: {
          id: { in: conflicts.map((c) => c.scheduleId) },
          userId: access.ownerId,
          visibility: 'SHARED',
          OR: [{ assigneeId: other }, { createdById: other }],
        },
        select: { title: true },
      });
      if (rows.length === 0 && schedule.assignee?.id !== other) return;
      overlapped = rows[0]?.title ?? overlapped;
      if (rows.length === 0) {
        // Theirs is the new one; what it overlaps may be private: don't name it.
        const shared = await this.ctx.prisma.schedule.findFirst({
          where: {
            id: { in: conflicts.map((c) => c.scheduleId) },
            userId: access.ownerId,
            visibility: 'SHARED',
          },
          select: { title: true },
        });
        overlapped = shared?.title ?? 'something else';
      }
    }
    await this.notify(access, {
      type: 'SCHEDULE_CONFLICT',
      title:
        `${access.actorName} saved “${schedule.title}”, which overlaps “${overlapped}”`.replace(
          '“something else”',
          'something else',
        ),
      body: whenText(when.date, when.time),
      link: `/schedule?date=${when.date}`,
      sourceType: 'schedule',
      sourceId: schedule.id,
      visibility: schedule.visibility,
    });
  }

  /**
   * A notice to one person about the other's action outside a workspace request (shared
   * expenses, challenges), with the same preference check and live update as `notify`.
   */
  async notifyPerson(
    to: string,
    actorId: string,
    ownerId: string,
    notice: Omit<CollabNotice, 'visibility'> & { dedupeKey?: string },
  ) {
    try {
      if (!notificationAllowed(await this.preferences(to), notice.type)) return;
      await this.notifications.createMany([
        {
          userId: to,
          type: notice.type,
          title: notice.title,
          body: notice.body ?? null,
          link: notice.link,
          sourceType: notice.sourceType,
          sourceId: notice.sourceId,
          dedupeKey: notice.dedupeKey ?? `collab:${notice.type}:${notice.sourceId}:${randomUUID()}`,
          actorId,
        },
      ]);
      const ws = await this.ctx.prisma.sharedWorkspace.findUnique({
        where: { ownerId },
        select: { id: true },
      });
      if (ws) this.live.publish(ws.id, { topic: 'notifications', actorId }, to);
    } catch (error) {
      this.ctx.logger.warn({ err: error }, 'Could not create a notification for the other person');
    }
  }

  /** Tells the other person's open screens that something in this area changed. */
  async refreshPair(ownerId: string, actorId: string, topic: 'workspace' | 'finance') {
    const ws = await this.ctx.prisma.sharedWorkspace.findUnique({
      where: { ownerId },
      select: { id: true },
    });
    if (ws) this.live.publish(ws.id, { topic, actorId });
  }

  async notify(access: AccessContext, notice: CollabNotice) {
    const to = this.otherPerson(access);
    if (!to || notice.visibility === 'PRIVATE') return;
    try {
      if (!notificationAllowed(await this.preferences(to), notice.type)) return;
      await this.notifications.createMany([
        {
          userId: to,
          type: notice.type,
          title: notice.title,
          body: notice.body ?? null,
          link: notice.link,
          sourceType: notice.sourceType,
          sourceId: notice.sourceId,
          dedupeKey: `collab:${notice.type}:${notice.sourceId}:${randomUUID()}`,
          actorId: access.actorId,
        },
      ]);
      this.live.publish(
        access.workspaceId,
        { topic: 'notifications', actorId: access.actorId },
        to,
      );
    } catch (error) {
      this.ctx.logger.warn({ err: error }, 'Could not create a collaboration notification');
    }
  }
}
