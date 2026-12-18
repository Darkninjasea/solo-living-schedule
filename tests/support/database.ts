import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { createConnection } from 'mariadb';
import { parseDatabaseUrl } from '../../server/src/lib/prisma.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '../..');

loadEnv({ path: path.join(REPO_ROOT, '.env'), quiet: true });

function assertTestDatabase(url: string): string {
  const database = new URL(url).pathname.replace(/^\//, '');
  if (!database.endsWith('_test')) {
    throw new Error(
      `Refusing to use "${database}" for tests: the test database name must end with "_test".`,
    );
  }
  return url;
}

/** Database for the integration suite (dropped and recreated on every run). */
export function getTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Add it to .env, e.g. mysql://user:pass@127.0.0.1:3306/solo_living_schedule_test',
    );
  }
  return assertTestDatabase(url);
}

/** Separate database for the e2e suite, so it can never collide with the integration suite. */
export function getE2eDatabaseUrl(): string {
  if (process.env.E2E_DATABASE_URL) return assertTestDatabase(process.env.E2E_DATABASE_URL);
  const url = new URL(getTestDatabaseUrl());
  url.pathname = `/${url.pathname.replace(/^\//, '').replace(/_test$/, '')}_e2e_test`;
  return assertTestDatabase(url.toString());
}

/**
 * Drops and recreates a test database, then applies every committed migration in order —
 * the same SQL that `prisma migrate deploy` applies in production.
 */
export async function recreateDatabaseFromMigrations(databaseUrl: string): Promise<void> {
  const cfg = parseDatabaseUrl(assertTestDatabase(databaseUrl));
  const conn = await createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    allowPublicKeyRetrieval: cfg.allowPublicKeyRetrieval,
    ssl: cfg.ssl,
    multipleStatements: true,
  });

  try {
    const db = cfg.database.replace(/`/g, '');
    await conn.query(`DROP DATABASE IF EXISTS \`${db}\``);
    await conn.query(`CREATE DATABASE \`${db}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE \`${db}\``);

    const migrationsDir = path.join(REPO_ROOT, 'database', 'migrations');
    const migrations = readdirSync(migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    for (const name of migrations) {
      const file = path.join(migrationsDir, name, 'migration.sql');
      if (existsSync(file)) await conn.query(readFileSync(file, 'utf8'));
    }
  } finally {
    await conn.end();
  }
}
