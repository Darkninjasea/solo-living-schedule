import { Router } from 'express';
import {
  idParamSchema,
  notificationListQuerySchema,
  notificationPreferencesSchema,
  pushEndpointSchema,
  pushSubscriptionSchema,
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

  // Alerts on this phone or computer while the app is closed.
  router.get('/push', async (req, res) => {
    res.json({
      publicKey: services.push.publicKey,
      devices: await services.push.devices(userId(req)),
    });
  });
  router.put('/push', async (req, res) => {
    const input = parseWith(pushSubscriptionSchema, req.body);
    const { user, session } = getAuth(req);
    await services.push.subscribe(user.id, session.id, input);
    res.status(204).end();
  });
  router.post('/push/test', async (req, res) => {
    const { endpoint } = parseWith(pushEndpointSchema, req.body);
    res.json({ result: await services.push.test(userId(req), endpoint) });
  });
  router.delete('/push', async (req, res) => {
    const { endpoint } = parseWith(pushEndpointSchema, req.body);
    await services.push.unsubscribe(userId(req), endpoint);
    res.status(204).end();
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
