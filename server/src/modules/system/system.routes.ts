import { Router } from 'express';
import { APP_VERSION, type SystemHealthResponse } from '@sls/shared';
import type { AppContext } from '../../context.ts';

/** Public liveness/readiness probe. Reveals nothing beyond up/down and the version. */
export function createSystemRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/health', async (_req, res) => {
    let database: SystemHealthResponse['database'] = 'up';
    try {
      await ctx.prisma.$queryRaw`SELECT 1`;
    } catch (error) {
      database = 'down';
      ctx.logger.warn({ err: error }, 'Health check: database unreachable');
    }
    const body: SystemHealthResponse = {
      status: database === 'up' ? 'ok' : 'degraded',
      version: APP_VERSION,
      time: new Date().toISOString(),
      database,
    };
    res.status(database === 'up' ? 200 : 503).json(body);
  });

  return router;
}
