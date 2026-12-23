import { Router, type RequestHandler } from 'express';
import {
  avatarUploadSchema,
  changeEmailSchema,
  idParamSchema,
  profilePatchSchema,
} from '@sls/validation';
import { getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { AppError } from '../../utils/errors.ts';
import { parseWith } from '../../utils/http.ts';

/** /users: your own profile and photo, and the photos of you and your partner. */
export function createUsersRouter(services: Services, authLimiter: RequestHandler): Router {
  const router = Router();
  const { account } = services;

  router.get('/me/profile', async (req, res) => {
    res.json({ profile: await account.profile(getAuth(req).user.id) });
  });

  router.patch('/me/profile', async (req, res) => {
    const patch = parseWith(profilePatchSchema, req.body);
    res.json({ profile: await account.updateProfile(getAuth(req).user.id, patch, req) });
  });

  router.post('/me/email', authLimiter, async (req, res) => {
    const input = parseWith(changeEmailSchema, req.body);
    res.json({ profile: await account.changeEmail(getAuth(req).user.id, input, req) });
  });

  router.put('/me/avatar', async (req, res) => {
    const { dataUrl } = parseWith(avatarUploadSchema, req.body);
    res.json({ profile: await account.setAvatar(getAuth(req).user.id, dataUrl, req) });
  });

  router.delete('/me/avatar', async (req, res) => {
    res.json({ profile: await account.removeAvatar(getAuth(req).user.id, req) });
  });

  router.get('/:id/avatar', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const photo = await account.avatar(getAuth(req).user.id, id);
    if (!photo) throw AppError.notFound('No photo');
    res.setHeader('Content-Type', photo.type);
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Private to the viewer; the address changes when the photo does.
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.end(photo.bytes);
  });

  return router;
}
