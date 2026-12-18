import request from 'supertest';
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

describe('sign-in, sessions and CSRF', () => {
  let h: TestHarness;

  beforeAll(() => {
    h = createHarness({ LOGIN_MAX_FAILED_ATTEMPTS: '3', LOGIN_LOCKOUT_MINUTES: '15' });
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    await setupOwner(new ApiClient(h.app));
  });
  afterAll(() => h.close());

  it('signs in with correct credentials (email is case-insensitive)', async () => {
    const client = new ApiClient(h.app);
    const res = await login(client, 'ANA@example.com');
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(OWNER.email);
    expect((await client.get('/auth/me')).status).toBe(200);

    const audit = await h.prisma.auditLog.findMany({ where: { action: 'auth.login.success' } });
    expect(audit).toHaveLength(1);
  });

  it('gives the same generic error for a wrong password and an unknown email', async () => {
    const wrongPassword = await login(new ApiClient(h.app), OWNER.email, 'not the password at all');
    const unknownEmail = await login(
      new ApiClient(h.app),
      'nobody@example.com',
      'whatever password 1',
    );
    for (const res of [wrongPassword, unknownEmail]) {
      expect(res.status).toBe(401);
      expect(res.body.error).toMatchObject({
        code: 'INVALID_CREDENTIALS',
        message: 'Incorrect email or password',
      });
    }
    // Failed attempts are audited without storing the attempted password.
    const failures = await h.prisma.auditLog.findMany({ where: { action: 'auth.login.failure' } });
    expect(failures).toHaveLength(2);
    const stored = JSON.stringify(failures, (_key, value) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
    expect(stored).not.toContain('not the password at all');
    expect(stored).not.toContain('whatever password 1');
  });

  it('requires authentication for /auth/me', async () => {
    const res = await new ApiClient(h.app).get('/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects state-changing requests without a valid CSRF token', async () => {
    const agent = request.agent(h.app);
    const noToken = await agent
      .post('/api/v1/auth/login')
      .send({ email: OWNER.email, password: OWNER.password });
    expect(noToken.status).toBe(403);
    expect(noToken.body.error.code).toBe('CSRF_INVALID');

    const token = (await agent.get('/api/v1/auth/csrf')).body.csrfToken as string;
    const tampered = await agent
      .post('/api/v1/auth/login')
      .set('x-csrf-token', `${token.split('.')[0]}.${'0'.repeat(64)}`)
      .send({ email: OWNER.email, password: OWNER.password });
    expect(tampered.status).toBe(403);

    // A token from another browser (different cookie) is rejected too.
    const otherToken = (await request.agent(h.app).get('/api/v1/auth/csrf')).body
      .csrfToken as string;
    const crossBrowser = await agent
      .post('/api/v1/auth/login')
      .set('x-csrf-token', otherToken)
      .send({ email: OWNER.email, password: OWNER.password });
    expect(crossBrowser.status).toBe(403);
  });

  it('binds CSRF tokens to the session: the pre-login token stops working after sign-in', async () => {
    const client = new ApiClient(h.app);
    const anonymousToken = await client.refreshCsrf();
    await login(client);
    expect(client.csrfToken).not.toBe(anonymousToken);

    const stale = await client.agent
      .patch('/api/v1/settings/profile')
      .set('x-csrf-token', anonymousToken)
      .send({ displayName: 'Changed' });
    expect(stale.status).toBe(403);

    const fresh = await client.patch('/settings/profile', { displayName: 'Changed' });
    expect(fresh.status).toBe(200);
  });

  it('reuses a still-valid CSRF token so open tabs do not invalidate each other', async () => {
    const client = new ApiClient(h.app);
    const first = await client.refreshCsrf();
    const second = await client.refreshCsrf();
    expect(second).toBe(first);
  });

  it('signs out and invalidates the session server-side', async () => {
    const client = new ApiClient(h.app);
    await login(client);
    expect((await client.get('/auth/me')).status).toBe(200);

    const out = await client.post('/auth/logout');
    expect(out.status).toBe(200);
    expect(out.body.csrfToken).toEqual(expect.any(String));
    expect((await client.get('/auth/me')).status).toBe(401);

    const audit = await h.prisma.auditLog.count({ where: { action: 'auth.logout' } });
    expect(audit).toBe(1);
  });

  it('replaces an existing session on a new sign-in (no session fixation)', async () => {
    const client = new ApiClient(h.app);
    await login(client);
    const before = await h.prisma.session.findMany({ orderBy: { createdAt: 'asc' } });
    await login(client);
    const after = await h.prisma.session.findMany({ orderBy: { createdAt: 'asc' } });
    // Setup session (from beforeEach, a different browser) + exactly one for this client.
    expect(after).toHaveLength(before.length);
    expect(after.map((s) => s.id)).not.toEqual(before.map((s) => s.id));
  });

  it('stores only a SHA-256 hash of the session token', async () => {
    const client = new ApiClient(h.app);
    const res = await login(client);
    const raw = (res.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('sls_session='))!
      .split(';')[0]!
      .split('=')[1]!;
    const session = await h.prisma.session.findUniqueOrThrow({
      where: { id: res.body.session.id },
    });
    expect(session.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(session.tokenHash).not.toBe(raw);
  });

  it('rejects and deletes sessions past their absolute expiry', async () => {
    const client = new ApiClient(h.app);
    const res = await login(client);
    await h.prisma.session.update({
      where: { id: res.body.session.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await client.get('/auth/me')).status).toBe(401);
    expect(await h.prisma.session.findUnique({ where: { id: res.body.session.id } })).toBeNull();
  });

  it('rejects sessions idle longer than the idle timeout', async () => {
    const client = new ApiClient(h.app);
    const res = await login(client);
    const longAgo = new Date(Date.now() - h.ctx.config.session.idleTimeoutMs - 60_000);
    await h.prisma.session.update({
      where: { id: res.body.session.id },
      data: { lastSeenAt: longAgo },
    });
    expect((await client.get('/auth/me')).status).toBe(401);
  });

  it('locks the account after repeated failures, even for the correct password', async () => {
    const client = new ApiClient(h.app);
    expect((await login(client, OWNER.email, 'wrong password one')).status).toBe(401);
    expect((await login(client, OWNER.email, 'wrong password two')).status).toBe(401);
    const third = await login(client, OWNER.email, 'wrong password three');
    expect(third.status).toBe(423);
    expect(third.body.error.code).toBe('ACCOUNT_LOCKED');
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0);

    const correctButLocked = await login(client);
    expect(correctButLocked.status).toBe(423);

    expect(await h.prisma.auditLog.count({ where: { action: 'auth.account.locked' } })).toBe(1);
  });

  it('allows sign-in again once the lock expires, and resets the failure counter', async () => {
    const user = await h.prisma.user.findUniqueOrThrow({ where: { email: OWNER.email } });
    await h.prisma.user.update({
      where: { id: user.id },
      data: { lockedUntil: new Date(Date.now() - 1000), failedLoginCount: 2 },
    });
    expect((await login(new ApiClient(h.app))).status).toBe(200);
    const after = await h.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.failedLoginCount).toBe(0);
    expect(after.lockedUntil).toBeNull();
  });

  it('purges expired and idle sessions in the cleanup job', async () => {
    const client = new ApiClient(h.app);
    await login(client);
    await h.prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const removed = await h.services.sessions.purgeExpired();
    expect(removed).toBeGreaterThanOrEqual(2);
    expect(await h.prisma.session.count()).toBe(0);
  });
});
