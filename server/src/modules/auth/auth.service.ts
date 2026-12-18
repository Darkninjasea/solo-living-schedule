import type { Request } from 'express';
import {
  API_PREFIX,
  type AuthUser,
  type CurrentSession,
  type SetupStatusResponse,
} from '@sls/shared';
import type { ChangePasswordInput, LoginInput, SetupOwnerInput } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import { isUniqueConstraintError } from '../../lib/prisma.ts';
import { AUDIT_ACTIONS, type AuditService } from '../../services/audit.service.ts';
import {
  burnPasswordVerification,
  hashPassword,
  passwordNeedsRehash,
  verifyPassword,
} from '../../services/password.service.ts';
import type {
  ClientMeta,
  ResolvedSession,
  SessionService,
} from '../../services/session.service.ts';
import { safeEqual } from '../../utils/crypto.ts';
import { AppError } from '../../utils/errors.ts';
import { getClientIp, getUserAgent } from '../../utils/http.ts';

export interface AuthResult {
  user: AuthUser;
  session: CurrentSession;
  /** Raw session token — goes only into the HttpOnly cookie. */
  token: string;
  tokenHash: string;
}

interface UserRow {
  id: string;
  email: string;
  username?: string | null;
  displayName: string;
  isOwner?: boolean | null;
  emailVerifiedAt?: Date | null;
  setupCompletedAt?: Date | null;
  createdAt: Date;
  lastLoginAt: Date | null;
  profile?: { avatarUpdatedAt: Date | null } | null;
}

/** Where the profile photo is served; the version changes whenever the photo does. */
export function avatarUrlFor(userId: string, updatedAt: Date | null | undefined): string | null {
  return updatedAt ? `${API_PREFIX}/users/${userId}/avatar?v=${updatedAt.getTime()}` : null;
}

export function toAuthUser(user: UserRow): AuthUser {
  return {
    id: user.id,
    email: user.email,
    username: user.username ?? null,
    displayName: user.displayName,
    emailVerified: Boolean(user.emailVerifiedAt),
    setupCompleted: Boolean(user.setupCompletedAt),
    avatarUrl: avatarUrlFor(user.id, user.profile?.avatarUpdatedAt),
    isAdmin: user.isOwner === true,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  };
}

export function toCurrentSession(session: {
  id: string;
  createdAt: Date;
  expiresAt: Date;
}): CurrentSession {
  return {
    id: session.id,
    createdAt: session.createdAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
  };
}

export function clientMeta(req: Request): ClientMeta {
  return { ipAddress: getClientIp(req), userAgent: getUserAgent(req) };
}

const setupCompleted = () =>
  new AppError(409, 'SETUP_COMPLETED', 'The owner account already exists. Please sign in.');

export class AuthService {
  constructor(
    private readonly ctx: AppContext,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  async getSetupStatus(emailDelivery: boolean): Promise<SetupStatusResponse> {
    const users = await this.ctx.prisma.user.count();
    return {
      setupRequired: users === 0,
      setupTokenRequired: Boolean(this.ctx.config.setupToken),
      registration: this.ctx.config.registration,
      emailDelivery,
    };
  }

  /**
   * Creates the single owner account and signs them in. Registration closes permanently
   * afterwards: the unique index on users.is_owner rejects a second owner even when two
   * setup requests race each other.
   */
  async setupOwner(input: SetupOwnerInput, req: Request): Promise<AuthResult> {
    if ((await this.ctx.prisma.user.count()) > 0) throw setupCompleted();

    const requiredToken = this.ctx.config.setupToken;
    if (requiredToken && !(input.setupToken && safeEqual(input.setupToken, requiredToken))) {
      throw new AppError(403, 'SETUP_TOKEN_INVALID', 'The setup token is missing or incorrect');
    }

    // Hash before opening the transaction: Argon2id is deliberately slow.
    const passwordHash = await hashPassword(input.password);
    const now = new Date();

    try {
      return await this.ctx.prisma.$transaction(async (tx) => {
        if ((await tx.user.count()) > 0) throw setupCompleted();

        const user = await tx.user.create({
          data: {
            email: input.email,
            displayName: input.displayName,
            passwordHash,
            isOwner: true,
            createdAt: now,
            passwordChangedAt: now,
            lastLoginAt: now,
            // The original first-run screen has no wizard: the account starts in Solo mode.
            setupCompletedAt: now,
            settings: {
              create: { timezone: this.ctx.config.timezone, currency: this.ctx.config.currency },
            },
          },
        });
        const { token, session } = await this.sessions.create(user.id, clientMeta(req), tx);
        await this.audit.recordInTransaction(tx, {
          action: AUDIT_ACTIONS.setupOwnerCreated,
          userId: user.id,
          req,
          entityType: 'user',
          entityId: user.id,
        });

        return {
          user: toAuthUser(user),
          session: toCurrentSession(session),
          token,
          tokenHash: session.tokenHash,
        };
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) throw setupCompleted();
      throw error;
    }
  }

  async login(input: LoginInput, req: Request): Promise<AuthResult> {
    const { config, prisma } = this.ctx;
    const user = input.identifier.includes('@')
      ? await prisma.user.findUnique({ where: { email: input.identifier } })
      : await prisma.user.findUnique({ where: { username: input.identifier } });

    if (!user) {
      await burnPasswordVerification(input.password);
      await this.audit.record({
        action: AUDIT_ACTIONS.loginFailure,
        req,
        metadata: { reason: 'unknown_account' },
      });
      throw AppError.invalidCredentials();
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
      await this.audit.record({
        action: AUDIT_ACTIONS.loginFailure,
        userId: user.id,
        req,
        metadata: { reason: 'account_locked' },
      });
      throw AppError.locked((user.lockedUntil.getTime() - now.getTime()) / 1000);
    }

    const valid = await verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      const updated = await prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: { increment: 1 } },
        select: { failedLoginCount: true },
      });
      await this.audit.record({
        action: AUDIT_ACTIONS.loginFailure,
        userId: user.id,
        req,
        metadata: { reason: 'invalid_password', consecutiveFailures: updated.failedLoginCount },
      });

