import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { defineConfig } from 'prisma/config';

const here = path.dirname(fileURLToPath(import.meta.url));

// The repository keeps a single `.env` at its root.
loadEnv({ path: path.resolve(here, '../.env'), quiet: true });

export default defineConfig({
  schema: path.resolve(here, '../database/schema.prisma'),
  migrations: {
    path: path.resolve(here, '../database/migrations'),
  },
  datasource: {
    // `prisma generate` does not need a database, so fall back to a placeholder.
    url: process.env.DATABASE_URL ?? 'mysql://placeholder:placeholder@127.0.0.1:3306/placeholder',
    ...(process.env.SHADOW_DATABASE_URL
      ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL }
      : {}),
  },
});
