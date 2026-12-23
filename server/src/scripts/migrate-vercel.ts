/**
 * Applies database/migrations during a Vercel build, over the same MySQL driver the app uses.
 * It keeps Prisma's own `_prisma_migrations` table, so `prisma migrate deploy` stays usable.
 * MySQL-family databases can't roll back schema changes, so progress is saved after every
 * statement: after a failure, the next run continues from the statement that failed.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createConnection } from 'mariadb';
import { vercelDatabaseUrl } from '../config/vercel-env.ts';
import { parseDatabaseUrl } from '../lib/prisma.ts';

const LOCK = 'sls_migrate';

export function splitStatements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .split(/;[ \t]*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function migrate(databaseUrl: string, dir: string): Promise<string[]> {
  const { host, port, user, password, database, ssl, allowPublicKeyRetrieval } =
    parseDatabaseUrl(databaseUrl);
  const db = await createConnection({
    host,
    port,
    user,
    password,
    database,
    ssl,
    allowPublicKeyRetrieval,
    connectTimeout: 20_000,
  });
  const applied: string[] = [];
  try {
    const [lock] = (await db.query('SELECT GET_LOCK(?, 60) AS ok', [LOCK])) as { ok: unknown }[];
    if (Number(lock?.ok) !== 1) throw new Error('Another deployment is updating the database.');
    await db.query(`CREATE TABLE IF NOT EXISTS \`_prisma_migrations\` (
      id VARCHAR(36) PRIMARY KEY NOT NULL, checksum VARCHAR(64) NOT NULL,
      finished_at DATETIME(3), migration_name VARCHAR(255) NOT NULL, logs TEXT,
      rolled_back_at DATETIME(3), started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      applied_steps_count INTEGER UNSIGNED NOT NULL DEFAULT 0
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    const rows = (await db.query(
      `SELECT id, migration_name AS name, finished_at AS finished, applied_steps_count AS steps
       FROM \`_prisma_migrations\` WHERE rolled_back_at IS NULL`,
    )) as { id: string; name: string; finished: Date | null; steps: number }[];

    const names = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    for (const name of names) {
      const known = rows.find((r) => r.name === name);
      if (known?.finished) continue;
      const sql = readFileSync(path.join(dir, name, 'migration.sql'), 'utf8');
      const id = known?.id ?? randomUUID();
      if (!known) {
        await db.query(
          'INSERT INTO `_prisma_migrations` (id, checksum, migration_name) VALUES (?, ?, ?)',
          [id, createHash('sha256').update(sql).digest('hex'), name],
        );
      }
      const statements = splitStatements(sql);
      for (let i = Number(known?.steps ?? 0); i < statements.length; i++) {
        try {
          await db.query(statements[i]!);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new Error(`${name}, statement ${i + 1} of ${statements.length}: ${reason}`, {
            cause: error,
          });
        }
        await db.query('UPDATE `_prisma_migrations` SET applied_steps_count = ? WHERE id = ?', [
          i + 1,
          id,
        ]);
      }
      // Prisma records one step per finished migration.
      await db.query(
        'UPDATE `_prisma_migrations` SET finished_at = UTC_TIMESTAMP(3), applied_steps_count = 1 WHERE id = ?',
        [id],
      );
      applied.push(name);
    }
    return applied;
  } finally {
    await db.query('SELECT RELEASE_LOCK(?)', [LOCK]).catch(() => undefined);
    await db.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = vercelDatabaseUrl(process.env);
  const here = path.dirname(fileURLToPath(import.meta.url));
  if (!url) {
    console.log('No database connected yet: skipping migrations.');
  } else if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') {
    console.log('Preview deployment: the database is left as it is.');
  } else {
    const applied = await migrate(url, path.resolve(here, '../../database/migrations'));
    console.log(
      applied.length ? `Applied ${applied.length} migrations.` : 'Database is up to date.',
    );
  }
}
