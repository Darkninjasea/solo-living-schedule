import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import express, { type Express, type RequestHandler } from 'express';
import compression from 'compression';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { API_PREFIX } from '@sls/shared';
import type { AppContext } from './context.ts';
import { requireAuth, sessionLoader } from './middleware/auth.ts';
import { actorContext } from './lib/actor.ts';
import {
  accessLoader,
  partnerGate,
  requireAdmin,
  requireOwner,
  workspaceGate,
} from './modules/partner/access.ts';
import type { Mailer } from './services/mail.service.ts';
import { createUsersRouter } from './modules/auth/users.routes.ts';
import {
  createInvitationsRouter,
  createWorkspaceRouter,
} from './modules/partner/partner.routes.ts';
import { csrfProtection } from './middleware/csrf.ts';
import { apiNotFound, errorHandler } from './middleware/error-handler.ts';
import { createRateLimiters } from './middleware/rate-limit.ts';
import { createAuditRouter } from './modules/audit/audit.routes.ts';
import { createAuthRouter } from './modules/auth/auth.routes.ts';
import { createDashboardRouter } from './modules/dashboard/dashboard.routes.ts';
import {
  createBillsRouter,
  createBudgetsRouter,
  createFinanceRouter,
  createSavingsRouter,
} from './modules/finance/finance.routes.ts';
import {
  createAchievementsRouter,
  createChallengesRouter,
  createGoalsRouter,
  createHabitsRouter,
} from './modules/habits/habits.routes.ts';
import { createHouseholdRouter } from './modules/household/household.routes.ts';
import type { AiProvider } from './modules/intelligence/ai-provider.ts';
import { createHealthRouter } from './modules/health/health.routes.ts';
import type { HealthAiProvider } from './modules/health/health-ai.ts';
import { createSleepRouter } from './modules/sleep/sleep.routes.ts';
import { createSharedExpensesRouter } from './modules/finance/shared-expenses.routes.ts';
import { createWellnessRouter } from './modules/wellness/wellness.routes.ts';
import {
  createGroceriesRouter,
  createInventoryRouter,
  createMealPlansRouter,
  createNutritionRouter,
  createRecipesRouter,
} from './modules/kitchen/kitchen.routes.ts';
import { createSettingsRouter } from './modules/settings/settings.routes.ts';
import { createNotificationsRouter } from './modules/notifications/notifications.routes.ts';
import { createSearchRouter } from './modules/search/search.routes.ts';
import { createSchedulesRouter } from './modules/schedules/schedules.routes.ts';
import { createSystemRouter } from './modules/system/system.routes.ts';
import {
  createAiRouter,
  createAutomationsRouter,
  createCookingRouter,
  createPhotoRouter,
  createReportsRouter,
} from './modules/intelligence/intelligence.routes.ts';
import { createCategoriesRouter, createTasksRouter } from './modules/tasks/tasks.routes.ts';
import { createMessagesRouter, createNotesRouter } from './modules/partner/communication.routes.ts';
import { createPartnerRouter } from './modules/partner/command-center.routes.ts';
import { moduleActivity } from './modules/partner/module-activity.ts';
import { createTogetherRouter } from './modules/partner/together.routes.ts';
import { AppError } from './utils/errors.ts';
import { idempotency } from './middleware/idempotency.ts';
import { createBackupRouter } from './modules/backup/backup.routes.ts';
import { createServices, type Services } from './services/index.ts';

export interface CreateAppOptions {
  /** Directory of the built web app, served when SERVE_WEB_DIST=true. */
  webDistDir?: string;
  /** Replaces the Health Checker's AI provider (tests use a stub; null turns AI off). */
  healthAi?: HealthAiProvider | null;
  /** Phase 6 AI provider; null to run without one. Defaults to the configured provider. */
  ai?: AiProvider | null;
  /** Replaces email sending (tests read links from an in-memory outbox). */
  mailer?: Mailer;
  /** Tests watch what would be sent to the push services. */
  pushFetch?: typeof fetch;
}

