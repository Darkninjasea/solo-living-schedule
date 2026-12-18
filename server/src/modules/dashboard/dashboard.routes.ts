import { Router } from 'express';
import { getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';

/** Mounted behind requireAuth. */
export function createDashboardRouter(services: Services): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await services.dashboard.getDashboard(getAuth(req)));
  });

  return router;
}
