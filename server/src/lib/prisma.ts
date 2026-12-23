import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import type { PoolConfig } from 'mariadb';
import { Prisma, PrismaClient } from '../generated/prisma/client.ts';

export { Prisma, PrismaClient };

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Converts a mysql:// URL into a MariaDB-connector pool configuration.
 *
 * Supported query parameters:
 *   connection_limit=10              pool size (default 10)
 *   ssl=true                         require TLS (recommended for any non-local database)
 *   allowPublicKeyRetrieval=true     needed for MySQL 8 caching_sha2_password without TLS.
 *                                    Enabled automatically for loopback hosts only.
 */
export function parseDatabaseUrl(databaseUrl: string): PoolConfig & { database: string } {
  const url = new URL(databaseUrl);
  if (url.protocol !== 'mysql:') throw new Error('DATABASE_URL must use the mysql:// scheme');

  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!database) throw new Error('DATABASE_URL must include a database name');

  const params = url.searchParams;
  const ssl = params.get('ssl') === 'true' || params.get('sslmode') === 'require';
  const isLoopback = LOOPBACK_HOSTS.has(url.hostname);
  const explicitKeyRetrieval = params.get('allowPublicKeyRetrieval');

  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    connectionLimit: Number(params.get('connection_limit') ?? 10),
    ssl: ssl ? { rejectUnauthorized: true } : undefined,
    allowPublicKeyRetrieval:
      explicitKeyRetrieval !== null ? explicitKeyRetrieval === 'true' : !ssl && isLoopback,
    // Every connection works in UTC so database-side defaults (CURRENT_TIMESTAMP) are UTC
    // even when the MySQL server itself runs in local time.
    initSql: "SET time_zone = '+00:00'",
    connectTimeout: 10_000,
  };
}

export function createPrismaClient(databaseUrl: string): PrismaClient {
  const poolConfig = parseDatabaseUrl(databaseUrl);
  const adapter = new PrismaMariaDb(poolConfig, { database: poolConfig.database });
  return retryUpserts(new PrismaClient({ adapter }));
}

/**
 * Prisma runs an upsert on MySQL as a read and then a write, so two requests that arrive together
 * can both try to create the same row and one fails. The row exists by then: trying once more
 * updates it.
 */
function retryUpserts(prisma: PrismaClient): PrismaClient {
  return prisma.$extends({
    query: {
      $allModels: {
        async upsert({ args, query }) {
          try {
            return await query(args);
          } catch (error) {
            if (!isUniqueConstraintError(error)) throw error;
            return query(args);
          }
        },
      },
    },
  }) as unknown as PrismaClient;
}

export function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export function isRecordNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}
