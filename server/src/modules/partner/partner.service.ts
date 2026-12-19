import type { Request } from 'express';
import {
  INVITATION_DAYS,
  LOCKED_PERMISSIONS,
  resolvePermissions,
  type InvitationDTO,
  type InvitationPreview,
  type JoinResult,
  type PartnerDTO,
  PARTNER_PERMISSIONS,
  ROLE_PRESETS,
  roleForPermissions,
  type PartnerPermission,
  type WorkspaceResponse,
} from '@sls/shared';
import type {
  AcceptInvitationInput,
  InvitationInput,
  PartnerRoleInput,
  PermissionsPatchInput,
} from '@sls/validation';
import type { AppContext } from '../../context.ts';
import { isUniqueConstraintError } from '../../lib/prisma.ts';
import { AUDIT_ACTIONS, type AuditService } from '../../services/audit.service.ts';
import type { NotificationService } from '../notifications/notifications.service.ts';
import { buildMail, type Mailer } from '../../services/mail.service.ts';
import { hashPassword } from '../../services/password.service.ts';
import { SESSION_USER_SELECT, type SessionService } from '../../services/session.service.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import type { LiveHub } from './live.ts';
import { generateToken, sha256Hex } from '../../utils/crypto.ts';
import { AppError } from '../../utils/errors.ts';
import { getClientIp, getUserAgent } from '../../utils/http.ts';
import { toAuthUser, toCurrentSession, type AuthResult } from '../auth/auth.service.ts';

const DAY_MS = 86_400_000;

interface InvitationRow {
  id: string;
  email: string;
  name: string | null;
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  delivery: 'LINK' | 'EMAIL';
  emailSentAt: Date | null;
}

type Tx = Prisma.TransactionClient;

const invitationInvalid = (reason: string | null) => {
  const messages: Record<string, string> = {
    expired: 'This invitation has expired. Ask for a new one.',
    used: 'This invitation has already been used.',
    revoked: 'This invitation was cancelled. Ask for a new one.',
    partner_exists: 'This workspace already has a partner.',
    unknown: 'This invitation link is not valid.',
  };
  return new AppError(400, 'INVITATION_INVALID', messages[reason ?? 'unknown']!);
};

const alreadyConnected = (message: string) => new AppError(409, 'ALREADY_CONNECTED', message);

/** A username for accounts made without choosing one: from the email, made unique. */
async function suggestUsername(db: Tx | AppContext['prisma'], email: string): Promise<string> {
  const base =
    (email.split('@')[0] ?? 'user')
      .toLowerCase()
      .replace(/[^a-z0-9._]/g, '')
      .replace(/[._]{2,}/g, '_')
      .replace(/^[._]+|[._]+$/g, '')
      .slice(0, 22) || 'user';
  const padded = base.length >= 3 ? base : `${base}user`;
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? padded : `${padded}${Math.floor(1000 + Math.random() * 9000)}`;
    const taken = await db.user.findUnique({
      where: { username: candidate },
      select: { id: true },
    });
    if (!taken) return candidate;
  }
  return `${padded}${Date.now().toString(36)}`.slice(0, 30);
}

function invitationStatus(row: InvitationRow, now: Date): InvitationDTO['status'] {
  if (row.acceptedAt) return 'ACCEPTED';
  if (row.revokedAt) return 'REVOKED';
  if (row.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
  return 'PENDING';
}

function toInvitation(row: InvitationRow, now: Date): InvitationDTO {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    status: invitationStatus(row, now),
    delivery: row.delivery,
    emailSentAt: row.emailSentAt?.toISOString() ?? null,
  };
}

const partnerExists = () =>
  AppError.conflict(
    'You already have a partner. Remove their access before inviting someone else.',
  );

/**
 * The shared workspace: invitations, joining as the partner, permissions and removing access.
 * One owner, at most one active partner (enforced by a unique index as well as here).
 */
export class PartnerService {
  constructor(
    private readonly ctx: AppContext,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly live?: LiveHub,
    private readonly mailer?: Mailer,
    private readonly notifications?: NotificationService,
  ) {}

  private get prisma() {
    return this.ctx.prisma;
  }

  private async workspaceOf(ownerId: string) {
    return this.prisma.sharedWorkspace.upsert({
      where: { ownerId },
      create: { ownerId },
      update: {},
    });
  }

