import type { NextFunction, Request, RequestHandler, Response } from 'express';
import {
  PARTNER_PERMISSION_KEYS,
  SPACE_HEADER,
  resolvePermissions,
  type Space,
  type PartnerPermission,
  type WorkspaceAccessDTO,
  type WorkspaceRole,
} from '@sls/shared';
import type { AppContext } from '../../context.ts';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { SessionService } from '../../services/session.service.ts';
import { clearSessionCookie } from '../../utils/cookies.ts';
import { AppError } from '../../utils/errors.ts';

/**
 * Who the signed-in person is in the shared workspace, resolved on the server for every
 * request (never cached), so a revoked partner or a changed permission takes effect at once.
 */
export interface AccessContext {
  /** personal: the signed-in person's own records. workspace: their partner's, as the partner. */
  space: Space;
  role: WorkspaceRole;
  /** The signed-in person: recorded as the actor of every change. */
  actorId: string;
  actorName: string;
  /** The owner whose records the workspace is about. */
  ownerId: string;
  ownerName: string;
  workspaceId: string;
  partner: { id: string; displayName: string } | null;
  permissions: Record<PartnerPermission, boolean>;
  /** Set when the signed-in person is an active partner in someone else's workspace. */
  partnerOf: { ownerId: string; ownerName: string; workspaceId: string } | null;
}

const ALL_ALLOWED = Object.fromEntries(PARTNER_PERMISSION_KEYS.map((k) => [k, true])) as Record<
  PartnerPermission,
  boolean
>;

/**
 * V2: everyone has their own life (the personal space), where they are the owner of their own
 * records. Someone who accepted a partner invitation can also work in that person's workspace
 * (the workspace space), as the partner, within the permissions they were given.
 * Null when the workspace space is asked for and the person isn't an active partner there.
 */
export async function resolveAccess(
  prisma: PrismaClient,
  user: { id: string; displayName: string },
  space: Space = 'personal',
): Promise<AccessContext | null> {
  const membership = await prisma.workspaceMember.findUnique({
    where: { userId: user.id },
    include: {
      workspace: {
        include: {
          owner: { select: { id: true, displayName: true } },
          permissions: { where: { role: 'PARTNER' } },
        },
      },
    },
  });
  const active =
    membership && membership.status === 'ACTIVE' && membership.workspace.ownerId !== user.id
      ? membership
      : null;
  const partnerOf = active
    ? {
        ownerId: active.workspace.owner.id,
        ownerName: active.workspace.owner.displayName,
        workspaceId: active.workspace.id,
      }
    : null;

  if (space === 'workspace') {
    if (!active) return null;
    const ws = active.workspace;
    return {
      space: 'workspace',
      role: 'PARTNER',
      actorId: user.id,
      actorName: user.displayName,
      ownerId: ws.owner.id,
      ownerName: ws.owner.displayName,
      workspaceId: ws.id,
      partner: { id: user.id, displayName: user.displayName },
      permissions: resolvePermissions(ws.permissions),
      partnerOf,
    };
  }

  const workspace = await prisma.sharedWorkspace.upsert({
    where: { ownerId: user.id },
    create: { ownerId: user.id },
    update: {},
    include: {
      members: {
        where: { status: 'ACTIVE' },
        include: { user: { select: { id: true, displayName: true } } },
      },
    },
  });
  const partner = workspace.members[0]?.user ?? null;
  return {
    space: 'personal',
    role: 'OWNER',
    actorId: user.id,
    actorName: user.displayName,
    ownerId: user.id,
    ownerName: user.displayName,
    workspaceId: workspace.id,
    partner: partner ? { id: partner.id, displayName: partner.displayName } : null,
    permissions: ALL_ALLOWED,
    partnerOf,
  };
}

/** The space a request asks for (header x-sls-space). Anything but "workspace" is personal. */
export function requestedSpace(req: Request): Space {
  if (req.get(SPACE_HEADER) === 'workspace') return 'workspace';
  // The live event stream (EventSource) can't send headers, so it says so in the address.
  if (req.method === 'GET' && req.path === '/events' && req.query.space === 'workspace') {
    return 'workspace';
  }
  return 'personal';
}