/** Minimal CORS for explicitly allow-listed origins only (credentials included). */
function corsForAllowedOrigins(origins: string[]): RequestHandler {
  const allowed = new Set(origins);
  return (req, res, next) => {
    const origin = req.get('origin');
    if (origin && allowed.has(origin)) {
      res.vary('Origin');
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Credentials', 'true');
      if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE');
        res.set('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token, Idempotency-Key');
        res.set('Access-Control-Max-Age', '600');
        res.status(204).end();
        return;
      }
    }
    next();
  };
}

const noStore: RequestHandler = (_req, res, next) => {
  // API responses contain personal data: never cache them.
  res.set('Cache-Control', 'no-store');
  next();
};

export function createApp(
  ctx: AppContext,
  options: CreateAppOptions = {},
): { app: Express; services: Services } {
  const { config, logger } = ctx;
  const services = createServices(ctx, {
    healthAi: options.healthAi,
    ai: options.ai,
    mailer: options.mailer,
    pushFetch: options.pushFetch,
  });
  const limiters = createRateLimiters(config);
  const app = express();

  app.disable('x-powered-by');
  if (config.trustProxy !== undefined) app.set('trust proxy', config.trustProxy);

  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      // 401s from session checks are routine; security events are recorded in the audit log.
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode === 429 ? 'warn' : 'info',
      autoLogging: { ignore: (req) => req.url === `${API_PREFIX}/system/health` },
      serializers: {
        req: (req: { id: unknown; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url,
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          // Inline style attributes are used for drag-and-drop transforms.
          styleSrc: ["'self'", "'unsafe-inline'"],
          fontSrc: ["'self'", 'data:'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          // Only force HTTPS sub-resources when the deployment is actually served over HTTPS.
          upgradeInsecureRequests: config.cookies.secure ? [] : null,
        },
      },
      strictTransportSecurity: config.cookies.secure
        ? { maxAge: 31_536_000, includeSubDomains: true }
        : false,
      frameguard: { action: 'deny' },
    }),
  );
  if (config.corsOrigins.length > 0) app.use(corsForAllowedOrigins(config.corsOrigins));
  // gzip for JSON and the web app's files; never for the live event stream (it must flush).
  app.use(
    compression({
      filter: (req, res) =>
        !req.path.endsWith('/events') &&
        !String(res.getHeader('Content-Type') ?? '').startsWith('text/event-stream') &&
        compression.filter(req, res),
    }),
  );
  // Food photos are sent as base64 JSON; only that route accepts a larger body.
  const smallJson = express.json({ limit: '100kb' });
  const photoJson = express.json({ limit: '6mb' });
  // A backup file to restore arrives as base64 JSON too.
  const backupJson = express.json({ limit: '90mb' });
  // Profile photos: at most 1 MB, so about 1.4 MB as base64.
  const avatarJson = express.json({ limit: '1600kb' });
  app.use((req, res, next) =>
    req.path === `${API_PREFIX}/nutrition/analyze-photo`
      ? photoJson(req, res, next)
      : req.path === `${API_PREFIX}/users/me/avatar`
        ? avatarJson(req, res, next)
        : req.path === `${API_PREFIX}/backup/restore`
          ? backupJson(req, res, next)
          : smallJson(req, res, next),
  );
  app.use(cookieParser());

  // ── API v1 ────────────────────────────────────────────────────────────────
  const api = express.Router();
  api.use(noStore);
  api.use(limiters.global);
  api.use(sessionLoader(ctx, services.sessions));
  api.use(accessLoader(ctx, services.sessions));
  api.use(actorContext);
  api.use(csrfProtection(ctx, services.csrf));
  api.use(workspaceGate);
  api.use(partnerGate);
  api.use(moduleActivity(services));
  api.use(idempotency(ctx));

  api.use('/system', createSystemRouter(ctx));
  api.use('/auth', createAuthRouter(ctx, services, limiters));
  api.use('/invitations', createInvitationsRouter(services, limiters.auth));
  // While a restore replaces the data, everything else waits.
  api.use((req, _res, next) =>
    services.backup.restoring && !req.path.startsWith('/backup')
      ? next(
          new AppError(
            503,
            'SERVICE_UNAVAILABLE',
            'A backup is being restored. Try again in a minute.',
          ),
        )
      : next(),
  );
  api.use('/workspace', requireAuth, createWorkspaceRouter(services));
  api.use('/users', requireAuth, createUsersRouter(services, limiters.auth));
  api.use('/events', requireAuth, services.live.router());
  api.use('/partner', requireAuth, createPartnerRouter(services));
  api.use('/together', requireAuth, createTogetherRouter(services));
  api.use('/achievements', requireAuth, createAchievementsRouter(services));
  api.use('/challenges', requireAuth, createChallengesRouter(services));
  api.use('/shared-expenses', requireAuth, createSharedExpensesRouter(services));
  api.use('/notes', requireAuth, createNotesRouter(services));
  api.use(
    '/backup',
    requireAuth,
    requireOwner,
    requireAdmin,
    createBackupRouter(ctx, services, limiters.auth),
  );
  api.use('/messages', requireAuth, createMessagesRouter(services));
  api.use('/settings', requireAuth, createSettingsRouter(services));
  api.use('/dashboard', requireAuth, createDashboardRouter(services));
  api.use('/audit-logs', requireAuth, requireOwner, createAuditRouter(services));
  api.use('/task-categories', requireAuth, createCategoriesRouter(services));
  api.use('/schedules', requireAuth, createSchedulesRouter(services));
  api.use('/search', requireAuth, createSearchRouter(services));
  api.use('/tasks', requireAuth, createTasksRouter(services));
  api.use('/notifications', requireAuth, createNotificationsRouter(services));
  api.use('/finance', requireAuth, createFinanceRouter(services));
  api.use('/budgets', requireAuth, createBudgetsRouter(services));
  api.use('/bills', requireAuth, createBillsRouter(services));
  api.use('/savings', requireAuth, createSavingsRouter(services));
  api.use('/recipes', requireAuth, createRecipesRouter(services));
  api.use('/nutrition', requireAuth, createPhotoRouter(services, limiters.ai));
  api.use('/nutrition', requireAuth, createNutritionRouter(services));
  api.use('/meal-plans', requireAuth, createMealPlansRouter(services));
  api.use('/groceries', requireAuth, createGroceriesRouter(services));
  api.use('/inventory', requireAuth, createInventoryRouter(services));
  api.use('/household', requireAuth, createHouseholdRouter(services));
  api.use('/habits', requireAuth, createHabitsRouter(services));
  api.use('/goals', requireAuth, createGoalsRouter(services));
  api.use('/sleep', requireAuth, createSleepRouter(services));
  api.use('/wellness', requireAuth, createWellnessRouter(services));
  api.use('/health', requireAuth, createHealthRouter(services, limiters.ai));
  api.use('/ai', requireAuth, createAiRouter(services, limiters.ai));
  api.use('/reports', requireAuth, createReportsRouter(services, limiters.ai));
  api.use('/automations', requireAuth, createAutomationsRouter(services));
  api.use('/cooking', requireAuth, createCookingRouter(services, limiters.ai));
  api.use(apiNotFound);

  app.use(API_PREFIX, api);

  // ── Built web app (optional single-server deployment) ────────────────────
  if (config.web.serveDist) {
    const distDir = options.webDistDir;
    const indexHtml = distDir ? path.join(distDir, 'index.html') : undefined;
    if (!distDir || !indexHtml || !existsSync(indexHtml)) {
      logger.warn(
        { distDir },
        'SERVE_WEB_DIST is true but the web build was not found. Run `npm run build` first.',
      );
    } else {
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: '1h',
          setHeaders: (res, file) => {
            // Hashed assets can be cached for a long time; index.html must always revalidate.
            if (file.includes(`${path.sep}assets${path.sep}`))
              res.set('Cache-Control', 'public, max-age=31536000, immutable');
            // The service worker must be checked on every visit, so updates arrive.
            else if (path.basename(file) === 'sw.js') res.set('Cache-Control', 'no-cache');
          },
        }),
      );
      app.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        if (req.path.startsWith('/api/')) return next();
        res.set('Cache-Control', 'no-cache');
        res.sendFile(indexHtml);
      });
    }
  }

  app.use(errorHandler(ctx));
  return { app, services };
}
