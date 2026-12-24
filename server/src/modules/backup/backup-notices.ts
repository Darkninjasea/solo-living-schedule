import { startOfWeek, toLocalDate, zonedTimeToUtc } from '@sls/shared';
import type { AppContext } from '../../context.ts';
import { AUDIT_ACTIONS } from '../../services/audit.service.ts';
import type { NewNotification } from '../notifications/notifications.service.ts';
import type { NoticeSource } from '../notifications/reminders.service.ts';

const DAY_MS = 86_400_000;
const EVERY_DAYS = 7;
const AT = '10:00';

/**
 * Where the server can't keep automatic backups (Vercel), the administrator is asked to download
 * one when the last is a week old: at 10:00, and once a week until it is done.
 */
export class BackupNotices implements NoticeSource {
  constructor(private readonly ctx: AppContext) {}

  async notices(userId: string, from: Date, to: Date): Promise<NewNotification[]> {
    const { prisma, config } = this.ctx;
    if (config.backup.key) return [];
    const today = toLocalDate(to, config.timezone);
    const at = zonedTimeToUtc(today, AT, config.timezone);
    if (at <= from || at > to) return [];
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { isOwner: true, createdAt: true },
    });
    // Nothing worth a backup on the first day.
    if (!user?.isOwner || to.getTime() - user.createdAt.getTime() < DAY_MS) return [];
    const last = await this.lastExport(userId);
    if (last && to.getTime() - last.getTime() < EVERY_DAYS * DAY_MS) return [];
    return [
      {
        userId,
        type: 'AUTOMATION',
        title: last ? 'Time for your weekly backup' : 'Download your first backup',
        body: last
          ? `Your last one was on ${toLocalDate(last, config.timezone)}.`
          : 'It keeps a safe copy of everything in the app. It takes a minute.',
        link: '/backup',
        sourceType: 'backup',
        dedupeKey: `backup-due:${startOfWeek(today)}`,
        scheduledFor: at,
      },
    ];
  }

  async lastExport(userId: string): Promise<Date | null> {
    const row = await this.ctx.prisma.auditLog.findFirst({
      where: { userId, action: AUDIT_ACTIONS.backupExported },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return row?.createdAt ?? null;
  }
}
