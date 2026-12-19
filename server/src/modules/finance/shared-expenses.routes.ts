import { Router } from 'express';
import {
  idParamSchema,
  settlementInputSchema,
  sharedExpenseInputSchema,
  sharedExpensePatchSchema,
  sharedExpensesQuerySchema,
} from '@sls/validation';
import { type getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';
import { getAccess } from '../partner/access.ts';

type Req = Parameters<typeof getAuth>[0];

/**
 * /shared-expenses: the ledger two partners share. It belongs to the pair, so it ignores which
 * space the person is in and always works for the signed-in person.
 */
export function createSharedExpensesRouter(services: Services): Router {
  const router = Router();
  const s = services.sharedExpenses;
  const me = (req: Req) => getAccess(req).actorId;
  router.get('/', async (req, res) => {
    const { month } = parseWith(sharedExpensesQuerySchema, req.query);
    res.json(await s.list(me(req), month));
  });
  router.post('/', async (req, res) => {
    const input = parseWith(sharedExpenseInputSchema, req.body);
    res.status(201).json({ expense: await s.create(me(req), input, req) });
  });
  router.post('/settlements', async (req, res) => {
    const input = parseWith(settlementInputSchema, req.body);
    res.status(201).json({ settlement: await s.settle(me(req), input, req) });
  });
  router.delete('/settlements/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await s.removeSettlement(me(req), id, req);
    res.status(204).end();
  });
  router.patch('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const input = parseWith(sharedExpensePatchSchema, req.body);
    res.json({ expense: await s.update(me(req), id, input, req) });
  });
  router.post('/:id/my-books', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ expense: await s.addToMyBooks(me(req), id) });
  });
  router.delete('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await s.remove(me(req), id, req);
    res.status(204).end();
  });
  return router;
}
