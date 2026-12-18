import type { Request } from 'express';
import type { AuditLogEntry, Paginated } from '@sls/shared';
import type { AppContext } from '../context.ts';
import type { Prisma } from '../lib/prisma.ts';
import { getClientIp, getUserAgent } from '../utils/http.ts';

/** Every audit action the system records. Keep names stable: they are stored. */
export const AUDIT_ACTIONS = {
  setupOwnerCreated: 'auth.setup.owner_created',
  loginSuccess: 'auth.login.success',
  loginFailure: 'auth.login.failure',
  accountLocked: 'auth.account.locked',
  logout: 'auth.logout',
  passwordChanged: 'auth.password.changed',
  passwordReset: 'auth.password.reset_cli',
  sessionRevoked: 'auth.session.revoked',
  profileUpdated: 'settings.profile.updated',
  dashboardLayoutUpdated: 'settings.dashboard_layout.updated',
  dashboardLayoutReset: 'settings.dashboard_layout.reset',
  aiSettingChanged: 'settings.ai.changed',
  assistantActionConfirmed: 'assistant.action.confirmed',
  automationRuleUpdated: 'automation.rule.updated',
  partnerInvited: 'partner.invitation.created',
  partnerInvitationRevoked: 'partner.invitation.revoked',
  partnerJoined: 'partner.invitation.accepted',
  partnerAccessRevoked: 'partner.access.revoked',
  partnerPermissionsChanged: 'partner.permissions.changed',
  scheduleCreated: 'schedule.created',
  scheduleUpdated: 'schedule.updated',
  scheduleMoved: 'schedule.moved',
  scheduleDeleted: 'schedule.deleted',
  taskCreated: 'task.created',
  taskUpdated: 'task.updated',
  taskCompleted: 'task.completed',
  taskReopened: 'task.reopened',
  taskDeleted: 'task.deleted',
  reminderSet: 'reminder.set',
  noteCreated: 'note.created',
  noteUpdated: 'note.updated',
  noteDeleted: 'note.deleted',
  messageSent: 'message.sent',
  backupExported: 'backup.exported',
  backupDownloaded: 'backup.downloaded',
  backupRestored: 'backup.restored',
  backupSettingsChanged: 'backup.settings.changed',
  transactionCreated: 'finance.transaction.created',
  transactionUpdated: 'finance.transaction.updated',
  transactionDeleted: 'finance.transaction.deleted',
  accountRegistered: 'auth.account.registered',
  emailVerificationSent: 'auth.email.verification_sent',
  emailVerified: 'auth.email.verified',
  passwordResetRequested: 'auth.password.reset_requested',
  passwordResetByEmail: 'auth.password.reset_email',
  setupCompleted: 'auth.setup.completed',
  avatarChanged: 'settings.profile.avatar_changed',
  partnerLeft: 'partner.access.left',
  partnerInvitationEmailed: 'partner.invitation.emailed',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export interface AuditEntryInput {
  action: AuditAction;
  userId?: string | null;
  req?: Request;
  entityType?: string;
  entityId?: string;
  /** Small, non-sensitive context only. Never passwords, tokens or health details. */
  metadata?: Prisma.InputJsonObject;
}

type Db = AppContext['prisma'] | Prisma.TransactionClient;

export class AuditService {
  constructor(private readonly ctx: AppContext) {}

  private toData(entry: AuditEntryInput): Prisma.AuditLogUncheckedCreateInput {
    return {
      action: entry.action,
      userId: entry.userId ?? null,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      ipAddress: entry.req ? getClientIp(entry.req) : null,
      userAgent: entry.req ? getUserAgent(entry.req) : null,
      ...(entry.metadata ? { metadata: entry.metadata } : {}),
    };
  }

  /** Records inside an existing transaction; failures roll the transaction back. */
  async recordInTransaction(tx: Prisma.TransactionClient, entry: AuditEntryInput): Promise<void> {
    await tx.auditLog.create({ data: this.toData(entry) });
  }

  /**
   * Records outside a transaction. An audit failure is logged loudly but never turns a
   * successful user action into an error response.
   */
  async record(entry: AuditEntryInput, db: Db = this.ctx.prisma): Promise<void> {
    try {
      await db.auditLog.create({ data: this.toData(entry) });
    } catch (error) {
      this.ctx.logger.error(
        { err: error, action: entry.action },
        'Failed to write audit log entry',
      );
    }
  }

  /**
   * Security activity visible to the owner: their own events plus installation-level
   * events that have no user (e.g. sign-in attempts with an unknown email).
   */
  async listForOwner(
    userId: string,
    page: number,
    pageSize: number,
    options: { memberIds?: string[]; actor?: 'owner' | 'partner'; area?: string } = {},
  ): Promise<Paginated<AuditLogEntry>> {
    const partners = (options.memberIds ?? []).filter((id) => id !== userId);
    const people =
      options.actor === 'partner'
        ? { userId: { in: partners.length ? partners : ['-'] } }
        : options.actor === 'owner'
          ? { userId }
          : { OR: [{ userId }, { userId: { in: partners } }, { userId: null }] };
    const where: Prisma.AuditLogWhereInput = {
      ...people,
      ...(options.area ? { action: { startsWith: `${options.area}.` } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.ctx.prisma.auditLog.count({ where }),
      this.ctx.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { user: { select: { id: true, displayName: true } } },
      }),
    ]);

    return {
      items: rows.map((row) => ({
        actor: row.user ? { id: row.user.id, displayName: row.user.displayName } : null,
        id: row.id.toString(),
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        ipAddress: row.ipAddress,
        userAgent: row.userAgent,
        metadata:
          row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
            ? (row.metadata as Record<string, unknown>)
            : null,
        createdAt: row.createdAt.toISOString(),
      })),
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }
}
