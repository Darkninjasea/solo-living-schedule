import type { SessionInfo } from '@sls/shared';
import type { AppContext } from '../context.ts';
import type { Prisma } from '../lib/prisma.ts';
import { generateToken, sha256Hex } from '../utils/crypto.ts';

export interface SessionUser {
  id: string;
  email: string;
  username: string | null;
  displayName: string;
  /** True for the installation's administrator. */
  isOwner: boolean | null;
  emailVerifiedAt: Date | null;
  setupCompletedAt: Date | null;
  createdAt: Date;
  lastLoginAt: Date | null;
  passwordChangedAt: Date;
  profile: { avatarUpdatedAt: Date | null } | null;
}

/** The user fields every signed-in request needs (see toAuthUser). */
export const SESSION_USER_SELECT = {
  id: true,
  email: true,
  username: true,
  displayName: true,
  isOwner: true,
  emailVerifiedAt: true,
  setupCompletedAt: true,
  createdAt: true,
  lastLoginAt: true,
  passwordChangedAt: true,
  profile: { select: { avatarUpdatedAt: true } },
} as const;

export interface ResolvedSession {
  session: {
    id: string;
    createdAt: Date;
    lastSeenAt: Date;
    expiresAt: Date;
  };
  user: SessionUser;
  tokenHash: string;
}

export interface ClientMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

/** Maximum length of a raw session token we are willing to hash (defends against huge cookies). */
const MAX_TOKEN_LENGTH = 128;

type Db = AppContext['prisma'] | Prisma.TransactionClient;

export class SessionService {
  constructor(private readonly ctx: AppContext) {}

  /** Creates a session and returns the raw token. Only its SHA-256 hash is stored. */
  async create(userId: string, meta: ClientMeta, db: Db = this.ctx.prisma) {
    const token = generateToken(32);
    const now = new Date();
    const session = await db.session.create({
      data: {
        userId,
        tokenHash: sha256Hex(token),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + this.ctx.config.session.maxAgeMs),
      },
    });
    return { token, session };
  }

  /**
   * Looks up a session by raw token. Returns null (and removes the row) when the session
   * has passed its absolute expiry or has been idle longer than the idle timeout.
   */
  async resolve(rawToken: string, now: Date = new Date()): Promise<ResolvedSession | null> {
    if (!rawToken || rawToken.length > MAX_TOKEN_LENGTH) return null;
    const tokenHash = sha256Hex(rawToken);

    const session = await this.ctx.prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: { select: SESSION_USER_SELECT },
      },
    });
    if (!session) return null;

    if (this.isExpired(session, now)) {
      await this.ctx.prisma.session.deleteMany({ where: { id: session.id } });
      return null;
    }

    return {
      session: {
        id: session.id,
        createdAt: session.createdAt,
        lastSeenAt: session.lastSeenAt,
        expiresAt: session.expiresAt,
      },
      user: session.user,
      tokenHash,
    };
  }

  isExpired(session: { expiresAt: Date; lastSeenAt: Date }, now: Date = new Date()): boolean {
    return (
      session.expiresAt.getTime() <= now.getTime() ||
      now.getTime() - session.lastSeenAt.getTime() >= this.ctx.config.session.idleTimeoutMs
    );
  }

  /** Records activity, throttled so that busy clients do not write on every request. */
  async touch(sessionId: string, lastSeenAt: Date, now: Date = new Date()): Promise<void> {
    if (now.getTime() - lastSeenAt.getTime() < this.ctx.config.session.touchIntervalMs) return;
    await this.ctx.prisma.session.updateMany({
      where: { id: sessionId },
      data: { lastSeenAt: now },
    });
  }

  async revoke(userId: string, sessionId: string): Promise<boolean> {
    const result = await this.ctx.prisma.session.deleteMany({ where: { id: sessionId, userId } });
    return result.count > 0;
  }

  async revokeByTokenHash(tokenHash: string): Promise<void> {
    await this.ctx.prisma.session.deleteMany({ where: { tokenHash } });
  }

  async revokeAllForUser(
    userId: string,
    exceptSessionId?: string,
    db: Db = this.ctx.prisma,
  ): Promise<number> {
    const result = await db.session.deleteMany({
      where: { userId, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    });
    return result.count;
  }

  activeSessionsWhere(userId: string, now: Date = new Date()): Prisma.SessionWhereInput {
    return {
      userId,
      expiresAt: { gt: now },
      lastSeenAt: { gt: new Date(now.getTime() - this.ctx.config.session.idleTimeoutMs) },
    };
  }

  async listForUser(userId: string, currentSessionId: string): Promise<SessionInfo[]> {
    const sessions = await this.ctx.prisma.session.findMany({
      where: this.activeSessionsWhere(userId),
      orderBy: { lastSeenAt: 'desc' },
      take: 100,
    });
    return sessions.map((s) => ({
      id: s.id,
      createdAt: s.createdAt.toISOString(),
      lastSeenAt: s.lastSeenAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      current: s.id === currentSessionId,
    }));
  }

  /** Deletes expired and idle sessions. Returns the number removed. */
  async purgeExpired(now: Date = new Date()): Promise<number> {
    const result = await this.ctx.prisma.session.deleteMany({
      where: {
        OR: [
          { expiresAt: { lte: now } },
          { lastSeenAt: { lte: new Date(now.getTime() - this.ctx.config.session.idleTimeoutMs) } },
        ],
      },
    });
    return result.count;
  }
}
