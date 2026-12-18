import { Router } from 'express';
import type { Services } from '../../services/index.ts';
import { can, getAccess } from './access.ts';
import { visibility } from './communication.routes.ts';

/** Mounted at /partner behind requireAuth: the Assistant Command Center. */
export function createPartnerRouter(services: Services): Router {
  const router = Router();

  router.get('/command-center', async (req, res) => {
    const access = getAccess(req);
    const owner = access.role === 'OWNER';
    const seen = visibility(req);
    res.json(
      await services.commandCenter.overview(access, {
        schedules: seen.schedules,
        upcoming: owner || (seen.schedules && can(req, 'events.view')),
        tasks: seen.tasks,
        productivity: owner || can(req, 'productivity.view'),
      }),
    );
  });

  return router;
}