export function toAccessDTO(access: AccessContext): WorkspaceAccessDTO {
  return {
    role: access.role,
    workspaceId: access.workspaceId,
    ownerId: access.ownerId,
    ownerName: access.ownerName,
    partner: access.partner,
    permissions: PARTNER_PERMISSION_KEYS.filter((k) => access.permissions[k]),
  };
}

/**
 * Runs after the session loader. Resolves the space the request asks for. A request for a
 * partner workspace the person no longer belongs to is answered from their own space for the
 * sign-in routes (so the app can switch back) and refused everywhere else (workspaceGate), so a
 * change meant for someone else can never land in the wrong place.
 */
export function accessLoader(ctx: AppContext, sessions: SessionService): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) return next();
    let access = await resolveAccess(ctx.prisma, req.auth.user, requestedSpace(req));
    if (!access) {
      req.workspaceUnavailable = true;
      access = await resolveAccess(ctx.prisma, req.auth.user, 'personal');
    }
    if (!access) {
      await sessions.revokeByTokenHash(req.auth.tokenHash);
      clearSessionCookie(res, ctx.config);
      req.auth = undefined;
      return next();
    }
    req.access = access;
    next();
  };
}

/** Refuses requests made for a partner workspace the person can't use (see accessLoader). */
export const workspaceGate: RequestHandler = (req, _res, next) => {
  if (!req.workspaceUnavailable) return next();
  const path = req.path;
  if (path.startsWith('/auth') || path.startsWith('/system') || path === '/events') return next();
  throw new AppError(
    403,
    'WORKSPACE_UNAVAILABLE',
    "You're no longer a partner in that workspace. Switch back to your own space.",
  );
};

/** Whole-server operations (backups, restores, deleting all data): the administrator only. */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.auth?.user.isOwner !== true) {
    throw AppError.forbidden(
      'Only the administrator of this server (the first account created) can do this.',
    );
  }
  next();
};

export function getAccess(req: Request): AccessContext {
  if (!req.access) throw AppError.unauthenticated();
  return req.access;
}

export const requireOwner: RequestHandler = (req, _res, next) => {
  if (getAccess(req).role !== 'OWNER') {
    throw AppError.forbidden('Only the account owner can do this. Switch to your own space first.');
  }
  next();
};

/**
 * Areas a partner may reach at all. Each still checks her permissions per action; everything
 * else (finance, health, sleep, AI settings, backups…) is owner-only by default.
 */
const PARTNER_AREAS = [
  '/auth',
  '/system',
  '/users',
  '/invitations',
  '/workspace',
  '/partner',
  '/notifications',
  '/settings',
  '/schedules',
  '/tasks',
  '/task-categories',
  '/events',
  '/notes',
  '/messages',
  // Transactions only, and only with "Manage financial transactions" (checked in the router).
  '/finance',
] as const;

/** Default-deny for partners: anything not listed above is owner-only. */
export const partnerGate: RequestHandler = (req, _res, next) => {
  if (!req.access || req.access.role === 'OWNER') return next();
  const path = req.path;
  if (!PARTNER_AREAS.some((area) => path === area || path.startsWith(`${area}/`))) {
    throw AppError.forbidden('Your partner account cannot open this part of the app.');
  }
  next();
};

/**
 * The id whose records a shared action works on (always the workspace owner's), after
 * checking the permission. Owners pass every check.
 */
export function ownerFor(req: Request, ...needed: PartnerPermission[]): string {
  const access = getAccess(req);
  for (const permission of needed) {
    if (!access.permissions[permission]) {
      throw AppError.forbidden(
        `${access.ownerName} hasn't given your account permission to do this.`,
      );
    }
  }
  return access.ownerId;
}

/** True when the signed-in person may do this. */
export function can(req: Request, permission: PartnerPermission): boolean {
  return getAccess(req).permissions[permission];
}
