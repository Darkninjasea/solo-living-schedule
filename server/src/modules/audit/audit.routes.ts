import { Router } from 'express';
import { paginationQuerySchema } from '@sls/validation';
import { z } from 'zod';
import { getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';

/** Mounted behind requireAuth. Activity for the owner: their own, the partner's, and sign-in attempts. Owner-only. */
export function createAuditRouter(services: Services): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { page, pageSize } = parseWith(paginationQuerySchema, req.query);
    const { actor, area } = parseWith(
      z.object({
        actor: z.enum(['owner', 'partner']).optional(),
        area: z
          .enum([
            'auth',
            'partner',
            'schedule',
            'task',
            'reminder',
            'note',
            'message',
            'settings',
            'finance',
          ])
          .optional(),
      }),
      { actor: req.query.actor, area: req.query.area },
    );
    const ownerId = getAuth(req).user.id;
    res.json(
      await services.audit.listForOwner(ownerId, page, pageSize, {
        memberIds: await services.partner.memberIds(ownerId),
        actor,
        area,
      }),
    );
  });

  return router;
}
