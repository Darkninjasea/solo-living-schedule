import { getAccess } from '../partner/access.ts';
import { Router } from 'express';
import {
  choreAgendaQuerySchema,
  choreCompleteSchema,
  choreDateParamsSchema,
  choreInputSchema,
  chorePatchSchema,
  idParamSchema,
} from '@sls/validation';
import { type getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';

type Req = Parameters<typeof getAuth>[0];
// V2: the owner whose records this request works on (themselves, or the owner a partner helps).
const userId = (req: Req) => getAccess(req).ownerId;

/** /household: chores on daily, weekly and monthly schedules. */
export function createHouseholdRouter(services: Services): Router {
  const router = Router();
  const h = services.household;
  router.get('/chores', async (req, res) => {
    res.json({ items: await h.list(userId(req)) });
  });
  router.post('/chores', async (req, res) => {
    res
      .status(201)
      .json({ chore: await h.create(userId(req), parseWith(choreInputSchema, req.body)) });
  });
  router.get('/agenda', async (req, res) => {
    res.json(await h.agenda(userId(req), parseWith(choreAgendaQuerySchema, req.query)));
  });
  router.patch('/chores/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ chore: await h.update(userId(req), id, parseWith(chorePatchSchema, req.body)) });
  });
  router.delete('/chores/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await h.remove(userId(req), id);
    res.status(204).end();
  });
  router.post('/chores/:id/done', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({
      chore: await h.complete(userId(req), id, parseWith(choreCompleteSchema, req.body)),
    });
  });
  router.delete('/chores/:id/done/:date', async (req, res) => {
    const { id, date } = parseWith(choreDateParamsSchema, req.params);
    res.json({ chore: await h.undo(userId(req), id, date) });
  });
  router.get('/chores/:id/history', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ items: await h.history(userId(req), id) });
  });
  return router;
}
