import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  databaseChecks,
  migrationNames,
  settingsChecks,
} from '../../server/src/scripts/preflight.ts';
import { loadConfig } from '../../server/src/config/env.ts';
import {
  createHarness,
  resetDatabase,
  setupOwner,
  ApiClient,
  type TestHarness,
} from './helpers.ts';

describe('preflight: the pre-deployment check', () => {
  let h: TestHarness;
  beforeAll(() => {
    h = createHarness();
  });
  afterAll(() => h.close());

  it('checks the applied migrations, then the owner account', async () => {
    await resetDatabase(h.prisma);
    // The test database is built from the SQL files directly; record them the way Prisma does.
    await h.prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS _prisma_migrations (
      id VARCHAR(36) PRIMARY KEY, checksum VARCHAR(64) NOT NULL, finished_at DATETIME(3) NULL,
      migration_name VARCHAR(255) NOT NULL, logs TEXT NULL, rolled_back_at DATETIME(3) NULL,
      started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      applied_steps_count INT UNSIGNED NOT NULL DEFAULT 0)`);
    const names = migrationNames();
    try {
      for (const [i, name] of names.slice(0, -1).entries()) {
        await h.prisma.$executeRawUnsafe(
          'INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name) VALUES (?, ?, NOW(3), ?)',
          `m${i}`,
          'x',
          name,
        );
      }
      let checks = await databaseChecks(h.prisma);
      expect(checks.find((c) => c.name === 'Database')?.level).toBe('OK');
      const missing = checks.find((c) => c.name === 'Migrations')!;
      expect(missing.level).toBe('FAIL');
      expect(missing.detail).toContain(names.at(-1));
      await h.prisma.$executeRawUnsafe(
        'INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name) VALUES (?, ?, NOW(3), ?)',
        'last',
        'x',
        names.at(-1),
      );
      checks = await databaseChecks(h.prisma);
      expect(checks.find((c) => c.name === 'Migrations')).toMatchObject({
        level: 'OK',
        detail: `all ${names.length} applied`,
      });
      expect(checks.find((c) => c.name === 'Owner account')?.level).toBe('WARN');
      await setupOwner(new ApiClient(h.app));
      checks = await databaseChecks(h.prisma);
      expect(checks.find((c) => c.name === 'Owner account')?.level).toBe('OK');
    } finally {
      await h.prisma.$executeRawUnsafe('DROP TABLE IF EXISTS _prisma_migrations');
    }
  });

  it('fails what would be unsafe on the internet and warns about what is only missing', () => {
    const base = {
      DATABASE_URL: 'mysql://u:p@127.0.0.1:3306/x',
      SESSION_SECRET: 'a-very-long-random-secret-value-for-the-check-123',
    };
    const prod = settingsChecks(
      loadConfig({
        ...base,
        NODE_ENV: 'production',
        HEALTH_DATA_KEY: Buffer.alloc(32, 7).toString('base64'),
        APP_URL: 'http://schedule.example.com',
        REGISTRATION: 'invite-only',
      }),
    );
    const level = (name: string) => prod.filter((c) => c.name === name).map((c) => c.level);
    expect(level('Cookies')).toEqual(['OK']);
    expect(level('APP_URL')).toEqual(['FAIL']);
    expect(level('Sign-up')).toEqual(['OK']);
    expect(level('BACKUP_KEY')).toEqual(['WARN']);
    expect(level('Email')).toEqual(['WARN']);
    const dev = settingsChecks(loadConfig({ ...base, NODE_ENV: 'development' }));
    expect(dev.find((c) => c.name === 'NODE_ENV')?.level).toBe('WARN');
    expect(dev.some((c) => c.level === 'FAIL')).toBe(false);
  });
});
