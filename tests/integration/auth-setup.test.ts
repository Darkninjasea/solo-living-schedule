import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ApiClient,
  createHarness,
  OWNER,
  parseSetCookies,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

describe('first-owner setup', () => {
  let h: TestHarness;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(() => resetDatabase(h.prisma));
  afterAll(() => h.close());

  it('reports that setup is required on a fresh install', async () => {
    const res = await new ApiClient(h.app).get('/auth/setup-status');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      setupRequired: true,
      setupTokenRequired: false,
      registration: 'open',
      emailDelivery: false,
    });
  });

  it('validates the owner details', async () => {
    const client = new ApiClient(h.app);
    const res = await client.post('/auth/setup', {
      displayName: '',
      email: 'not-an-email',
      password: 'short',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = (res.body.error.details as Array<{ path: string }>).map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['displayName', 'email', 'password']));
    expect(await h.prisma.user.count()).toBe(0);
  });

  it('creates the owner, normalises the email, signs in and stores only a password hash', async () => {
    const client = new ApiClient(h.app);
    const res = await setupOwner(client, { email: '  Ana@Example.COM ' });

    expect(res.body.user).toMatchObject({
      email: 'ana@example.com',
      displayName: OWNER.displayName,
    });
    expect(res.body.csrfToken).toEqual(expect.any(String));

    const cookies = parseSetCookies(res.headers['set-cookie']);
    const session = cookies.get('sls_session');
    expect(session).toBeDefined();
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/SameSite=Strict/i);
    expect(session).toMatch(/Path=\//);

    const user = await h.prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } });
    expect(user.isOwner).toBe(true);
    expect(user.passwordHash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
    expect(user.passwordHash).not.toContain(OWNER.password);

    const settings = await h.prisma.userSettings.findUniqueOrThrow({ where: { userId: user.id } });
    expect(settings).toMatchObject({ timezone: 'Asia/Manila', currency: 'PHP' });

    const me = await client.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('ana@example.com');

    const audit = await h.prisma.auditLog.findMany({ where: { userId: user.id } });
    expect(audit.map((a) => a.action)).toEqual(['auth.setup.owner_created']);
  });

  it('closes registration once the owner exists', async () => {
    await setupOwner(new ApiClient(h.app));

    const status = await new ApiClient(h.app).get('/auth/setup-status');
    expect(status.body.setupRequired).toBe(false);

    const res = await new ApiClient(h.app).post('/auth/setup', {
      displayName: 'Intruder',
      email: 'intruder@example.com',
      password: 'a different long password',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SETUP_COMPLETED');
    expect(await h.prisma.user.count()).toBe(1);
  });

  it('allows exactly one owner when setup requests race', async () => {
    const attempts = await Promise.all(
      ['one', 'two', 'three'].map((name) =>
        new ApiClient(h.app).post('/auth/setup', {
          displayName: name,
          email: `${name}@example.com`,
          password: `racing password ${name} 123`,
        }),
      ),
    );
    const statuses = attempts.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(2);
    expect(await h.prisma.user.count()).toBe(1);
  });

  describe('with SETUP_TOKEN configured', () => {
    let guarded: TestHarness;
    const token = 'a-very-secret-setup-token-2026';

    beforeAll(() => {
      guarded = createHarness({ SETUP_TOKEN: token });
    });
    afterAll(() => guarded.close());

    it('requires the correct token', async () => {
      const status = await new ApiClient(guarded.app).get('/auth/setup-status');
      expect(status.body.setupTokenRequired).toBe(true);

      const missing = await new ApiClient(guarded.app).post('/auth/setup', OWNER);
      expect(missing.status).toBe(403);
      expect(missing.body.error.code).toBe('SETUP_TOKEN_INVALID');

      const wrong = await new ApiClient(guarded.app).post('/auth/setup', {
        ...OWNER,
        setupToken: 'nope',
      });
      expect(wrong.status).toBe(403);

      const ok = await new ApiClient(guarded.app).post('/auth/setup', {
        ...OWNER,
        setupToken: token,
      });
      expect(ok.status).toBe(201);
    });
  });
});
