import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ApiClient,
  createHarness,
  login,
  OWNER,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

describe('database conventions', () => {
  let h: TestHarness;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(() => resetDatabase(h.prisma));
  afterAll(() => h.close());

  it('runs this suite in Asia/Manila to mirror the owner machine', () => {
    expect(new Date('2026-01-01T00:00:00Z').getTimezoneOffset()).toBe(-480);
  });

  it('stores timestamps in UTC regardless of the process timezone', async () => {
    const before = Date.now();
    await setupOwner(new ApiClient(h.app));

    const rows = await h.prisma.$queryRaw<Array<{ created: string; dbNow: string }>>`
      SELECT DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS created,
             DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ') AS dbNow
      FROM users LIMIT 1`;
    const storedMs = new Date(rows[0]!.created.replace(/(\.\d{3})\d+Z$/, '$1Z')).getTime();

    // The raw column value, read as UTC, matches the real instant (within a few seconds),
    // i.e. nothing was shifted by +08:00.
    expect(Math.abs(storedMs - before)).toBeLessThan(5_000);

    const viaPrisma = await h.prisma.user.findFirstOrThrow();
    expect(viaPrisma.createdAt.getTime()).toBe(storedMs);
  });

  it('applies database-side defaults in UTC too', async () => {
    await setupOwner(new ApiClient(h.app));
    const user = await h.prisma.user.findFirstOrThrow();
    // Insert relying purely on MySQL's DEFAULT CURRENT_TIMESTAMP(3).
    await h.prisma
      .$executeRaw`INSERT INTO audit_logs (user_id, action) VALUES (${user.id}, 'test.default_timestamp')`;
    const row = await h.prisma.auditLog.findFirstOrThrow({
      where: { action: 'test.default_timestamp' },
    });
    expect(Math.abs(row.createdAt.getTime() - Date.now())).toBeLessThan(5_000);
  });

  it('enforces one owner at the database level', async () => {
    await setupOwner(new ApiClient(h.app));
    await expect(
      h.prisma.user.create({
        data: {
          email: 'second@example.com',
          displayName: 'Second',
          passwordHash: 'x',
          isOwner: true,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('cascades session and settings deletion with the user', async () => {
    await setupOwner(new ApiClient(h.app));
    await login(new ApiClient(h.app), OWNER.email, OWNER.password);
    const user = await h.prisma.user.findFirstOrThrow();
    await h.prisma.user.delete({ where: { id: user.id } });
    expect(await h.prisma.session.count()).toBe(0);
    expect(await h.prisma.userSettings.count()).toBe(0);
    // Audit history survives with the user reference cleared.
    const audit = await h.prisma.auditLog.findMany();
    expect(audit.length).toBeGreaterThan(0);
    expect(audit.every((a) => a.userId === null)).toBe(true);
  });
});

describe('rate limiting', () => {
  let h: TestHarness;

  beforeAll(async () => {
    h = createHarness({ RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_AUTH_PER_15_MIN: '3' });
    await resetDatabase(h.prisma);
  });
  afterAll(() => h.close());

  it('throttles credential endpoints', async () => {
    const client = new ApiClient(h.app);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await login(client, 'nobody@example.com', `attempt number ${i}`)).status);
    }
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses[3]).toBe(429);
  });
});
