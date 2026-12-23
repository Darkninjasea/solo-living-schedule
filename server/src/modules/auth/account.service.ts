import type { Request } from 'express';
import {
  EMAIL_VERIFICATION_HOURS,
  PASSWORD_RESET_MINUTES,
  type MessageResponse,
  type ProfileDTO,
} from '@sls/shared';
import type {
  ChangeEmailInput,
  CompleteSetupInput,
  ProfilePatchInput,
  RegisterInput,
  ResetPasswordInput,
} from '@sls/validation';
import { AVATAR_MAX_BYTES } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import { isUniqueConstraintError } from '../../lib/prisma.ts';
import { AUDIT_ACTIONS, type AuditService } from '../../services/audit.service.ts';
import { buildMail, type Mailer } from '../../services/mail.service.ts';
import { hashPassword, verifyPassword } from '../../services/password.service.ts';
import { SESSION_USER_SELECT, type SessionService } from '../../services/session.service.ts';
import { generateToken, safeEqual, sha256Hex } from '../../utils/crypto.ts';
import { AppError } from '../../utils/errors.ts';
import { getClientIp } from '../../utils/http.ts';
import type { PartnerService } from '../partner/partner.service.ts';
import {
  avatarUrlFor,
  clientMeta,
  toAuthUser,
  toCurrentSession,
  type AuthResult,
} from './auth.service.ts';

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
/** A new verification or reset email at most this often per account. */
const RESEND_GAP_MS = MINUTE_MS;

const linkInvalid = (message: string) => new AppError(400, 'LINK_INVALID', message);

