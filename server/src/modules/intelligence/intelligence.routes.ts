import { getAccess } from '../partner/access.ts';
import { Router, type RequestHandler } from 'express';
import type { QuickQuestionId } from '@sls/shared';
import {
  aiSettingsSchema,
  assistantChatSchema,
  automationKindSchema,
  automationRulePatchSchema,
  cookingIdeasRequestSchema,
  idParamSchema,
  photoAnalyzeSchema,
  photoConfirmSchema,
  quickQuestionSchema,
  reportQuerySchema,
  reportSummaryRequestSchema,
} from '@sls/validation';
import { z } from 'zod';
import { type getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';

type Req = Parameters<typeof getAuth>[0];
// V2: the owner whose records this request works on (themselves, or the owner a partner helps).
const userId = (req: Req) => getAccess(req).ownerId;

/** Assistant text, reports and estimates can hold personal details: never cache them. */
const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
};

const actionParams = z.object({ messageId: z.uuid(), actionId: z.uuid() });

/** /ai: status and consent, the assistant and its proposals, quick answers. */
export function createAiRouter(services: Services, aiLimiter: RequestHandler): Router {
  const router = Router();
  const { core, assistant } = services.intelligence;
  router.use(noStore);
  router.get('/status', async (req, res) => {
    res.json({ status: await core.status(userId(req)) });
  });
  router.put('/settings', async (req, res) => {
    const { enabled } = parseWith(aiSettingsSchema, req.body);
    res.json({ status: await core.setEnabled(userId(req), enabled, req) });
  });
  router.post('/chat', aiLimiter, async (req, res) => {
    res.json(await assistant.chat(userId(req), parseWith(assistantChatSchema, req.body)));
  });
  router.get('/conversations', async (req, res) => {
    res.json({ items: await assistant.conversations(userId(req)) });
  });
  router.get('/conversations/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(await assistant.conversation(userId(req), id));
  });
  router.delete('/conversations/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await assistant.remove(userId(req), id);
    res.status(204).end();
  });
  router.post('/messages/:messageId/actions/:actionId/confirm', async (req, res) => {
    const { messageId, actionId } = parseWith(actionParams, req.params);
    res.json({ message: await assistant.confirm(userId(req), messageId, actionId, req) });
  });
  router.post('/messages/:messageId/actions/:actionId/dismiss', async (req, res) => {
    const { messageId, actionId } = parseWith(actionParams, req.params);
    res.json({ message: await assistant.dismiss(userId(req), messageId, actionId) });
  });
  router.get('/quick/:id', async (req, res) => {
    const id = parseWith(quickQuestionSchema, req.params.id) as QuickQuestionId;
    res.json({ answer: await assistant.quick(userId(req), id) });
  });
  return router;
}

/** /reports: calculated reports, saved weeks, the optional AI summary, recommendations. */
export function createReportsRouter(services: Services, aiLimiter: RequestHandler): Router {
  const router = Router();
  const { reports } = services.intelligence;
  router.use(noStore);
  router.get('/', async (req, res) => {
    const q = parseWith(reportQuerySchema, req.query);
    res.json({ report: await reports.report(userId(req), q.kind, q.date) });
  });
  for (const kind of ['daily', 'weekly', 'monthly'] as const) {
    router.get(`/${kind}`, async (req, res) => {
      const q = parseWith(reportQuerySchema, { ...req.query, kind });
      res.json({ report: await reports.report(userId(req), kind, q.date) });
    });
  }
  router.get('/history', async (req, res) => {
    res.json({ items: await reports.history(userId(req)) });
  });
  router.get('/recommendations', async (req, res) => {
    res.json({ items: await reports.recommendations(userId(req)) });
  });
  router.post('/summary', aiLimiter, async (req, res) => {
    const { kind, date } = parseWith(reportSummaryRequestSchema, req.body);
    res.json(await reports.summarize(userId(req), kind, date));
  });
  return router;
}

/** /automations: rules, run history and "run now". */
export function createAutomationsRouter(services: Services): Router {
  const router = Router();
  const { automations } = services.intelligence;
  router.get('/', async (req, res) => {
    res.json(await automations.list(userId(req)));
  });
  router.patch('/:kind', async (req, res) => {
    const kind = parseWith(automationKindSchema, req.params.kind);
    const patch = parseWith(automationRulePatchSchema, req.body);
    res.json(await automations.update(userId(req), kind, patch, req));
  });
  router.post('/:kind/run', async (req, res) => {
    const kind = parseWith(automationKindSchema, req.params.kind);
    res.json({ log: await automations.runNow(userId(req), kind) });
  });
  return router;
}

/** /cooking: recipes you can make from stock, and AI recipe ideas. */
export function createCookingRouter(services: Services, aiLimiter: RequestHandler): Router {
  const router = Router();
  const { cooking } = services.intelligence;
  router.get('/matches', async (req, res) => {
    res.json({ items: await cooking.matches(userId(req)) });
  });
  router.post('/ideas', aiLimiter, noStore, async (req, res) => {
    res.json(await cooking.ideas(userId(req), parseWith(cookingIdeasRequestSchema, req.body)));
  });
  return router;
}

/** /nutrition/analyze-photo and /nutrition/photo-analyses: estimates confirmed before logging. */
export function createPhotoRouter(services: Services, aiLimiter: RequestHandler): Router {
  const router = Router();
  const { cooking } = services.intelligence;
  router.post('/analyze-photo', aiLimiter, noStore, async (req, res) => {
    res.status(201).json({
      analysis: await cooking.analyzePhoto(userId(req), parseWith(photoAnalyzeSchema, req.body)),
    });
  });
  router.post('/photo-analyses/:id/confirm', noStore, async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(await cooking.confirmPhoto(userId(req), id, parseWith(photoConfirmSchema, req.body)));
  });
  router.post('/photo-analyses/:id/discard', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await cooking.discardPhoto(userId(req), id);
    res.status(204).end();
  });
  return router;
}
