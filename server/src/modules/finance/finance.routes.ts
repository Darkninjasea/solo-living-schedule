import { getAccess } from '../partner/access.ts';
import { Router } from 'express';
import {
  BILL_CATEGORIES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  type FinanceOptionsResponse,
} from '@sls/shared';
import {
  billInputSchema,
  billListQuerySchema,
  billPatchSchema,
  billPaySchema,
  billPaymentParamsSchema,
  budgetInputSchema,
  idParamSchema,
  monthQuerySchema,
  savingsEntryInputSchema,
  savingsGoalInputSchema,
  savingsGoalListQuerySchema,
  savingsGoalPatchSchema,
  transactionExportQuerySchema,
  transactionInputSchema,
  transactionListQuerySchema,
  transactionPatchSchema,
} from '@sls/validation';
import { type getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { AUDIT_ACTIONS, type AuditAction } from '../../services/audit.service.ts';
import { ownerFor } from '../partner/access.ts';
import { parseWith } from '../../utils/http.ts';

type Req = Parameters<typeof getAuth>[0];
// V2: the owner whose records this request works on (themselves, or the owner a partner helps).
const userId = (req: Req) => getAccess(req).ownerId;
const categories = (list: ReadonlyArray<{ slug: string; name: string }>) =>
  list.map(({ slug, name }) => ({ slug, name }));

/** /finance: transactions, monthly summary, CSV export and the form options. */
export function createFinanceRouter(services: Services): Router {
  const router = Router();
  // The owner's own money; a partner reaches it only with "Manage financial transactions".
  const userId = (req: Req) => ownerFor(req, 'finance.manage');
  const logged = (req: Req, action: AuditAction, id: string, metadata: Record<string, unknown>) =>
    services.collab.after(req, {
      action,
      entityType: 'transaction',
      entityId: id,
      topic: 'finance',
      metadata,
    });

  router.get('/options', async (req, res) => {
    const body: FinanceOptionsResponse = {
      expenseCategories: categories(EXPENSE_CATEGORIES),
      incomeCategories: categories(INCOME_CATEGORIES),
      billCategories: categories(BILL_CATEGORIES),
      paymentMethods: await services.paymentMethods.list(userId(req)),
    };
    res.json(body);
  });

  router.get('/summary', async (req, res) => {
    const { month } = parseWith(monthQuerySchema, req.query);
    res.json(
      await services.transactions.summary(userId(req), month ?? services.budgets.currentMonth()),
    );
  });

  router.get('/transactions', async (req, res) => {
    res.json(
      await services.transactions.list(
        userId(req),
        parseWith(transactionListQuerySchema, req.query),
      ),
    );
  });

  router.get('/transactions/export', async (req, res) => {
    const { from, to } = parseWith(transactionExportQuerySchema, req.query);
    const csv = await services.transactions.exportCsv(userId(req), from, to);
    res
      .type('text/csv; charset=utf-8')
      .attachment(`solo-living-schedule-transactions-${from}-to-${to}.csv`)
      .send(csv);
  });

  router.post('/transactions', async (req, res) => {
    const input = parseWith(transactionInputSchema, req.body);
    const transaction = await services.transactions.create(userId(req), input);
    await logged(req, AUDIT_ACTIONS.transactionCreated, transaction.id, {
      type: transaction.type,
    });
    res.status(201).json({ transaction });
  });

  router.get('/transactions/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ transaction: await services.transactions.get(userId(req), id) });
  });

  router.patch('/transactions/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const patch = parseWith(transactionPatchSchema, req.body);
    const transaction = await services.transactions.update(userId(req), id, patch);
    await logged(req, AUDIT_ACTIONS.transactionUpdated, id, { fields: Object.keys(patch) });
    res.json({ transaction });
  });

  router.delete('/transactions/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const ownerId = userId(req);
    services.collab.requireConfirmation(req, 'this transaction');
    await services.transactions.remove(ownerId, id);
    await logged(req, AUDIT_ACTIONS.transactionDeleted, id, {});
    res.status(204).end();
  });

  return router;
}

/** /budgets: one plan per month. POST creates or replaces the month's plan. */
export function createBudgetsRouter(services: Services): Router {
  const router = Router();
  router.get('/', async (req, res) => {
    const { month } = parseWith(monthQuerySchema, req.query);
    res.json(await services.budgets.get(userId(req), month ?? services.budgets.currentMonth()));
  });
  router.post('/', async (req, res) => {
    res.json(await services.budgets.save(userId(req), parseWith(budgetInputSchema, req.body)));
  });
  return router;
}

export function createBillsRouter(services: Services): Router {
  const router = Router();
  router.get('/', async (req, res) => {
    const { status } = parseWith(billListQuerySchema, req.query);
    res.json({ items: await services.bills.list(userId(req), status) });
  });
  router.post('/', async (req, res) => {
    const bill = await services.bills.create(userId(req), parseWith(billInputSchema, req.body));
    res.status(201).json({ bill });
  });
  router.get('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(await services.bills.detail(userId(req), id));
  });
  router.patch('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({
      bill: await services.bills.update(userId(req), id, parseWith(billPatchSchema, req.body)),
    });
  });
  router.delete('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await services.bills.remove(userId(req), id);
    res.status(204).end();
  });
  router.post('/:id/pay', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const result = await services.bills.pay(
      userId(req),
      id,
      parseWith(billPaySchema, req.body ?? {}),
    );
    res.status(201).json(result);
  });
  router.delete('/:id/payments/:paymentId', async (req, res) => {
    const { id, paymentId } = parseWith(billPaymentParamsSchema, req.params);
    await services.bills.undoPayment(userId(req), id, paymentId);
    res.status(204).end();
  });
  return router;
}

export function createSavingsRouter(services: Services): Router {
  const router = Router();
  router.get('/goals', async (req, res) => {
    const { archived } = parseWith(savingsGoalListQuerySchema, req.query);
    res.json(await services.savings.list(userId(req), archived));
  });
  router.post('/goals', async (req, res) => {
    const goal = await services.savings.create(
      userId(req),
      parseWith(savingsGoalInputSchema, req.body),
    );
    res.status(201).json({ goal });
  });
  router.get('/goals/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(await services.savings.detail(userId(req), id));
  });
  router.patch('/goals/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const goal = await services.savings.update(
      userId(req),
      id,
      parseWith(savingsGoalPatchSchema, req.body),
    );
    res.json({ goal });
  });
  router.delete('/goals/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await services.savings.remove(userId(req), id);
    res.status(204).end();
  });
  router.post('/entries', async (req, res) => {
    const result = await services.savings.addEntry(
      userId(req),
      parseWith(savingsEntryInputSchema, req.body),
    );
    res.status(201).json(result);
  });
  return router;
}
