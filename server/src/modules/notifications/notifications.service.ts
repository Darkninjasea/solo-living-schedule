import type { NotificationDTO, NotificationType, NotificationsResponse } from '@sls/shared';
import type { AppContext } from '../../context.ts';
import { AppError } from '../../utils/errors.ts';

export interface NewNotification {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  link?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  /** Same key → same notification. Creating it again is a no-op. */
  dedupeKey: string;
  scheduledFor?: Date | null;
  /** The other person in the workspace who caused it. */
  actorId?: string | null;
}

const withActor = { actor: { select: { id: true, displayName: true } } } as const;

function toDTO(row: {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  scheduledFor: Date | null;
  readAt: Date | null;
  createdAt: Date;
  actor?: { id: string; displayName: string } | null;
}): NotificationDTO {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    scheduledFor: row.scheduledFor?.toISOString() ?? null,
    readAt: row.readAt?.toISOString() ?? null,
    actor: row.actor ? { id: row.actor.id, displayName: row.actor.displayName } : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export class NotificationService {
  constructor(private readonly ctx: AppContext) {}

  /** Inserts notifications, skipping any whose dedupe key already exists. Returns how many were new. */
  async createMany(entries: NewNotification[]): Promise<number> {
    if (entries.length === 0) return 0;
    const result = await this.ctx.prisma.notification.createMany({
      data: entries.map((e) => ({
        userId: e.userId,
        type: e.type,
        title: e.title.slice(0, 160),
        body: e.body ? e.body.slice(0, 500) : null,
        link: e.link ?? null,
        sourceType: e.sourceType ?? null,
        sourceId: e.sourceId ?? null,
        dedupeKey: e.dedupeKey.slice(0, 191),
        scheduledFor: e.scheduledFor ?? null,
        actorId: e.actorId ?? null,
      })),
      skipDuplicates: true,
    });
    return result.count;
  }

  async unreadCount(userId: string): Promise<number> {
    return this.ctx.prisma.notification.count({ where: { userId, readAt: null } });
  }

  async list(
    userId: string,
    { unreadOnly, page, pageSize }: { unreadOnly: boolean; page: number; pageSize: number },
  ): Promise<NotificationsResponse> {
    const where = { userId, ...(unreadOnly ? { readAt: null } : {}) };
    const [total, rows, unreadCount] = await Promise.all([
      this.ctx.prisma.notification.count({ where }),
      this.ctx.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: withActor,
      }),
      this.unreadCount(userId),
    ]);
    return {
      items: rows.map(toDTO),
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      unreadCount,
    };
  }

  async markRead(userId: string, id: string, now: Date = new Date()): Promise<NotificationDTO> {
    await this.ctx.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: now },
    });
    const row = await this.ctx.prisma.notification.findFirst({
      where: { id, userId },
      include: withActor,
    });
    if (!row) throw AppError.notFound('Notification not found');
    return toDTO(row);
  }

  async markAllRead(userId: string, now: Date = new Date()): Promise<number> {
    const { count } = await this.ctx.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: now },
    });
    return count;
  }
}