  async workspace(ownerId: string, now = new Date()): Promise<WorkspaceResponse> {
    const ws = await this.workspaceOf(ownerId);
    const [member, invitations, stored, elsewhere] = await Promise.all([
      this.prisma.workspaceMember.findFirst({
        where: { workspaceId: ws.id },
        orderBy: { joinedAt: 'desc' },
        include: { user: true },
      }),
      this.prisma.partnerInvitation.findMany({
        where: { workspaceId: ws.id },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.prisma.rolePermission.findMany({ where: { workspaceId: ws.id, role: 'PARTNER' } }),
      this.prisma.workspaceMember.findFirst({
        where: { userId: ownerId, status: 'ACTIVE', NOT: { workspaceId: ws.id } },
        include: { workspace: { include: { owner: { select: { displayName: true } } } } },
      }),
    ]);
    const partner: PartnerDTO | null = member
      ? {
          id: member.user.id,
          email: member.user.email,
          displayName: member.user.displayName,
          status: member.status,
          joinedAt: member.joinedAt.toISOString(),
          revokedAt: member.revokedAt?.toISOString() ?? null,
          lastLoginAt: member.user.lastLoginAt?.toISOString() ?? null,
        }
      : null;
    return {
      workspaceId: ws.id,
      partnerRole: ws.partnerRole,
      partnerRoleName: ws.partnerRoleName,
      type: ws.type,
      name: ws.name,
      emailDelivery: Boolean(this.mailer?.delivers),
      partnerElsewhere: elsewhere ? { ownerName: elsewhere.workspace.owner.displayName } : null,
      partner,
      invitations: invitations.map((i) => toInvitation(i, now)),
      permissions: resolvePermissions(stored),
    };
  }

  private linkFor(token: string, req: Request) {
    const configured = this.ctx.config.corsOrigins[0];
    const origin = req.get('origin') ?? configured ?? `${req.protocol}://${req.get('host')}`;
    // The token goes after #, so it is never sent to a server in a request line or a referrer.
    return `${origin.replace(/\/$/, '')}/join#${token}`;
  }

  async invite(ownerId: string, input: InvitationInput, req: Request, now = new Date()) {
    const ws = await this.workspaceOf(ownerId);
    const owner = await this.prisma.user.findUniqueOrThrow({
      where: { id: ownerId },
      include: { membership: true },
    });
    if (owner.membership?.status === 'ACTIVE' && owner.membership.workspaceId !== ws.id) {
      throw alreadyConnected(
        "You're a partner in someone else's workspace. Leave it before inviting someone to yours.",
      );
    }
    const active = await this.prisma.workspaceMember.findFirst({
      where: { workspaceId: ws.id, status: 'ACTIVE' },
    });
    if (active) throw partnerExists();
    if (input.email === owner.email) {
      throw AppError.invalidField('email', "That's your own email. Enter your partner's.");
    }
    if (input.delivery === 'EMAIL' && !this.mailer?.delivers) {
      throw new AppError(
        409,
        'EMAIL_NOT_CONFIGURED',
        "This server can't send email yet. Create a link and send it yourself instead.",
      );
    }
    // A new invitation replaces any still-pending ones.
    await this.prisma.partnerInvitation.updateMany({
      where: { workspaceId: ws.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });
    if (ws.type !== 'PARTNER') {
      await this.prisma.sharedWorkspace.update({ where: { id: ws.id }, data: { type: 'PARTNER' } });
    }
    const token = generateToken(32);
    let row = await this.prisma.partnerInvitation.create({
      data: {
        workspaceId: ws.id,
        email: input.email,
        name: input.name ?? null,
        tokenHash: sha256Hex(token),
        createdById: ownerId,
        createdAt: now,
        expiresAt: new Date(now.getTime() + INVITATION_DAYS * DAY_MS),
        delivery: input.delivery,
      },
    });
    await this.audit.record({
      action: AUDIT_ACTIONS.partnerInvited,
      userId: ownerId,
      req,
      entityType: 'partner_invitation',
      entityId: row.id,
      metadata: { expiresAt: row.expiresAt.toISOString(), delivery: input.delivery },
    });
    const link = this.linkFor(token, req);
    if (input.delivery === 'EMAIL' && this.mailer) {
      await this.mailer.send(
        buildMail({
          kind: 'partner-invitation',
          to: input.email,
          subject: `${owner.displayName} invited you to SOLO LIVING SCHEDULE`,
          greeting: input.name ? `Hi ${input.name},` : 'Hi,',
          lines: [
            `${owner.displayName} would like you as their partner in SOLO LIVING SCHEDULE, to help plan the days, share tasks and keep each other on track.`,
            'You keep your own account and your own private records. You only see and change what they share with you.',
          ],
          action: { label: 'See the invitation', url: link },
          footer: `This invitation works once and expires in ${INVITATION_DAYS} days. If you weren't expecting it, you can ignore this email.`,
        }),
      );
      row = await this.prisma.partnerInvitation.update({
        where: { id: row.id },
        data: { emailSentAt: new Date() },
      });
      await this.audit.record({
        action: AUDIT_ACTIONS.partnerInvitationEmailed,
        userId: ownerId,
        req,
        entityType: 'partner_invitation',
        entityId: row.id,
      });
    }
    await this.noticeToInvitee(row.id, input.email, owner.displayName, now);
    return { invitation: toInvitation(row, now), link };
  }

  /**
   * V2: someone who already has an account with a confirmed email gets the invitation inside
   * the app too, and can accept or decline it there (no link needed).
   */
  private async noticeToInvitee(id: string, email: string, ownerName: string, now: Date) {
    if (!this.notifications) return;
    const invitee = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, emailVerifiedAt: true },
    });
    if (!invitee?.emailVerifiedAt) return;
    await this.notifications.createMany([
      {
        userId: invitee.id,
        type: 'INVITATION',
        title: `${ownerName} invited you to be their partner`,
        body: 'Accept or decline it in Settings, under Partner.',
        link: '/settings#partner',
        sourceType: 'partner_invitation',
        sourceId: id,
        dedupeKey: `invitation:${id}`,
        scheduledFor: now,
      },
    ]);
  }

