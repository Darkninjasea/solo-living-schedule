import { Router } from 'express';
import { searchQuerySchema } from '@sls/validation';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';
import { can, getAccess } from '../partner/access.ts';

/** /search: one box over the everyday records. Mounted behind requireAuth. */
export function createSearchRouter(services: Services): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { q } = parseWith(searchQuerySchema, req.query);
    res.json(
      await services.search.search(getAccess(req).ownerId, q, (permission) => can(req, permission)),
    );
  });

  return router;
}
