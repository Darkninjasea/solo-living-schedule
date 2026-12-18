/**
 * Starts a real server for the Playwright suite: a fresh e2e database built from the
 * migrations, the production web build served by Express, rate limiting disabled.
 * Run by playwright.config.ts (webServer) — not meant to be started by hand.
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getE2eDatabaseUrl, recreateDatabaseFromMigrations } from '../support/database.ts';

const databaseUrl = getE2eDatabaseUrl();
await recreateDatabaseFromMigrations(databaseUrl);

Object.assign(process.env, {
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: process.env.E2E_PORT ?? '4100',
  DATABASE_URL: databaseUrl,
  SESSION_SECRET: 'e2e-only-secret-value-that-is-long-enough-0123456789',
  COOKIE_SECURE: 'false',
  SERVE_WEB_DIST: 'true',
  RATE_LIMIT_ENABLED: 'false',
  LOG_LEVEL: 'warn',
  REMINDERS_INTERVAL_SECONDS: '5',
  BACKUP_DIR: join(tmpdir(), 'sls-e2e-backups'),
});

await import('../../server/src/index.ts');