/** Checks the first bytes, so a file can't pretend to be a photo by its name or header. */
function sniffImage(bytes: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg';
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

const toDateOnly = (v: string | null | undefined) =>
  v ? new Date(`${v}T00:00:00.000Z`) : v === null ? null : undefined;

/**
 * V2 accounts: open sign-up (or invite-only), email verification, password reset by email,
 * the setup wizard (Solo or Partner mode), profiles and profile photos.
 */
export class AccountService {
  constructor(
    private readonly ctx: AppContext,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly mailer: Mailer,
    private readonly partner: PartnerService,
  ) {}

  private get prisma() {
    return this.ctx.prisma;
  }

  /**
   * The web app's address for emailed links. Never taken from an unauthenticated request's
   * Origin header: a forged one could send someone's reset link to another site.
   */
  appUrl(req: Request): string {
    const { config } = this.ctx;
    if (config.appUrl) return config.appUrl;
    if (config.corsOrigins[0]) return config.corsOrigins[0].replace(/\/$/, '');
    if (!config.isProduction) {
      // Development: the Vite dev server proxies the API, so the page's own origin is right.
      const origin = req.get('origin');
      if (origin && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return origin;
    }
    return `${req.protocol}://${req.get('host')}`;
  }

  // ── Sign-up ──────────────────────────────────────────────────────────────

  async register(input: RegisterInput, req: Request, now = new Date()): Promise<AuthResult> {
    const { config } = this.ctx;
    const first = (await this.prisma.user.count()) === 0;
    if (first) {
      const required = config.setupToken;
      if (required && !(input.setupToken && safeEqual(input.setupToken, required))) {
        throw new AppError(403, 'SETUP_TOKEN_INVALID', 'The setup token is missing or incorrect');
      }
    } else if (config.registration === 'invite-only' && !input.invitationToken) {
      throw new AppError(
        403,
        'REGISTRATION_CLOSED',
        'New accounts on this server need a partner invitation. Ask your partner for their link.',
      );
    }

    const invitation = input.invitationToken
      ? await this.partner.checkInvitationForSignup(input.invitationToken, input.email, now)
      : null;

    const [emailTaken, usernameTaken] = await Promise.all([
      this.prisma.user.findUnique({ where: { email: input.email }, select: { id: true } }),
      this.prisma.user.findUnique({ where: { username: input.username }, select: { id: true } }),
    ]);
    const clashes = [
      ...(emailTaken
        ? [
            {
              path: 'email',
              message: 'An account with this email already exists. Sign in instead.',
            },
          ]
        : []),
      ...(usernameTaken
        ? [{ path: 'username', message: 'That username is taken. Try another.' }]
        : []),
    ];
    if (clashes.length) throw AppError.validation(clashes);

    const passwordHash = await hashPassword(input.password);
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: input.email,
            username: input.username,
            displayName: input.displayName,
            passwordHash,
            isOwner: first ? true : null,
            createdAt: now,
            passwordChangedAt: now,
            lastLoginAt: now,
            // An emailed invitation proves the inbox; the setup wizard isn't needed after joining.
            emailVerifiedAt: invitation?.delivery === 'EMAIL' ? now : null,
            setupCompletedAt: invitation ? now : null,
            settings: { create: { timezone: input.timezone, currency: input.currency } },
            profile: {
              create: { dateOfBirth: toDateOnly(input.dateOfBirth) ?? null, updatedAt: now },
            },
          },
          select: SESSION_USER_SELECT,
        });
        await tx.sharedWorkspace.create({ data: { ownerId: user.id, type: 'SOLO' } });
        if (invitation) await this.partner.joinInTransaction(tx, invitation.id, user, now);
        const { token, session } = await this.sessions.create(user.id, clientMeta(req), tx);
        await this.audit.recordInTransaction(tx, {
          action: first ? AUDIT_ACTIONS.setupOwnerCreated : AUDIT_ACTIONS.accountRegistered,
          userId: user.id,
          req,
          entityType: 'user',
          entityId: user.id,
          metadata: { administrator: first, viaInvitation: Boolean(invitation) },
        });
        if (invitation) {
          await this.audit.recordInTransaction(tx, {
            action: AUDIT_ACTIONS.partnerJoined,
            userId: user.id,
            subjectUserId: invitation.ownerId,
            req,
            entityType: 'partner_invitation',
            entityId: invitation.id,
          });
        }
        return {
          authResult: {
            user: toAuthUser(user),
            session: toCurrentSession(session),
            token,
            tokenHash: session.tokenHash,
          } satisfies AuthResult,
          user,
        };
      });
      if (invitation) this.partner.announceJoin(invitation.workspaceId, result.user.id);
      if (!result.user.emailVerifiedAt) {
        await this.sendVerification(result.user, req, now).catch((error: unknown) =>
          this.ctx.logger.error({ err: error }, 'Could not send the verification email'),
        );
      }
      return result.authResult;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict(
          'That email or username was just taken, or the first account was created at the same moment. Try again.',
        );
      }
      throw error;
    }
  }

  // ── Email verification ───────────────────────────────────────────────────

  private async sendVerification(
    user: { id: string; email: string; displayName: string },
    req: Request,
    now: Date,
  ): Promise<void> {
    const token = generateToken(32);
    await this.prisma.emailVerification.create({
      data: {
        userId: user.id,
        email: user.email,
        tokenHash: sha256Hex(token),
        createdAt: now,
        expiresAt: new Date(now.getTime() + EMAIL_VERIFICATION_HOURS * HOUR_MS),
      },
    });
    const url = `${this.appUrl(req)}/verify-email#${token}`;
    await this.mailer.send(
      buildMail({
        kind: 'verify-email',
        to: user.email,
        subject: 'Confirm your email for SOLO LIVING SCHEDULE',
        greeting: `Hi ${user.displayName},`,
        lines: [
          'Please confirm this is your email address. Confirming lets you reset your password by email and send partner invitations.',
        ],
        action: { label: 'Confirm my email', url },
        footer: `This link works once, for ${EMAIL_VERIFICATION_HOURS} hours. If you didn't create an account, you can ignore this email.`,
      }),
    );
    await this.audit.record({
      action: AUDIT_ACTIONS.emailVerificationSent,
      userId: user.id,
      req,
    });
  }

  async resendVerification(
    userId: string,
    req: Request,
    now = new Date(),
  ): Promise<MessageResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.emailVerifiedAt) throw AppError.conflict('Your email is already confirmed.');
    const last = await this.prisma.emailVerification.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    if (last && now.getTime() - last.createdAt.getTime() < RESEND_GAP_MS) {
      throw new AppError(
        429,
        'RATE_LIMITED',
        'We just sent one. Wait a minute before asking again.',
      );
    }
    await this.prisma.emailVerification.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: now },
    });
    await this.sendVerification(user, req, now);
    return {
      message: this.mailer.delivers
        ? `We sent a new link to ${user.email}.`
        : "This server can't send email, so the link was written to the server's log.",
    };
  }

  async verifyEmail(token: string, req: Request, now = new Date()): Promise<MessageResponse> {
    const row = await this.prisma.emailVerification.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: { user: { select: { id: true, email: true, emailVerifiedAt: true } } },
    });
    if (!row || row.usedAt || row.expiresAt.getTime() <= now.getTime()) {
      throw linkInvalid(
        'This confirmation link is no longer valid. Ask for a new one in Settings.',
      );
    }
    if (row.user.email !== row.email) {
      throw linkInvalid('Your email address changed after this link was sent. Ask for a new one.');
    }
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.emailVerification.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) throw linkInvalid('This confirmation link was already used.');
      await tx.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: now } });
      await this.audit.recordInTransaction(tx, {
        action: AUDIT_ACTIONS.emailVerified,
        userId: row.userId,
        req,
      });
    });
    return { message: 'Your email is confirmed.' };
  }

  // ── Password reset by email ──────────────────────────────────────────────

  /** Always gives the same answer, so nobody can learn which emails have accounts. */
  async forgotPassword(email: string, req: Request, now = new Date()): Promise<MessageResponse> {
    const answer: MessageResponse = {
      message: this.mailer.delivers
        ? 'If an account uses that email, we sent it a link to choose a new password. It works for an hour.'
        : "If an account uses that email, a reset link was made. This server can't send email, so ask whoever runs it to read the link from the server's log.",
    };
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) return answer;
    const last = await this.prisma.passwordReset.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });
    if (last && now.getTime() - last.createdAt.getTime() < RESEND_GAP_MS) return answer;

    const token = generateToken(32);
    await this.prisma.$transaction([
      this.prisma.passwordReset.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      }),
      this.prisma.passwordReset.create({
        data: {
          userId: user.id,
          tokenHash: sha256Hex(token),
          createdAt: now,
          expiresAt: new Date(now.getTime() + PASSWORD_RESET_MINUTES * MINUTE_MS),
          ipAddress: getClientIp(req),
        },
      }),
    ]);
    await this.audit.record({ action: AUDIT_ACTIONS.passwordResetRequested, userId: user.id, req });
    const url = `${this.appUrl(req)}/reset-password#${token}`;
    await this.mailer
      .send(
        buildMail({
          kind: 'password-reset',
          to: user.email,
          subject: 'Choose a new password for SOLO LIVING SCHEDULE',
          greeting: `Hi ${user.displayName},`,
          lines: [
            'Someone (hopefully you) asked to reset the password for your account.',
            'Choosing a new password signs you out everywhere else.',
          ],
          action: { label: 'Choose a new password', url },
          footer: `This link works once, for ${PASSWORD_RESET_MINUTES} minutes. If you didn't ask for it, ignore this email: your password stays the same.`,
        }),
      )
      .catch((error: unknown) =>
        this.ctx.logger.error({ err: error }, 'Could not send the password reset email'),
      );
    return answer;
  }

  async resetPassword(input: ResetPasswordInput, req: Request, now = new Date()): Promise<void> {
    const row = await this.prisma.passwordReset.findUnique({
      where: { tokenHash: sha256Hex(input.token) },
      include: { user: true },
    });
    if (!row || row.usedAt || row.expiresAt.getTime() <= now.getTime()) {
      throw linkInvalid('This reset link is no longer valid. Ask for a new one.');
    }
    if (input.password.toLowerCase() === row.user.email.toLowerCase()) {
      throw AppError.validation([
        { path: 'password', message: 'Password must not be your email address' },
      ]);
    }
    const passwordHash = await hashPassword(input.password);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordReset.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) throw linkInvalid('This reset link was already used.');
      await tx.user.update({
        where: { id: row.userId },
        data: {
          passwordHash,
          passwordChangedAt: now,
          failedLoginCount: 0,
          lockedUntil: null,
          // Opening the emailed link proves the inbox.
          emailVerifiedAt: row.user.emailVerifiedAt ?? now,
        },
      });
      const signedOut = await this.sessions.revokeAllForUser(row.userId, undefined, tx);
      await this.audit.recordInTransaction(tx, {
        action: AUDIT_ACTIONS.passwordResetByEmail,
        userId: row.userId,
        req,
        metadata: { sessionsSignedOut: signedOut },
      });
    });
  }

  // ── Setup wizard ─────────────────────────────────────────────────────────

  async completeSetup(userId: string, input: CompleteSetupInput, req: Request, now = new Date()) {
    if (input.mode === 'PARTNER') {
      const membership = await this.prisma.workspaceMember.findUnique({ where: { userId } });
      if (membership?.status === 'ACTIVE') {
        throw new AppError(
          409,
          'ALREADY_CONNECTED',
          "You're already a partner in someone's workspace, so you can't start your own shared one. Choose Solo mode, or leave that workspace first.",
        );
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.sharedWorkspace.upsert({
        where: { ownerId: userId },
        create: { ownerId: userId, type: input.mode, name: input.workspaceName ?? null },
        update: {
          type: input.mode,
          ...(input.workspaceName !== undefined ? { name: input.workspaceName } : {}),
        },
      });
      await tx.user.update({ where: { id: userId }, data: { setupCompletedAt: now } });
      await this.audit.recordInTransaction(tx, {
        action: AUDIT_ACTIONS.setupCompleted,
        userId,
        req,
        metadata: { mode: input.mode },
      });
    });
  }

  // ── Profile ──────────────────────────────────────────────────────────────

  async profile(userId: string): Promise<ProfileDTO> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { profile: true, settings: true },
    });
    return {
      id: user.id,
      displayName: user.displayName,
      username: user.username,
      email: user.email,
      emailVerified: Boolean(user.emailVerifiedAt),
      dateOfBirth: user.profile?.dateOfBirth?.toISOString().slice(0, 10) ?? null,
      timezone: user.settings?.timezone ?? this.ctx.config.timezone,
      currency: user.settings?.currency ?? this.ctx.config.currency,
      avatarUrl: avatarUrlFor(user.id, user.profile?.avatarUpdatedAt),
      createdAt: user.createdAt.toISOString(),
    };
  }

  async updateProfile(userId: string, patch: ProfilePatchInput, req: Request, now = new Date()) {
    if (patch.username) {
      const taken = await this.prisma.user.findFirst({
        where: { username: patch.username, NOT: { id: userId } },
        select: { id: true },
      });
      if (taken)
        throw AppError.validation([
          { path: 'username', message: 'That username is taken. Try another.' },
        ]);
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        if (patch.displayName !== undefined || patch.username !== undefined) {
          await tx.user.update({
            where: { id: userId },
            data: {
              ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
              ...(patch.username !== undefined ? { username: patch.username } : {}),
            },
          });
        }
        if (patch.dateOfBirth !== undefined) {
          await tx.userProfile.upsert({
            where: { userId },
            create: { userId, dateOfBirth: toDateOnly(patch.dateOfBirth) ?? null, updatedAt: now },
            update: { dateOfBirth: toDateOnly(patch.dateOfBirth) ?? null },
          });
        }
        if (patch.timezone !== undefined || patch.currency !== undefined) {
          await tx.userSettings.upsert({
            where: { userId },
            create: {
              userId,
              timezone: patch.timezone ?? this.ctx.config.timezone,
              currency: patch.currency ?? this.ctx.config.currency,
            },
            update: {
              ...(patch.timezone ? { timezone: patch.timezone } : {}),
              ...(patch.currency ? { currency: patch.currency } : {}),
            },
          });
        }
        await this.audit.recordInTransaction(tx, {
          action: AUDIT_ACTIONS.profileUpdated,
          userId,
          req,
          metadata: { fields: Object.keys(patch) },
        });
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.validation([
          { path: 'username', message: 'That username is taken. Try another.' },
        ]);
      }
      throw error;
    }
    return this.profile(userId);
  }

  /**
   * Changes the sign-in email. The current password is needed, old confirmation and reset links
   * stop working, and the new address has to be confirmed.
   */
  async changeEmail(userId: string, input: ChangeEmailInput, req: Request, now = new Date()) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw AppError.validation([
        { path: 'currentPassword', message: 'Current password is incorrect' },
      ]);
    }
    if (input.email === user.email) {
      throw AppError.validation([{ path: 'email', message: 'That is already your email' }]);
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: userId },
          data: { email: input.email, emailVerifiedAt: null },
        });
        const open = { where: { userId, usedAt: null }, data: { usedAt: now } };
        await tx.emailVerification.updateMany(open);
        await tx.passwordReset.updateMany(open);
        await this.audit.recordInTransaction(tx, {
          action: AUDIT_ACTIONS.emailChanged,
          userId,
          req,
        });
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.validation([
          { path: 'email', message: 'Another account already uses that email' },
        ]);
      }
      throw error;
    }
    await this.sendVerification({ ...user, email: input.email }, req, now).catch((error: unknown) =>
      this.ctx.logger.error({ err: error }, 'Could not send the verification email'),
    );
    return this.profile(userId);
  }

  async setAvatar(userId: string, dataUrl: string, req: Request, now = new Date()) {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(dataUrl);
    if (!match) throw AppError.invalidField('dataUrl', 'Use a PNG, JPEG or WebP photo');
    const bytes = Buffer.from(match[2]!, 'base64');
    if (bytes.length === 0) throw AppError.invalidField('dataUrl', 'That photo is empty');
    if (bytes.length > AVATAR_MAX_BYTES)
      throw AppError.invalidField('dataUrl', 'Use a photo under 1 MB');
    const actual = sniffImage(bytes);
    if (!actual || actual !== match[1]) {
      throw AppError.invalidField('dataUrl', "That file isn't a PNG, JPEG or WebP photo");
    }
    await this.prisma.userProfile.upsert({
      where: { userId },
      create: { userId, avatar: bytes, avatarType: actual, avatarUpdatedAt: now, updatedAt: now },
      update: { avatar: bytes, avatarType: actual, avatarUpdatedAt: now },
    });
    await this.audit.record({
      action: AUDIT_ACTIONS.avatarChanged,
      userId,
      req,
      metadata: { removed: false },
    });
    return this.profile(userId);
  }

  async removeAvatar(userId: string, req: Request) {
    await this.prisma.userProfile.updateMany({
      where: { userId },
      data: { avatar: null, avatarType: null, avatarUpdatedAt: null },
    });
    await this.audit.record({
      action: AUDIT_ACTIONS.avatarChanged,
      userId,
      req,
      metadata: { removed: true },
    });
    return this.profile(userId);
  }

  /** A photo is shown to its owner and to the person they're connected with as partners. */
  async avatar(viewerId: string, userId: string): Promise<{ bytes: Buffer; type: string } | null> {
    if (viewerId !== userId && !(await this.partner.areConnected(viewerId, userId))) return null;
    const row = await this.prisma.userProfile.findUnique({
      where: { userId },
      select: { avatar: true, avatarType: true },
    });
    if (!row?.avatar || !row.avatarType) return null;
    return { bytes: Buffer.from(row.avatar), type: row.avatarType };
  }
}
