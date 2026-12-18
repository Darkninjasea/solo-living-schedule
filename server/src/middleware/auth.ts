import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppContext } from '../context.ts';
import type { ResolvedSession, SessionService } from '../services/session.service.ts';
import { clearSessionCookie } from '../utils/cookies.ts';
import { AppError } from '../utils/errors.ts';

/** Attaches req.auth when the session cookie maps to a valid session. Never rejects by itself. */
export function sessionLoader(ctx: AppContext, sessions: SessionService): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const raw: unknown = req.cookies?.[ctx.config.cookies.sessionName];
    if (typeof raw !== 'string' || raw.length === 0) return next();

    const resolved = await sessions.resolve(raw);
    if (!resolved) {
      clearSessionCookie(res, ctx.config);
      return next();
    }

    req.auth = resolved;
    await sessions.touch(resolved.session.id, resolved.session.lastSeenAt);
    next();
  };
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.auth) throw AppError.unauthenticated();
  next();
};

/** Narrows req.auth inside handlers mounted behind requireAuth. */
export function getAuth(req: Request): ResolvedSession {
  if (!req.auth) throw AppError.unauthenticated();
  return req.auth;
}
