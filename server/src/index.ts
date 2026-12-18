import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_NAME, APP_VERSION, API_PREFIX } from '@sls/shared';
import { createApp } from './app.ts';
import { ConfigError, loadConfig, type AppConfig } from './config/env.ts';
import { startAutomationsJob } from './jobs/automations.job.ts';
import { startBackupJob } from './jobs/backup.job.ts';
import { startRemindersJob } from './jobs/reminders.job.ts';
import { startSessionCleanupJob } from './jobs/session-cleanup.job.ts';
import { createLogger } from './lib/logger.ts';
import { createPrismaClient } from './lib/prisma.ts';

async function main(): Promise<void> {
  let config: AppConfig;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`\n${error.message}\n\nSee .env.example for every supported setting.\n`);
      process.exit(1);
    }
    throw error;
  }

  const logger = createLogger(config);
  const prisma = createPrismaClient(config.databaseUrl);

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    logger.fatal(
      { err: error },
      'Cannot reach MySQL. Check DATABASE_URL, that MySQL 8 is running, and that migrations have been applied (npm run db:deploy).',
    );
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  }

  // Both src/index.ts (dev) and dist/index.js (build) sit two levels below the repository root.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = config.web.distDir ?? path.resolve(here, '../../apps/web/dist');

  const ctx = { config, prisma, logger };
  const { app, services } = createApp(ctx, { webDistDir });
  const stopCleanup = startSessionCleanupJob(ctx, services.sessions);
  const stopReminders = startRemindersJob(ctx, services, config.jobs.remindersIntervalMs);
  const stopAutomations = startAutomationsJob(ctx, services, config.jobs.remindersIntervalMs);
  const stopBackups = startBackupJob(ctx, services);

  const server = app.listen(config.port, config.host, () => {
    logger.info(
      {
        url: `http://${config.host}:${config.port}${API_PREFIX}`,
        env: config.nodeEnv,
        version: APP_VERSION,
      },
      `${APP_NAME} API listening`,
    );
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    stopCleanup();
    stopReminders();
    stopAutomations();
    stopBackups();
    server.close(async () => {
      await prisma.$disconnect().catch(() => undefined);
      process.exit(0);
    });
    // Force exit if connections do not drain in time.
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('Fatal startup error:', error);
  process.exit(1);
});
