import { getAccess } from '../partner/access.ts';
import { Router, type RequestHandler } from 'express';
import {
  HEALTH_RECORD_SCHEMAS,
  healthCheckSchema,
  healthConsentSchema,
  healthKindParamSchema,
  healthProfileSchema,
  healthReportQuerySchema,
  healthSummaryQuerySchema,
  idParamSchema,
} from '@sls/validation';
import { type getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { parseWith } from '../../utils/http.ts';

type Req = Parameters<typeof getAuth>[0];
// V2: the owner whose records this request works on (themselves, or the owner a partner helps).
const userId = (req: Req) => getAccess(req).ownerId;

/**
 * /health: optional records, the Health Checker and its history. Records are encrypted at rest;
 * responses are never cached.
 */
export function createHealthRouter(services: Services, aiLimiter: RequestHandler): Router {
  const router = Router();
  const h = services.health;
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/profile', async (req, res) => {
    res.json({ profile: await h.profile(userId(req)) });
  });
  router.patch('/profile', async (req, res) => {
    res.json({
      profile: await h.setProfile(userId(req), parseWith(healthProfileSchema, req.body)),
    });
  });

  router.get('/consents', async (req, res) => {
    res.json({ consent: await h.consent(userId(req)) });
  });
  router.post('/consents', async (req, res) => {
    res.json({
      consent: await h.setConsent(userId(req), parseWith(healthConsentSchema, req.body)),
    });
  });

  router.get('/ai/status', async (req, res) => {
    res.json(await h.aiStatus(userId(req)));
  });
  router.post('/ai/check', aiLimiter, async (req, res) => {
    res
      .status(201)
      .json({ result: await h.check(userId(req), parseWith(healthCheckSchema, req.body)) });
  });
  router.get('/ai/history', async (req, res) => {
    res.json({ items: await h.conversations(userId(req)) });
  });
  router.get('/ai/history/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(await h.conversation(userId(req), id));
  });
  router.delete('/ai/history/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await h.removeConversation(userId(req), id);
    res.status(204).end();
  });

  router.get('/reports', async (req, res) => {
    const q = parseWith(healthReportQuerySchema, req.query);
    res
      .type('text/csv; charset=utf-8')
      .attachment(`solo-living-schedule-health-${q.from}-to-${q.to}.csv`)
      .send(await h.report(userId(req), q));
  });
  router.get('/summary', async (req, res) => {
    res.json({
      summary: await h.summary(userId(req), parseWith(healthSummaryQuerySchema, req.query)),
    });
  });

  router.delete('/records/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await h.removeRecord(userId(req), id);
    res.status(204).end();
  });
  router.delete('/data', async (req, res) => {
    await h.removeEverything(userId(req));
    res.status(204).end();
  });

  router.get('/:kind', async (req, res) => {
    const { kind } = parseWith(healthKindParamSchema, req.params);
    res.json({ items: await h.list(userId(req), kind) });
  });
  router.post('/:kind', async (req, res) => {
    const { kind } = parseWith(healthKindParamSchema, req.params);
    const input = parseWith(HEALTH_RECORD_SCHEMAS[kind], req.body);
    res.status(201).json({ record: await h.create(userId(req), kind, input as never) });
  });
  router.patch('/:kind/:id', async (req, res) => {
    const { kind } = parseWith(healthKindParamSchema, { kind: req.params.kind });
    const { id } = parseWith(idParamSchema, { id: req.params.id });
    const input = parseWith(HEALTH_RECORD_SCHEMAS[kind], req.body);
    res.json({ record: await h.update(userId(req), kind, id, input as never) });
  });
  return router;
}
