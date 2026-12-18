import { Router } from 'express';
import type { DashboardLayoutResponse } from '@sls/shared';
import {
  updateDashboardLayoutSchema,
  updatePreferencesSchema,
  updateProfileSchema,
} from '@sls/validation';
import { getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';

/** Mounted behind requireAuth. Every operation is scoped to the signed-in owner. */
export function createSettingsRouter(services: Services): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await services.settings.getSettings(getAuth(req).user.id));
  });

  router.patch('/profile', async (req, res) => {
    const input = parseWith(updateProfileSchema, req.body);
    res.json(await services.settings.updateProfile(getAuth(req).user.id, input, req));
  });

  router.patch('/preferences', async (req, res) => {
    const input = parseWith(updatePreferencesSchema, req.body);
    res.json(await services.settings.updatePreferences(getAuth(req).user.id, input));
  });

  router.get('/dashboard-layout', async (req, res) => {
    const body: DashboardLayoutResponse = {
      layout: await services.settings.getDashboardLayout(getAuth(req).user.id),
    };
    res.json(body);
  });

  router.put('/dashboard-layout', async (req, res) => {
    const { layout } = parseWith(updateDashboardLayoutSchema, req.body);
    const body: DashboardLayoutResponse = {
      layout: await services.settings.updateDashboardLayout(getAuth(req).user.id, layout, req),
    };
    res.json(body);
  });

  router.delete('/dashboard-layout', async (req, res) => {
    const body: DashboardLayoutResponse = {
      layout: await services.settings.resetDashboardLayout(getAuth(req).user.id, req),
    };
    res.json(body);
  });

  return router;
}
