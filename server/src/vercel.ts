/**
 * The API as a Vercel Function. Differences from the always-running server (index.ts):
 *  - reminders and automations run while somebody uses the app (at most once a minute, after the
 *    response), when any free scheduler opens /api/tick, and once a day from Vercel's cron,
 *    because nothing runs between requests;
 *  - no live event stream: the web app checks for changes every minute instead;
 *  - no automatic backup files (no lasting disk); downloading a backup works as usual.
 */
import { timingSafeEqual } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import express, { type Express } from 'express';
import { API_PREFIX } from '@sls/shared';
import { createApp } from './app.ts';
import { loadConfig } from './config/env.ts';
import { vercelEnv } from './config/vercel-env.ts';
import type { AppContext } from './context.ts';
import { runAutomationsOnce } from './jobs/automations.job.ts';
import { deliverAlertsOnce, REMINDERS_JOB, runRemindersOnce } from './jobs/reminders.job.ts';
import { purgeOnce } from './jobs/session-cleanup.job.ts';
import { createLogger } from './lib/logger.ts';
import { createPrismaClient } from './lib/prisma.ts';
import type { Services } from './services/index.ts';

const JOBS_EVERY_MS = 60_000;
/** A little under a minute: schedulers don't arrive on the exact second. */
const TICK_EVERY_MS = 45_000;
export const CRON_PATH = '/api/cron';
/** Opened every minute by an outside scheduler, so reminders come on time (docs/VERCEL.md). */
export const TICK_PATH = '/api/tick';

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function runJobs(ctx: AppContext, services: Services): Promise<void> {
  // One after the other: a small connection pool, and each has its own lock in the database.
  for (const [name, job] of [
    ['reminders', () => runRemindersOnce(services)],
    ['automations', () => runAutomationsOnce(services)],
  ] as const) {
    try {
      await job();
    } catch (error) {
      ctx.logger.error({ err: error, job: name }, 'Background job crashed');
    }
  }
  await deliverAlertsOnce(ctx, services);
}

export function createVercelApp(
  source: NodeJS.ProcessEnv,
  after: (work: Promise<unknown>) => void = waitUntil,
): Express {
  const outer = express();
  outer.disable('x-powered-by');

  let config;
  try {
    config = loadConfig(vercelEnv(source));
  } catch (error) {
    // Names of the missing settings only; ConfigError never holds their values.
    console.error(error instanceof Error ? error.message : error);
    outer.use((_req, res) => {
      res.set('Cache-Control', 'no-store');
      res.status(503).json({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'This app is not set up yet: its database or settings are missing in Vercel.',
        },
      });
    });
    return outer;
  }

  const ctx: AppContext = {
    config,
    logger: createLogger(config),
    prisma: createPrismaClient(config.databaseUrl),
  };
  const { app, services } = createApp(ctx);

  outer.get(CRON_PATH, async (req, res) => {
    const secret = source.CRON_SECRET;
    if (!secret || !sameSecret(req.get('authorization') ?? '', `Bearer ${secret}`)) {
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Not allowed' } });
      return;
    }
    await runJobs(ctx, services);
    await purgeOnce(ctx, services.sessions);
    res.json({ ok: true });
  });

  /*
   * Needs no secret: it takes no input and tells nothing, and however often it is opened the work
   * runs about once a minute, exactly as it already does whenever somebody uses the app.
   */
  outer.get(TICK_PATH, async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const last = await ctx.prisma.scheduledJob.findUnique({
      where: { name: REMINDERS_JOB },
      select: { lastStartedAt: true },
    });
    if (!last?.lastStartedAt || Date.now() - last.lastStartedAt.getTime() >= TICK_EVERY_MS) {
      await runJobs(ctx, services);
    }
    res.json({ ok: true });
  });

  // 204 tells the browser's EventSource to stop reconnecting; the web app then polls.
  outer.get(`${API_PREFIX}/events`, (_req, res) => {
    res.status(204).end();
  });

  let lastJobs = 0;
  outer.use((_req, res, next) => {
    const now = Date.now();
    if (now - lastJobs >= JOBS_EVERY_MS) {
      lastJobs = now;
      after(
        new Promise<void>((resolve) => res.once('close', resolve)).then(() =>
          runJobs(ctx, services),
        ),
      );
    }
    next();
  });
  outer.use(app);
  return outer;
}

export default createVercelApp(process.env);
