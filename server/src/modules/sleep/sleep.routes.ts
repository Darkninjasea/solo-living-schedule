import { getAccess } from '../partner/access.ts';
import { Router } from 'express';
import {
  idParamSchema,
  sleepGoalSchema,
  sleepImportSchema,
  sleepLogInputSchema,
  sleepLogListQuerySchema,
  sleepLogPatchSchema,
  sleepReminderInputSchema,
  sleepReminderPatchSchema,
} from '@sls/validation';
import { type getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';

type Req = Parameters<typeof getAuth>[0];
// V2: the owner whose records this request works on (themselves, or the owner a partner helps).
const userId = (req: Req) => getAccess(req).ownerId;

/** /sleep: nights, goal, reminders, analytics and file imports. */
export function createSleepRouter(services: Services): Router {
  const router = Router();
  const s = services.sleep;
  router.get('/logs', async (req, res) => {
    res.json({ items: await s.list(userId(req), parseWith(sleepLogListQuerySchema, req.query)) });
  });
  router.post('/logs', async (req, res) => {
    res
      .status(201)
      .json({ log: await s.create(userId(req), parseWith(sleepLogInputSchema, req.body)) });
  });
  router.patch('/logs/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ log: await s.update(userId(req), id, parseWith(sleepLogPatchSchema, req.body)) });
  });
  router.delete('/logs/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await s.remove(userId(req), id);
    res.status(204).end();
  });
  router.get('/goals', async (req, res) => {
    res.json({ goal: await s.goal(userId(req)) });
  });
  router.patch('/goals', async (req, res) => {
    res.json({ goal: await s.setGoal(userId(req), parseWith(sleepGoalSchema, req.body)) });
  });
  router.get('/analytics', async (req, res) => {
    res.json(await s.analytics(userId(req)));
  });
  router.get('/reminders', async (req, res) => {
    res.json({ items: await s.reminders(userId(req)) });
  });
  router.post('/reminders', async (req, res) => {
    res.status(201).json({
      reminder: await s.createReminder(userId(req), parseWith(sleepReminderInputSchema, req.body)),
    });
  });
  router.patch('/reminders/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({
      reminder: await s.updateReminder(
        userId(req),
        id,
        parseWith(sleepReminderPatchSchema, req.body),
      ),
    });
  });
  router.delete('/reminders/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await s.removeReminder(userId(req), id);
    res.status(204).end();
  });
  router.get('/imports', async (req, res) => {
    res.json({ items: await s.imports(userId(req)) });
  });
  router.post('/imports', async (req, res) => {
    res.status(201).json(await s.importCsv(userId(req), parseWith(sleepImportSchema, req.body)));
  });
  router.delete('/imports/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await s.removeImport(userId(req), id);
    res.status(204).end();
  });
  return router;
}
