import type { RequestHandler } from 'express';
import { CSRF_HEADER } from '@sls/shared';
import type { AppContext } from '../context.ts';
import type { CsrfService } from '../services/csrf.service.ts';
import { safeEqual } from '../utils/crypto.ts';
import { AppError } from '../utils/errors.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Rejects state-changing requests unless the X-CSRF-Token header matches the CSRF cookie
 * and carries a valid signature bound to the caller's current session.
 * Must run after sessionLoader.
 */
export function csrfProtection(ctx: AppContext, csrf: CsrfService): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();

    const headerToken = req.get(CSRF_HEADER);
    const cookieToken: unknown = req.cookies?.[ctx.config.cookies.csrfName];

    if (
      !headerToken ||
      typeof cookieToken !== 'string' ||
      !safeEqual(headerToken, cookieToken) ||
      !csrf.verify(headerToken, req.auth?.tokenHash ?? null)
    ) {
      throw AppError.csrf();
    }
    next();
  };
}
