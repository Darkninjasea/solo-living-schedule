import { Router, type Request } from 'express';
import { occurrenceRangeSchema } from '@sls/validation';
import { z } from 'zod';
import { runWithScope } from '../../lib/request-scope.ts';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';
import { getAccess } from './access.ts';

const feedQuerySchema = z.object({
  cursor: z
    .string()
    .regex(/^\d{1,20}$/, 'Not a valid page')
    .optional(),
});

/**
 * Mounted at /together behind requireAuth (V2 Phase 2, the Partner Collaboration Center).
 * It is about the partnership seen from the signed-in person's own side, whichever space the app
 * is showing, so it ignores the space header: their own records in full, the other person's
 * shared ones, within what the owner allows a partner to see.
 */
export function createTogetherRouter(services: Services): Router {
  const router = Router();
  const asSelf = <T>(req: Request, fn: (userId: string) => Promise<T>): Promise<T> => {
    const id = getAccess(req).actorId;
    return runWithScope(
      { role: 'OWNER', actorId: id, ownerId: id, isPartnerElsewhere: false },
      () => fn(id),
    );
  };

  router.get('/', async (req, res) => {
    res.json(await asSelf(req, (id) => services.together.overview(id)));
  });

  router.get('/timeline', async (req, res) => {
    const { start, end } = parseWith(occurrenceRangeSchema, req.query);
    res.json(await asSelf(req, (id) => services.together.timelineFor(id, start, end)));
  });

  router.get('/feed', async (req, res) => {
    const { cursor } = parseWith(feedQuerySchema, req.query);
    res.json(await asSelf(req, (id) => services.together.feed(id, cursor ?? null)));
  });

  return router;
}
