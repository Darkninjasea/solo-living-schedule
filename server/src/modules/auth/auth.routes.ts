import { Router, type Request, type Response } from 'express';
import type { CsrfResponse, MeResponse } from '@sls/shared';
import {
  acceptInvitationSchema,
  changePasswordSchema,
  completeSetupSchema,
  forgotPasswordSchema,
  idParamSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  setupOwnerSchema,
  verifyEmailSchema,
} from '@sls/validation';
import type { AppContext } from '../../context.ts';
import { getAuth, requireAuth } from '../../middleware/auth.ts';
import type { RateLimiters } from '../../middleware/rate-limit.ts';
import type { Services } from '../../services/index.ts';
import { clearSessionCookie, setCsrfCookie, setSessionCookie } from '../../utils/cookies.ts';
import { parseWith } from '../../utils/http.ts';
import { getAccess, resolveAccess, toAccessDTO } from '../partner/access.ts';
import { toAuthUser, toCurrentSession, type AuthResult } from './auth.service.ts';

export function createAuthRouter(
  ctx: AppContext,
  services: Services,
  limiters: RateLimiters,
): Router {
  const router = Router();
  const { config } = ctx;

  /** Issues a fresh CSRF token bound to the session (or anonymous state) and returns it. */
  const issueCsrf = (res: Response, sessionTokenHash: string | null): string => {
    const token = services.csrf.issue(sessionTokenHash);
    setCsrfCookie(res, config, token);
    return token;
  };

  const sendAuthResult = async (res: Response, result: AuthResult, status: number) => {
    setSessionCookie(res, config, result.token, new Date(result.session.expiresAt));
    const csrfToken = issueCsrf(res, result.tokenHash);
    const access = await resolveAccess(ctx.prisma, result.user);
    res.status(status).json({
      user: result.user,
      session: result.session,
      ...(access
        ? {
            access: toAccessDTO(access),
            space: access.space,
            partnerOf: access.partnerOf
              ? { ownerId: access.partnerOf.ownerId, ownerName: access.partnerOf.ownerName }
              : null,
          }
        : {}),
      csrfToken,
    });
  };

  router.get('/setup-status', async (_req, res) => {
    res.json(await services.auth.getSetupStatus(services.mailer.delivers));
  });

  /** V2 sign-up: anyone (REGISTRATION=open) or people with an invitation (invite-only). */
  router.post('/register', limiters.auth, async (req, res) => {
    const input = parseWith(registerSchema, req.body);
    const result = await services.account.register(input, req);
    if (req.auth) await services.sessions.revokeByTokenHash(req.auth.tokenHash);
    await sendAuthResult(res, result, 201);
  });

  router.post('/verify-email', limiters.auth, async (req, res) => {
    const { token } = parseWith(verifyEmailSchema, req.body);
    res.json(await services.account.verifyEmail(token, req));
  });

  router.post('/resend-verification', requireAuth, limiters.auth, async (req, res) => {
    res.json(await services.account.resendVerification(getAuth(req).user.id, req));
  });

  router.post('/forgot-password', limiters.auth, async (req, res) => {
    const { email } = parseWith(forgotPasswordSchema, req.body);
    res.status(202).json(await services.account.forgotPassword(email, req));
  });

  router.post('/reset-password', limiters.auth, async (req, res) => {
    const input = parseWith(resetPasswordSchema, req.body);
    await services.account.resetPassword(input, req);
    if (req.auth) clearSessionCookie(res, config);
    res.status(204).end();
  });

  /** The setup wizard's last step: Solo or Partner mode. */
  router.post('/complete-setup', requireAuth, async (req, res) => {
    const input = parseWith(completeSetupSchema, req.body);
    await services.account.completeSetup(getAuth(req).user.id, input, req);
    res.status(204).end();
  });

  router.get('/csrf', (req: Request, res: Response) => {
    const binding = req.auth?.tokenHash ?? null;
    const existing: unknown = req.cookies?.[config.cookies.csrfName];
    // Reuse a still-valid token so several open tabs do not invalidate each other.
    const csrfToken =
      typeof existing === 'string' && services.csrf.verify(existing, binding)
        ? existing
        : issueCsrf(res, binding);
    const body: CsrfResponse = { csrfToken };
    res.json(body);
  });

  router.post('/setup', limiters.auth, async (req, res) => {
    const input = parseWith(setupOwnerSchema, req.body);
    const result = await services.auth.setupOwner(input, req);
    await sendAuthResult(res, result, 201);
  });

  /** Joins as the partner from an invitation link, then signs her in. */
  router.post('/accept-invitation', limiters.auth, async (req, res) => {
    const input = parseWith(acceptInvitationSchema, req.body);
    const result = await services.partner.accept(input, req);
    if (req.auth) await services.sessions.revokeByTokenHash(req.auth.tokenHash);
    await sendAuthResult(res, result, 201);
  });

  router.post('/login', limiters.auth, async (req, res) => {
    const input = parseWith(loginSchema, req.body);
    const result = await services.auth.login(input, req);
    // Never keep a pre-existing session alongside a fresh sign-in (session fixation).
    if (req.auth) await services.sessions.revokeByTokenHash(req.auth.tokenHash);
    await sendAuthResult(res, result, 200);
  });

  router.post('/logout', async (req, res) => {
    await services.auth.logout(req.auth, req);
    clearSessionCookie(res, config);
    const body: CsrfResponse = { csrfToken: issueCsrf(res, null) };
    res.json(body);
  });

  router.get('/me', requireAuth, (req, res) => {
    const auth = getAuth(req);
    const access = getAccess(req);
    const body: MeResponse = {
      user: toAuthUser(auth.user),
      session: toCurrentSession(auth.session),
      access: toAccessDTO(access),
      space: access.space,
      partnerOf: access.partnerOf
        ? { ownerId: access.partnerOf.ownerId, ownerName: access.partnerOf.ownerName }
        : null,
    };
    res.json(body);
  });

  router.post('/change-password', requireAuth, limiters.auth, async (req, res) => {
    const input = parseWith(changePasswordSchema, req.body);
    await services.auth.changePassword(getAuth(req), input, req);
    res.status(204).end();
  });

  router.get('/sessions', requireAuth, async (req, res) => {
    const auth = getAuth(req);
    res.json({ items: await services.sessions.listForUser(auth.user.id, auth.session.id) });
  });

  router.delete('/sessions/:id', requireAuth, async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await services.auth.revokeSession(getAuth(req), id, req);
    res.status(204).end();
  });

  return router;
}
