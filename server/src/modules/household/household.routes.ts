import { getAccess } from '../partner/access.ts';
import { Router, type Request } from 'express';
import { AppError } from '../../utils/errors.ts';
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
  /** V2: a chore can be the partner's, or shared in turns, only when there is a partner. */
  const checkAssignment = (req: Request, assignment: string | undefined) => {
    if (assignment !== 'PARTNER' && assignment !== 'TAKE_TURNS') return;
    const access = getAccess(req);
    if (access.role !== 'PARTNER' && !access.partner) {
      throw AppError.invalidField('assignment', 'Invite a partner first to share chores.');
    }
  };
  router.post('/chores', async (req, res) => {
    const input = parseWith(choreInputSchema, req.body);
    checkAssignment(req, input.assignment);
    res.status(201).json({ chore: await h.create(userId(req), input) });
  });
  router.get('/agenda', async (req, res) => {
    res.json(await h.agenda(userId(req), parseWith(choreAgendaQuerySchema, req.query)));
  });
  router.patch('/chores/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const patch = parseWith(chorePatchSchema, req.body);
    checkAssignment(req, patch.assignment);
    res.json({ chore: await h.update(userId(req), id, patch) });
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