      if (updated.failedLoginCount >= config.login.maxFailedAttempts) {
        const lockedUntil = new Date(now.getTime() + config.login.lockoutMs);
        await prisma.user.update({
          where: { id: user.id },
          data: { lockedUntil, failedLoginCount: 0 },
        });
        await this.audit.record({
          action: AUDIT_ACTIONS.accountLocked,
          userId: user.id,
          req,
          metadata: { lockedUntil: lockedUntil.toISOString() },
        });
        throw AppError.locked(config.login.lockoutMs / 1000);
      }
      throw AppError.invalidCredentials();
    }

    // V2: every account has its own space, so anyone with the right password may sign in.
    // Whether they can still open a partner's workspace is decided per request (access.ts).

    // Upgrade the hash transparently if our Argon2 parameters have been strengthened.
    const upgradedHash = passwordNeedsRehash(user.passwordHash)
      ? await hashPassword(input.password)
      : undefined;

    return prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: now,
          ...(upgradedHash ? { passwordHash: upgradedHash } : {}),
        },
        include: { profile: { select: { avatarUpdatedAt: true } } },
      });
      const { token, session } = await this.sessions.create(user.id, clientMeta(req), tx);
      await this.audit.recordInTransaction(tx, {
        action: AUDIT_ACTIONS.loginSuccess,
        userId: user.id,
        req,
      });
      return {
        user: toAuthUser(updatedUser),
        session: toCurrentSession(session),
        token,
        tokenHash: session.tokenHash,
      };
    });
  }

  async logout(auth: ResolvedSession | undefined, req: Request): Promise<void> {
    if (!auth) return;
    await this.sessions.revokeByTokenHash(auth.tokenHash);
    await this.audit.record({ action: AUDIT_ACTIONS.logout, userId: auth.user.id, req });
  }

  /** Changes the password and signs out every other session. */
  async changePassword(
    auth: ResolvedSession,
    input: ChangePasswordInput,
    req: Request,
  ): Promise<void> {
    const user = await this.ctx.prisma.user.findUnique({ where: { id: auth.user.id } });
    if (!user) throw AppError.unauthenticated();

    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw AppError.validation([
        { path: 'currentPassword', message: 'Current password is incorrect' },
      ]);
    }

    const passwordHash = await hashPassword(input.newPassword);
    await this.ctx.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordChangedAt: new Date(),
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });
      const revoked = await this.sessions.revokeAllForUser(user.id, auth.session.id, tx);
      await this.audit.recordInTransaction(tx, {
        action: AUDIT_ACTIONS.passwordChanged,
        userId: user.id,
        req,
        metadata: { otherSessionsSignedOut: revoked },
      });
    });
  }

  async revokeSession(auth: ResolvedSession, sessionId: string, req: Request): Promise<void> {
    if (sessionId === auth.session.id) {
      throw AppError.badRequest('Use "Sign out" to end the session you are using now');
    }
    const revoked = await this.sessions.revoke(auth.user.id, sessionId);
    if (!revoked) throw AppError.notFound('Session not found');
    await this.audit.record({
      action: AUDIT_ACTIONS.sessionRevoked,
      userId: auth.user.id,
      req,
      entityType: 'session',
      entityId: sessionId,
    });
  }
}
