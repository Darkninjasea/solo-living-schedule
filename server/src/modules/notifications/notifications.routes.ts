import { Router } from 'express';
import {
  idParamSchema,
  notificationListQuerySchema,
  notificationPreferencesSchema,
} from '@sls/validation';
import { getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';

/** Mounted behind requireAuth. */
export function createNotificationsRouter(services: Services): Router {
  const router = Router();
  const userId = (req: Parameters<typeof getAuth>[0]) => getAuth(req).user.id;

  router.get('/', async (req, res) => {
    const query = parseWith(notificationListQuerySchema, req.query);
    res.json(await services.notifications.list(userId(req), query));
  });

  // Each person's own notification choices.
  router.get('/preferences', async (req, res) => {
    res.json({ preferences: await services.collab.preferences(userId(req)) });
  });
  router.patch('/preferences', async (req, res) => {
    const patch = parseWith(notificationPreferencesSchema, req.body);
    res.json({ preferences: await services.collab.setPreferences(userId(req), patch) });
  });

  // Lightweight endpoint the clients poll for the badge.
  router.get('/unread-count', async (req, res) => {
    res.json({ count: await services.notifications.unreadCount(userId(req)) });
  });

  router.patch('/:id/read', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ notification: await services.notifications.markRead(userId(req), id) });
  });

  router.post('/read-all', async (req, res) => {
    res.json({ updated: await services.notifications.markAllRead(userId(req)) });
  });

  return router;
}
