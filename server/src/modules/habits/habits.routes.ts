import { getAccess } from '../partner/access.ts';
import { Router } from 'express';
import {
  goalEntryInputSchema,
  goalInputSchema,
  goalPatchSchema,
  habitCalendarQuerySchema,
  habitCheckinSchema,
  habitInputSchema,
  habitPatchSchema,
  idParamSchema,
} from '@sls/validation';
import { type getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';

type Req = Parameters<typeof getAuth>[0];
// V2: the owner whose records this request works on (themselves, or the owner a partner helps).
const userId = (req: Req) => getAccess(req).ownerId;

/** /habits: habits, check-ins, streaks and calendars. */
export function createHabitsRouter(services: Services): Router {
  const router = Router();
  const h = services.habits;
  router.get('/', async (req, res) => {
    res.json({ items: await h.habits(userId(req)) });
  });
  router.post('/', async (req, res) => {
    res
      .status(201)
      .json({ habit: await h.createHabit(userId(req), parseWith(habitInputSchema, req.body)) });
  });
  router.patch('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({
      habit: await h.updateHabit(userId(req), id, parseWith(habitPatchSchema, req.body)),
    });
  });
  router.delete('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await h.removeHabit(userId(req), id);
    res.status(204).end();
  });
  router.put('/:id/checkin', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ habit: await h.checkin(userId(req), id, parseWith(habitCheckinSchema, req.body)) });
  });
  router.get('/:id/calendar', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const { month } = parseWith(habitCalendarQuerySchema, req.query);
    res.json(await h.calendar(userId(req), id, month));
  });
  return router;
}

/** /goals: goals with targets, progress entries and an optional linked habit. */
export function createGoalsRouter(services: Services): Router {
  const router = Router();
  const h = services.habits;
  router.get('/', async (req, res) => {
    res.json({ items: await h.goals(userId(req)) });
  });
  router.post('/', async (req, res) => {
    res
      .status(201)
      .json({ goal: await h.createGoal(userId(req), parseWith(goalInputSchema, req.body)) });
  });
  router.get('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(await h.goal(userId(req), id));
  });
  router.patch('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ goal: await h.updateGoal(userId(req), id, parseWith(goalPatchSchema, req.body)) });
  });
  router.delete('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await h.removeGoal(userId(req), id);
    res.status(204).end();
  });
  router.post('/:id/entries', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res
      .status(201)
      .json(await h.addEntry(userId(req), id, parseWith(goalEntryInputSchema, req.body)));
  });
  router.delete('/entries/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(await h.removeEntry(userId(req), id));
  });
  return router;
}
