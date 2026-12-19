/**
 * V2 Phase 6: checks a server before (and after) it goes live.
 *
 *   npm run preflight            (from the project folder, with the production .env)
 *
 * Reads the settings and the database and reports each check as OK, WARN or FAIL. Exits with 1
 * when anything fails. It changes nothing.
 */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, type AppConfig } from '../config/env.ts';
import { createPrismaClient, type PrismaClient } from '../lib/prisma.ts';

export type CheckLevel = 'OK' | 'WARN' | 'FAIL';
export interface Check {
  level: CheckLevel;
  name: string;
  detail: string;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../../..');

/** Migration folders in the project, oldest first. */
export function migrationNames(root = ROOT): string[] {
  const dir = path.join(root, 'database', 'migrations');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(dir, d.name, 'migration.sql')))
    .map((d) => d.name)
    .sort();
}

/** The settings alone (no database). */
export function settingsChecks(config: AppConfig, root = ROOT): Check[] {
  const out: Check[] = [];
  const ok = (name: string, detail: string) => out.push({ level: 'OK', name, detail });
  const warn = (name: string, detail: string) => out.push({ level: 'WARN', name, detail });
  const fail = (name: string, detail: string) => out.push({ level: 'FAIL', name, detail });

  if (config.nodeEnv === 'production') ok('NODE_ENV', 'production');
  else warn('NODE_ENV', `is "${config.nodeEnv}"; set NODE_ENV=production on the live server`);

  if (config.cookies.secure) ok('Cookies', 'sent over HTTPS only');
  else if (config.nodeEnv === 'production') fail('Cookies', 'COOKIE_SECURE must not be false');
  else warn('Cookies', 'not marked Secure (fine on this computer, not on the internet)');

  // Outside production a fixed development key is used when none is set.
  if (process.env.HEALTH_DATA_KEY)
    ok('HEALTH_DATA_KEY', 'set (health notes and wellness journals are encrypted)');
  else if (config.nodeEnv === 'production') fail('HEALTH_DATA_KEY', 'missing');
  else warn('HEALTH_DATA_KEY', 'not set: a development key is used (never for real data)');

  if (config.backup.key) ok('BACKUP_KEY', 'set: automatic backups run');
  else warn('BACKUP_KEY', 'missing: automatic backups are off (downloaded backups still work)');

  if (!config.appUrl) {
    warn('APP_URL', 'not set: links in emails (invitations, password resets) can’t be made');
  } else if (!config.appUrl.startsWith('https://') && config.nodeEnv === 'production') {
    fail('APP_URL', `${config.appUrl} must start with https://`);
  } else {
    ok('APP_URL', config.appUrl);
  }

  if (config.mail.smtpUrl) ok('Email', 'SMTP is set: invitations and password resets are emailed');
  else
    warn(
      'Email',
      'SMTP_URL not set: invitations show a link to copy, and forgotten passwords need the owner’s reset command',
    );

  if (config.registration === 'invite-only') ok('Sign-up', 'invite-only');
  else
    warn(
      'Sign-up',
      'open: anyone who can reach the site can make an account (REGISTRATION=invite-only to close it)',
    );

  if (config.web.serveDist) {
    const dist = path.join(root, 'apps', 'web', 'dist', 'index.html');
    if (existsSync(dist)) ok('Web app', 'built and served by this server');
    else fail('Web app', 'SERVE_WEB_DIST is on but apps/web/dist is missing: run npm run build');
  } else {
    warn('Web app', 'SERVE_WEB_DIST is off: serve apps/web/dist from another web server');
  }

  if (config.ai.provider === 'none') ok('AI', 'off (every feature works without it)');
  else ok('AI', `${config.ai.provider}, model ${config.ai.model}`);
  return out;
}

/** The database: reachable, every migration applied, and the owner account. */
export async function databaseChecks(prisma: PrismaClient, root = ROOT): Promise<Check[]> {
  const out: Check[] = [];
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    out.push({ level: 'OK', name: 'Database', detail: 'reachable' });
  } catch (error) {
    out.push({
      level: 'FAIL',
      name: 'Database',
      detail: `can’t connect: ${error instanceof Error ? error.message.split('\n')[0] : 'unknown error'}`,
    });
    return out;
  }
  const expected = migrationNames(root);
  let applied: string[] = [];
  try {
    const rows = (await prisma.$queryRawUnsafe(
      'SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
    )) as Array<{ name: string }>;
    applied = rows.map((r) => r.name);
  } catch {
    // No migrations table yet.
  }
  const missing = expected.filter((m) => !applied.includes(m));
  const unknown = applied.filter((m) => !expected.includes(m));
  if (missing.length === 0) {
    out.push({ level: 'OK', name: 'Migrations', detail: `all ${expected.length} applied` });
  } else {
    out.push({
      level: 'FAIL',
      name: 'Migrations',
      detail: `${missing.length} not applied (${missing.join(', ')}): run npm run db:deploy`,
    });
  }
  if (unknown.length > 0) {
    out.push({
      level: 'WARN',
      name: 'Migrations',
      detail: `the database has migrations this version doesn’t know (${unknown.join(', ')}): is this an older app version?`,
    });
  }
  if (missing.length === 0) {
    const owners = await prisma.user.count({ where: { isOwner: true } });
    if (owners === 1) out.push({ level: 'OK', name: 'Owner account', detail: 'exists' });
    else
      out.push({
        level: 'WARN',
        name: 'Owner account',
        detail:
          'not created yet: open the site and finish setup (keep SETUP_TOKEN private until then)',
      });
  }
  return out;
}

export function printChecks(checks: Check[]): void {
  const width = Math.max(...checks.map((c) => c.name.length));
  for (const c of checks) {
    console.log(`${c.level.padEnd(4)}  ${c.name.padEnd(width)}  ${c.detail}`);
  }
  const fails = checks.filter((c) => c.level === 'FAIL').length;
  const warns = checks.filter((c) => c.level === 'WARN').length;
  console.log(
    `\n${fails === 0 ? 'Ready' : 'Not ready'}: ${fails} failed, ${warns} to look at, ${checks.length - fails - warns} fine.`,
  );
}

async function main() {
  let config: AppConfig;
  try {
    config = loadConfig();
  } catch (error) {
    console.log('FAIL  Settings  the .env file has problems:');
    console.log(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  const checks = settingsChecks(config);
  const prisma = createPrismaClient(config.databaseUrl);
  try {
    checks.push(...(await databaseChecks(prisma)));
  } finally {
    await prisma.$disconnect().catch(() => undefined);
  }
  printChecks(checks);
  process.exit(checks.some((c) => c.level === 'FAIL') ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  void main();
}