  /** V2: pending invitations for the signed-in person's confirmed email. */
  async invitationsFor(user: { id: string; email: string }, now = new Date()) {
    const me = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { emailVerifiedAt: true },
    });
    if (!me.emailVerifiedAt) return { items: [], emailVerified: false };
    const rows = await this.prisma.partnerInvitation.findMany({
      where: {
        email: user.email,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
        workspace: { ownerId: { not: user.id }, members: { none: { status: 'ACTIVE' } } },
      },
      include: { workspace: { include: { owner: { select: { displayName: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    return {
      emailVerified: true,
      items: rows.map((r) => ({
        id: r.id,
        ownerName: r.workspace.owner.displayName,
        createdAt: r.createdAt.toISOString(),
        expiresAt: r.expiresAt.toISOString(),
      })),
    };
  }

  private async pendingFor(user: { id: string; email: string }, id: string, now: Date) {
    const me = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { emailVerifiedAt: true },
    });
    const row = await this.prisma.partnerInvitation.findFirst({
      where: { id, email: user.email, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      include: { workspace: { include: { owner: { select: { displayName: true } } } } },
    });
    // Only for the invited, confirmed address: anyone else gets "not found".
    if (!row || !me.emailVerifiedAt) throw AppError.notFound('Invitation not found');
    return row;
  }

  /** V2: accept an invitation from inside the app (confirmed email only). */
  async acceptById(
    user: { id: string; email: string },
    id: string,
    req: Request,
    now = new Date(),
  ): Promise<JoinResult> {
    const invitation = await this.pendingFor(user, id, now);
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.joinInTransaction(tx, invitation.id, user, now);
        await this.audit.recordInTransaction(tx, {
          action: AUDIT_ACTIONS.partnerJoined,
          userId: user.id,
          subjectUserId: invitation.workspace.ownerId,
          req,
          entityType: 'partner_invitation',
          entityId: invitation.id,
        });
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError(400, 'INVITATION_INVALID', 'This workspace already has a partner.');
      }
      throw error;
    }
    this.announceJoin(invitation.workspaceId, user.id);
    return {
      ownerName: invitation.workspace.owner.displayName,
      workspaceId: invitation.workspaceId,
    };
  }

  /** V2: say no. The owner sees it as declined; the link stops working. */
  async declineById(
    user: { id: string; email: string },
    id: string,
    req: Request,
    now = new Date(),
  ) {
    const invitation = await this.pendingFor(user, id, now);
    await this.prisma.partnerInvitation.update({ where: { id }, data: { revokedAt: now } });
    await this.audit.record({
      action: AUDIT_ACTIONS.partnerInvitationDeclined,
      userId: user.id,
      subjectUserId: invitation.workspace.ownerId,
      req,
      entityType: 'partner_invitation',
      entityId: id,
    });
    this.live?.publish(invitation.workspaceId, { topic: 'workspace', actorId: user.id });
  }

  async revokeInvitation(ownerId: string, id: string, req: Request, now = new Date()) {
    const ws = await this.workspaceOf(ownerId);
    const row = await this.prisma.partnerInvitation.findFirst({
      where: { id, workspaceId: ws.id },
    });
    if (!row) throw AppError.notFound('Invitation not found');
    if (invitationStatus(row, now) !== 'PENDING') {
      throw AppError.conflict('Only a pending invitation can be cancelled.');
    }
    await this.prisma.partnerInvitation.update({ where: { id }, data: { revokedAt: now } });
    await this.audit.record({
      action: AUDIT_ACTIONS.partnerInvitationRevoked,
      userId: ownerId,
      req,
      entityType: 'partner_invitation',
      entityId: id,
    });
  }

  private async findInvitation(token: string) {
    return this.prisma.partnerInvitation.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: {
        workspace: {
          include: {
            owner: { select: { displayName: true } },
            members: { where: { status: 'ACTIVE' } },
          },
        },
      },
    });
  }

  /** What the join page may show. Says nothing about an unknown token beyond "unknown". */
  async preview(token: string, now = new Date()): Promise<InvitationPreview> {
    const row = await this.findInvitation(token);
    if (!row)
      return {
        valid: false,
        reason: 'unknown',
        ownerName: null,
        email: null,
        expiresAt: null,
        accountExists: false,
      };
    const status = invitationStatus(row, now);
    const reason =
      status === 'ACCEPTED'
        ? 'used'
        : status === 'REVOKED'
          ? 'revoked'
          : status === 'EXPIRED'
            ? 'expired'
            : row.workspace.members.length > 0
              ? 'partner_exists'
              : null;
    const account =
      reason === null
        ? await this.prisma.user.findUnique({ where: { email: row.email }, select: { id: true } })
        : null;
    return {
      valid: reason === null,
      reason,
      ownerName: row.workspace.owner.displayName,
      email: reason === null ? row.email : null,
      expiresAt: row.expiresAt.toISOString(),
      accountExists: Boolean(account),
    };
  }

  /**
   * Checks an invitation used while signing up: still valid, and for the email being used.
   * Throws a field error or INVITATION_INVALID; returns what the sign-up needs.
   */
  async checkInvitationForSignup(token: string, email: string, now = new Date()) {
    const preview = await this.preview(token, now);
    if (!preview.valid) throw invitationInvalid(preview.reason);
    const row = await this.prisma.partnerInvitation.findUniqueOrThrow({
      where: { tokenHash: sha256Hex(token) },
    });
    if (row.email !== email) {
      throw AppError.invalidField(
        'email',
        `Use the email address this invitation was sent to (${row.email}).`,
      );
    }
    const ws = await this.prisma.sharedWorkspace.findUniqueOrThrow({
      where: { id: row.workspaceId },
    });
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      ownerId: ws.ownerId,
      delivery: row.delivery,
    };
  }

  /**
   * Connects an account to a workspace as its partner, inside the caller's transaction.
   * Claims the invitation atomically (a second, concurrent use finds nothing to claim) and
   * enforces "one active partnership per person" in both directions.
   */
  async joinInTransaction(
    tx: Tx,
    invitationId: string,
    user: { id: string },
    now = new Date(),
  ): Promise<void> {
    const invitation = await tx.partnerInvitation.findUniqueOrThrow({
      where: { id: invitationId },
      include: { workspace: true },
    });
    if (invitation.workspace.ownerId === user.id) {
      throw AppError.badRequest("You can't accept your own invitation.");
    }
    const claimed = await tx.partnerInvitation.updateMany({
      where: { id: invitation.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      data: { acceptedAt: now, acceptedUserId: user.id },
    });
    if (claimed.count !== 1) throw invitationInvalid('used');

    const ownPartner = await tx.workspaceMember.findFirst({
      where: { status: 'ACTIVE', workspace: { ownerId: user.id } },
    });
    if (ownPartner) {
      throw alreadyConnected(
        'You already have a partner in your own workspace. Remove them in Settings before joining someone else.',
      );
    }
    const existing = await tx.workspaceMember.findUnique({ where: { userId: user.id } });
    if (existing?.status === 'ACTIVE') {
      throw alreadyConnected(
        "You're already a partner in another workspace. Leave it in Settings before accepting this one.",
      );
    }
    if (existing) {
      await tx.workspaceMember.update({
        where: { userId: user.id },
        data: {
          workspaceId: invitation.workspaceId,
          role: 'PARTNER',
          status: 'ACTIVE',
          activeSlot: true,
          joinedAt: now,
          revokedAt: null,
        },
      });
    } else {
      await tx.workspaceMember.create({
        data: {
          workspaceId: invitation.workspaceId,
          userId: user.id,
          role: 'PARTNER',
          status: 'ACTIVE',
          activeSlot: true,
          joinedAt: now,
        },
      });
    }
    // V2: a partner's own life starts private. What they planned before joining stays theirs
    // until they choose to share it (their own records were "shared" with nobody until now).
    await tx.schedule.updateMany({ where: { userId: user.id }, data: { visibility: 'PRIVATE' } });
    await tx.task.updateMany({ where: { userId: user.id }, data: { visibility: 'PRIVATE' } });
    // Joining someone means not inviting anyone to your own workspace.
    await tx.partnerInvitation.updateMany({
      where: {
        workspace: { ownerId: user.id },
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { revokedAt: now },
    });
    if (invitation.workspace.type !== 'PARTNER') {
      await tx.sharedWorkspace.update({
        where: { id: invitation.workspaceId },
        data: { type: 'PARTNER' },
      });
    }
  }

  /** Tells the owner's open screens that their partner arrived. */
  announceJoin(workspaceId: string, partnerId: string) {
    this.live?.publish(workspaceId, { topic: 'workspace', actorId: partnerId });
  }

  /**
   * Joins as the partner with a brand-new account made from the invitation (the original
   * join page). Someone who already has an account signs in and uses joinWithAccount.
   */
  async accept(input: AcceptInvitationInput, req: Request, now = new Date()): Promise<AuthResult> {
    const preview = await this.preview(input.token, now);
    if (!preview.valid) throw invitationInvalid(preview.reason);
    if (preview.accountExists) {
      throw new AppError(
        409,
        'ACCOUNT_EXISTS',
        'An account with this email already exists. Sign in to accept the invitation.',
      );
    }
    if (input.username) {
      const taken = await this.prisma.user.findUnique({ where: { username: input.username } });
      if (taken) throw AppError.invalidField('username', 'That username is taken. Try another.');
    }
    const passwordHash = await hashPassword(input.password);
    const meta = { ipAddress: getClientIp(req), userAgent: getUserAgent(req) };
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const invitation = await tx.partnerInvitation.findUniqueOrThrow({
          where: { tokenHash: sha256Hex(input.token) },
          include: { workspace: { select: { ownerId: true } } },
        });
        const user = await tx.user.create({
          data: {
            email: invitation.email,
            username: input.username ?? (await suggestUsername(tx, invitation.email)),
            displayName: input.displayName,
            passwordHash,
            createdAt: now,
            passwordChangedAt: now,
            lastLoginAt: now,
            emailVerifiedAt: invitation.delivery === 'EMAIL' ? now : null,
            setupCompletedAt: now,
            settings: {
              create: { timezone: this.ctx.config.timezone, currency: this.ctx.config.currency },
            },
            profile: { create: { updatedAt: now } },
          },
          select: SESSION_USER_SELECT,
        });
        await tx.sharedWorkspace.create({ data: { ownerId: user.id, type: 'SOLO' } });
        await this.joinInTransaction(tx, invitation.id, user, now);
        const { token, session } = await this.sessions.create(user.id, meta, tx);
        await this.audit.recordInTransaction(tx, {
          action: AUDIT_ACTIONS.partnerJoined,
          userId: user.id,
          subjectUserId: invitation.workspace.ownerId,
          req,
          entityType: 'partner_invitation',
          entityId: invitation.id,
        });
        return {
          workspaceId: invitation.workspaceId,
          auth: {
            user: toAuthUser(user),
            session: toCurrentSession(session),
            token,
            tokenHash: session.tokenHash,
          } satisfies AuthResult,
        };
      });
      this.announceJoin(result.workspaceId, result.auth.user.id);
      return result.auth;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError(400, 'INVITATION_INVALID', 'This workspace already has a partner.');
      }
      throw error;
    }
  }

  /** A signed-in person accepts an invitation sent to their account's email. */
  async joinWithAccount(
    user: { id: string; email: string },
    token: string,
    req: Request,
    now = new Date(),
  ): Promise<JoinResult> {
    const preview = await this.preview(token, now);
    if (!preview.valid) throw invitationInvalid(preview.reason);
    const invitation = await this.prisma.partnerInvitation.findUniqueOrThrow({
      where: { tokenHash: sha256Hex(token) },
      include: { workspace: { include: { owner: { select: { displayName: true } } } } },
    });
    if (invitation.email !== user.email) {
      throw AppError.forbidden(
        'This invitation was sent to a different email address than the one on your account.',
      );
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.joinInTransaction(tx, invitation.id, user, now);
        // An emailed invitation reached this inbox: that confirms the address.
        if (invitation.delivery === 'EMAIL') {
          await tx.user.updateMany({
            where: { id: user.id, emailVerifiedAt: null },
            data: { emailVerifiedAt: now },
          });
        }
        await this.audit.recordInTransaction(tx, {
          action: AUDIT_ACTIONS.partnerJoined,
          userId: user.id,
          subjectUserId: invitation.workspace.ownerId,
          req,
          entityType: 'partner_invitation',
          entityId: invitation.id,
        });
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError(400, 'INVITATION_INVALID', 'This workspace already has a partner.');
      }
      throw error;
    }
    this.announceJoin(invitation.workspaceId, user.id);
    return {
      ownerName: invitation.workspace.owner.displayName,
      workspaceId: invitation.workspaceId,
    };
  }

  /** The partner leaves the workspace they joined. Their own account and records stay. */
  async leave(userId: string, req: Request, now = new Date()): Promise<void> {
    const member = await this.prisma.workspaceMember.findUnique({
      where: { userId },
      include: { workspace: { select: { ownerId: true } } },
    });
    if (!member || member.status !== 'ACTIVE') {
      throw AppError.notFound("You aren't a partner in anyone's workspace.");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.workspaceMember.update({
        where: { id: member.id },
        data: { status: 'REVOKED', activeSlot: null, revokedAt: now },
      });
      await this.audit.recordInTransaction(tx, {
        action: AUDIT_ACTIONS.partnerLeft,
        userId,
        subjectUserId: member.workspace.ownerId,
        req,
        entityType: 'shared_workspace',
        entityId: member.workspaceId,
      });
    });
    this.live?.publish(member.workspaceId, { topic: 'workspace', actorId: userId });
  }

  /** True when the two people are owner and active partner of the same workspace. */
  async areConnected(a: string, b: string): Promise<boolean> {
    const row = await this.prisma.workspaceMember.findFirst({
      where: {
        status: 'ACTIVE',
        OR: [
          { userId: a, workspace: { ownerId: b } },
          { userId: b, workspace: { ownerId: a } },
        ],
      },
      select: { id: true },
    });
    return Boolean(row);
  }

  async updatePermissions(
    ownerId: string,
    patch: PermissionsPatchInput,
    req: Request,
  ): Promise<WorkspaceResponse> {
    const ws = await this.workspaceOf(ownerId);
    const changes = Object.entries(patch.permissions).filter(
      ([key]) => !LOCKED_PERMISSIONS.has(key as PartnerPermission),
    ) as Array<[PartnerPermission, boolean]>;
    await this.prisma.$transaction(
      changes.map(([permission, allowed]) =>
        this.prisma.rolePermission.upsert({
          where: {
            workspaceId_role_permission: { workspaceId: ws.id, role: 'PARTNER', permission },
          },
          create: { workspaceId: ws.id, role: 'PARTNER', permission, allowed },
          update: { allowed },
        }),
      ),
    );
    await this.audit.record({
      action: AUDIT_ACTIONS.partnerPermissionsChanged,
      userId: ownerId,
      req,
      entityType: 'shared_workspace',
      entityId: ws.id,
      metadata: Object.fromEntries(changes),
    });
    await this.syncRole(ws.id);
    return this.workspace(ownerId);
  }

  /** After a permission change: the preset it now matches, or Custom (keeping its name). */
  private async syncRole(workspaceId: string): Promise<void> {
    const stored = await this.prisma.rolePermission.findMany({
      where: { workspaceId, role: 'PARTNER' },
    });
    const role = roleForPermissions(resolvePermissions(stored));
    await this.prisma.sharedWorkspace.update({
      where: { id: workspaceId },
      data:
        role === 'CUSTOM'
          ? { partnerRole: 'CUSTOM' }
          : { partnerRole: role, partnerRoleName: null },
    });
  }

  /** V2: apply a preset role's permissions, or name the current mix as a custom role. */
  async setRole(
    ownerId: string,
    input: PartnerRoleInput,
    req: Request,
  ): Promise<WorkspaceResponse> {
    const ws = await this.workspaceOf(ownerId);
    if (input.role === 'CUSTOM') {
      await this.prisma.sharedWorkspace.update({
        where: { id: ws.id },
        data: { partnerRole: 'CUSTOM', partnerRoleName: input.name ?? null },
      });
    } else {
      const wanted = new Set<PartnerPermission>(ROLE_PRESETS[input.role].permissions);
      await this.prisma.$transaction([
        ...PARTNER_PERMISSIONS.filter((p) => !p.locked).map((p) =>
          this.prisma.rolePermission.upsert({
            where: {
              workspaceId_role_permission: {
                workspaceId: ws.id,
                role: 'PARTNER',
                permission: p.key,
              },
            },
            create: {
              workspaceId: ws.id,
              role: 'PARTNER',
              permission: p.key,
              allowed: wanted.has(p.key),
            },
            update: { allowed: wanted.has(p.key) },
          }),
        ),
        this.prisma.sharedWorkspace.update({
          where: { id: ws.id },
          data: { partnerRole: input.role, partnerRoleName: null },
        }),
      ]);
    }
    await this.audit.record({
      action: AUDIT_ACTIONS.partnerRoleChanged,
      userId: ownerId,
      req,
      entityType: 'shared_workspace',
      entityId: ws.id,
      metadata: { role: input.role, ...(input.name ? { name: input.name } : {}) },
    });
    this.live?.publish(ws.id, { topic: 'workspace', actorId: ownerId });
    return this.workspace(ownerId);
  }

  /** Removes the partner's access now: membership revoked and every session ended. */
  async revokePartner(ownerId: string, req: Request, now = new Date()) {
    const ws = await this.workspaceOf(ownerId);
    const member = await this.prisma.workspaceMember.findFirst({
      where: { workspaceId: ws.id, status: 'ACTIVE' },
    });
    if (!member) throw AppError.notFound('There is no partner to remove.');
    await this.prisma.$transaction(async (tx) => {
      await tx.workspaceMember.update({
        where: { id: member.id },
        data: { status: 'REVOKED', activeSlot: null, revokedAt: now },
      });
      await this.sessions.revokeAllForUser(member.userId, undefined, tx);
      await this.audit.recordInTransaction(tx, {
        action: AUDIT_ACTIONS.partnerAccessRevoked,
        userId: ownerId,
        req,
        entityType: 'user',
        entityId: member.userId,
      });
    });
    // Open screens of the partner close now, not at their next request.
    this.live?.disconnectUser(member.userId);
    return this.workspace(ownerId, now);
  }

  /** Ids of everyone in the owner's workspace (owner and any partner, active or not). */
  async memberIds(ownerId: string): Promise<string[]> {
    const ws = await this.workspaceOf(ownerId);
    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId: ws.id },
      select: { userId: true },
    });
    return [ownerId, ...members.map((m) => m.userId)];
  }
}
