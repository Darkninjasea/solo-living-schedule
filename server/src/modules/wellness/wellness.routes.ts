import { Router } from 'express';
import { z } from 'zod';
import {
  checkinInputSchema,
  exerciseInputSchema,
  idParamSchema,
  localDateSchema,
  weekQuerySchema,
  wellnessGoalsSchema,
} from '@sls/validation';
import { addDays, diffDays } from '@sls/shared';
import { type getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { AppError } from '../../utils/errors.ts';
import { parseWith } from '../../utils/http.ts';
import { getAccess } from '../partner/access.ts';

type Req = Parameters<typeof getAuth>[0];

const rangeSchema = z
  .object({ from: localDateSchema.optional(), to: localDateSchema.optional() })
  .strict();
const dateParamSchema = z.object({ date: localDateSchema });

/** /wellness: personal only. A partner in someone's workspace never reaches it (partnerGate). */
export function createWellnessRouter(services: Services): Router {
  const router = Router();
  const w = services.wellness;
  // Always the signed-in person's own records, whatever space they're looking at.
  const me = (req: Req) => getAccess(req).actorId;
  const range = (req: Req) => {
    const q = parseWith(rangeSchema, req.query);
    const to = q.to ?? w.localToday();
    const from = q.from ?? addDays(to, -29);
    if (diffDays(from, to) < 0) throw AppError.invalidField('to', 'End before start');
    if (diffDays(from, to) > 366) throw AppError.invalidField('to', 'At most a year at once');
    return { from, to };
  };

  router.get('/today', async (req, res) => {
    res.json(await w.today(me(req)));
  });
  router.get('/week', async (req, res) => {
    const { start } = parseWith(weekQuerySchema, req.query);
    res.json(await w.week(me(req), start));
  });
  router.get('/goals', async (req, res) => {
    res.json({ goals: await w.goals(me(req)) });
  });
  router.put('/goals', async (req, res) => {
    res.json({ goals: await w.setGoals(me(req), parseWith(wellnessGoalsSchema, req.body)) });
  });

  router.get('/exercise', async (req, res) => {
    const { from, to } = range(req);
    res.json({ items: await w.exercise(me(req), from, to) });
  });
  router.post('/exercise', async (req, res) => {
    const input = parseWith(exerciseInputSchema, req.body);
    res.status(201).json({ exercise: await w.addExercise(me(req), input) });
  });
  router.put('/exercise/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const input = parseWith(exerciseInputSchema, req.body);
    res.json({ exercise: await w.updateExercise(me(req), id, input) });
  });
  router.delete('/exercise/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await w.removeExercise(me(req), id);
    res.status(204).end();
  });

  router.get('/checkins', async (req, res) => {
    const { from, to } = range(req);
    res.json({ items: await w.checkins(me(req), from, to) });
  });
  router.put('/checkins', async (req, res) => {
    const input = parseWith(checkinInputSchema, req.body);
    res.json({ checkin: await w.saveCheckin(me(req), input) });
  });
  router.delete('/checkins/:date', async (req, res) => {
    const { date } = parseWith(dateParamSchema, req.params);
    await w.removeCheckin(me(req), date);
    res.status(204).end();
  });
  return router;
}
