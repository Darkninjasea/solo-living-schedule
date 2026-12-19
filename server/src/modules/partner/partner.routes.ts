import { Router, type RequestHandler } from 'express';
import {
  idParamSchema,
  invitationInputSchema,
  invitationTokenSchema,
  joinWorkspaceSchema,
  partnerRoleSchema,
  permissionsPatchSchema,
} from '@sls/validation';
import { getAuth, requireAuth } from '../../middleware/auth.ts';
import { z } from 'zod';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';
import { getAccess, requireOwner } from './access.ts';

/**
 * /workspace: the owner manages the partner, invitations and permissions. Joining and leaving
 * are done from the person's own space, with their own account.
 */
export function createWorkspaceRouter(services: Services): Router {
  const router = Router();
  const { partner } = services;
  router.use(requireOwner);
  /** Accept an invitation with the account you're signed in with. */
  router.post('/join', async (req, res) => {
    const { token } = parseWith(joinWorkspaceSchema, req.body);
    const user = getAuth(req).user;
    res.status(201).json(await partner.joinWithAccount(user, token, req));
  });
  /** V2: the partner's role: a preset (applies its permissions) or a named custom role. */
  router.patch('/role', async (req, res) => {
    const input = parseWith(partnerRoleSchema, req.body);
    res.json(await partner.setRole(getAuth(req).user.id, input, req));
  });
  /** Leave the workspace you joined as a partner. Your own records stay. */
  router.post('/leave', async (req, res) => {
    await partner.leave(getAuth(req).user.id, req);
    res.status(204).end();
  });
  router.get('/', async (req, res) => {
    res.json(await partner.workspace(getAccess(req).ownerId));
  });
  router.post('/invitations', async (req, res) => {
    const input = parseWith(invitationInputSchema, req.body);
    res.status(201).json(await partner.invite(getAccess(req).ownerId, input, req));
  });
  router.delete('/invitations/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await partner.revokeInvitation(getAccess(req).ownerId, id, req);
    res.status(204).end();
  });
  router.patch('/permissions', async (req, res) => {
    const patch = parseWith(permissionsPatchSchema, req.body);
    res.json(await partner.updatePermissions(getAccess(req).ownerId, patch, req));
  });
  router.post('/partner/revoke', async (req, res) => {
    res.json(await partner.revokePartner(getAccess(req).ownerId, req));
  });
  return router;
}

/** /invitations/preview: public, rate-limited; the token comes in the body, never the URL. */
export function createInvitationsRouter(services: Services, limiter: RequestHandler): Router {
  const router = Router();
  router.post('/preview', limiter, async (req, res) => {
    const { token } = parseWith(z.object({ token: invitationTokenSchema }), req.body);
    res.json({ invitation: await services.partner.preview(token) });
  });
  // V2: invitations to the signed-in person's confirmed email, answered inside the app.
  router.get('/mine', requireAuth, async (req, res) => {
    res.json(await services.partner.invitationsFor(getAuth(req).user));
  });
  router.post('/:id/accept', requireAuth, limiter, async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.status(201).json(await services.partner.acceptById(getAuth(req).user, id, req));
  });
  router.post('/:id/decline', requireAuth, limiter, async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await services.partner.declineById(getAuth(req).user, id, req);
    res.status(204).end();
  });
  return router;
}
