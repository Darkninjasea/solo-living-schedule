import { randomUUID } from 'node:crypto';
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

describe('password change, session management and owner scoping', () => {
  let h: TestHarness;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    await setupOwner(new ApiClient(h.app));
  });
  afterAll(() => h.close());

  it('rejects a wrong current password without signing the owner out', async () => {
    const client = new ApiClient(h.app);
    await login(client);
    const res = await client.post('/auth/change-password', {
      currentPassword: 'definitely wrong',
      newPassword: 'a brand new long password',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([
      { path: 'currentPassword', message: 'Current password is incorrect' },
    ]);
    expect((await client.get('/auth/me')).status).toBe(200);
  });

  it('enforces the password policy on the new password', async () => {
    const client = new ApiClient(h.app);
    await login(client);
    const res = await client.post('/auth/change-password', {
      currentPassword: OWNER.password,
      newPassword: 'short',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('newPassword');
  });

  it('changes the password and signs out every other session', async () => {
    const laptop = new ApiClient(h.app);
    const phone = new ApiClient(h.app);
    await login(laptop);
    await login(phone);

    const res = await laptop.post('/auth/change-password', {
      currentPassword: OWNER.password,
      newPassword: 'a brand new long password',
    });
    expect(res.status).toBe(204);

    expect((await laptop.get('/auth/me')).status).toBe(200);
    expect((await phone.get('/auth/me')).status).toBe(401);

    expect((await login(new ApiClient(h.app))).status).toBe(401);
    expect(
      (await login(new ApiClient(h.app), OWNER.email, 'a brand new long password')).status,
    ).toBe(200);

    const entry = await h.prisma.auditLog.findFirstOrThrow({
      where: { action: 'auth.password.changed' },
    });
    expect(entry.metadata).toMatchObject({ otherSessionsSignedOut: 2 });
  });

  it('lists active sessions and marks the current one', async () => {
    const client = new ApiClient(h.app);
    await login(client);
    const res = await client.get('/auth/sessions');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2); // setup session + this one
    expect(res.body.items.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
  });

  it('revokes another session but refuses to revoke the current one here', async () => {
    const laptop = new ApiClient(h.app);
    const phone = new ApiClient(h.app);
    await login(laptop);
    const phoneLogin = await login(phone);

    const current = (await laptop.get('/auth/me')).body.session.id as string;
    const self = await laptop.delete(`/auth/sessions/${current}`);
    expect(self.status).toBe(400);

    const revoke = await laptop.delete(`/auth/sessions/${phoneLogin.body.session.id}`);
    expect(revoke.status).toBe(204);
    expect((await phone.get('/auth/me')).status).toBe(401);

    const missing = await laptop.delete(`/auth/sessions/${randomUUID()}`);
    expect(missing.status).toBe(404);

    const invalid = await laptop.delete('/auth/sessions/not-a-uuid');
    expect(invalid.status).toBe(400);
  });

  it("never lets the owner touch another user's records", async () => {
    // Defence in depth: even if a second user row existed, owner-scoped queries must ignore it.
    const other = await h.prisma.user.create({
      data: { email: 'other@example.com', displayName: 'Other', passwordHash: 'x' },
    });
    const foreign = await h.prisma.session.create({
      data: {
        userId: other.id,
        tokenHash: 'f'.repeat(64),
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });

    const client = new ApiClient(h.app);
    await login(client);
    const res = await client.delete(`/auth/sessions/${foreign.id}`);
    expect(res.status).toBe(404);
    expect(await h.prisma.session.findUnique({ where: { id: foreign.id } })).not.toBeNull();

    const list = await client.get('/auth/sessions');
    expect(list.body.items.map((s: { id: string }) => s.id)).not.toContain(foreign.id);
  });
});
