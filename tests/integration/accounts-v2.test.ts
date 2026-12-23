import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { APP_TIMEZONE, todayLocal } from '@sls/shared';
import { OutboxMailer } from '../../server/src/services/mail.service.ts';
import { ApiClient, createHarness, resetDatabase, type TestHarness } from './helpers.ts';

const today = todayLocal(new Date(), APP_TIMEZONE);
const PASSWORD = 'kape at pandesal 2026';
const tokenOf = (url: string) => url.split('#')[1]!;
const linkIn = (text: string) => /https?:\/\/\S+#[A-Za-z0-9_-]+/.exec(text)?.[0] ?? '';

/** The smallest real PNG (1×1). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

function person(name: string, extra: Record<string, unknown> = {}) {
  const slug = name.toLowerCase();
  return {
    displayName: `${name} Santos`,
    username: slug,
    email: `${slug}@example.com`,
    password: PASSWORD,
    confirmPassword: PASSWORD,
    timezone: 'Asia/Manila',
    currency: 'PHP',
    ...extra,
  };
}

describe('V2 accounts: sign-up, email, password reset, setup wizard, profiles', () => {
  let h: TestHarness;
  let mail: OutboxMailer;

  const build = (env: Record<string, string> = {}, delivers = false) => {
    mail = new OutboxMailer(undefined, delivers);
    h = createHarness({ APP_URL: 'https://sls.example.test', ...env }, { mailer: mail });
  };

  beforeAll(() => build());
  afterAll(async () => h.close());
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    mail.sent.length = 0;
  });

  async function register(name: string, extra: Record<string, unknown> = {}) {
    const client = new ApiClient(h.app);
    const res = await client.post('/auth/register', person(name, extra));
    return { client, res };
  }

  it('changes a misspelled email with the password, once, and confirms the new address', async () => {
    const { client: ana } = await register('Ana', { email: 'anna@example.com' });
    await register('Ben');
    const change = (email: string, currentPassword: string = PASSWORD) =>
      ana.post('/users/me/email', { email, currentPassword });
    expect((await change('ana@example.com', 'not the password')).status).toBe(400);
    expect((await change('ben@example.com')).status).toBe(400);
    expect((await change('nope')).status).toBe(400);
    const oldLink = linkIn(mail.last('verify-email', 'anna@example.com')!.text);

    const res = await change('Ana@Example.com');
    expect(res.status).toBe(200);
    expect(res.body.profile).toMatchObject({ email: 'ana@example.com', emailVerified: false });

    const other = new ApiClient(h.app);
    expect((await other.post('/auth/verify-email', { token: tokenOf(oldLink) })).status).toBe(400);
    const link = linkIn(mail.last('verify-email', 'ana@example.com')!.text);
    expect((await other.post('/auth/verify-email', { token: tokenOf(link) })).status).toBe(200);
    const login = (identifier: string) =>
      new ApiClient(h.app).post('/auth/login', { identifier, password: PASSWORD });
    expect((await login('anna@example.com')).status).toBe(401);
    expect((await login('ana@example.com')).status).toBe(200);
  });

  it('creates the first account as the administrator, then ordinary accounts', async () => {
    const status = await new ApiClient(h.app).get('/auth/setup-status');
    expect(status.body).toMatchObject({ setupRequired: true, registration: 'open' });

    const { client: ana, res } = await register('Ana', { dateOfBirth: '1998-04-02' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      username: 'ana',
      displayName: 'Ana Santos',
      emailVerified: false,
      setupCompleted: false,
      isAdmin: true,
      avatarUrl: null,
    });
    expect(res.body).toMatchObject({
      space: 'personal',
      partnerOf: null,
      access: { role: 'OWNER' },
    });
    const profile = await ana.get('/users/me/profile');
    expect(profile.body.profile).toMatchObject({
      dateOfBirth: '1998-04-02',
      timezone: 'Asia/Manila',
      currency: 'PHP',
    });

    const { res: ben } = await register('Ben');
    expect(ben.status).toBe(201);
    expect(ben.body.user.isAdmin).toBe(false);
    expect(await h.prisma.user.count({ where: { isOwner: true } })).toBe(1);
    // Each gets a private Solo workspace.
    expect(await h.prisma.sharedWorkspace.count({ where: { type: 'SOLO' } })).toBe(2);
  });

  it('checks the sign-up form on the server', async () => {
    await register('Ana');
    const bad = await new ApiClient(h.app).post('/auth/register', {
      ...person('Cara'),
      username: 'ad',
      confirmPassword: 'something else 123',
      dateOfBirth: '2999-01-01',
      timezone: 'Europe/Paris',
    });
    expect(bad.status).toBe(400);
    const paths = bad.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['username', 'dateOfBirth', 'timezone']));

    const mismatch = await new ApiClient(h.app).post('/auth/register', {
      ...person('Cara'),
      confirmPassword: 'something else 123',
    });
    expect(mismatch.body.error.details[0].path).toBe('confirmPassword');

    const reserved = await new ApiClient(h.app).post('/auth/register', {
      ...person('Cara'),
      username: 'admin',
    });
    expect(reserved.status).toBe(400);

    const taken = await new ApiClient(h.app).post('/auth/register', {
      ...person('Cara'),
      username: 'ana',
      email: 'ANA@example.com',
    });
    expect(taken.status).toBe(400);
    expect(taken.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual([
      'email',
      'username',
    ]);
  });

  it('signs in with an email or a username', async () => {
    await register('Ana');
    for (const identifier of ['ana', 'ANA', 'ana@example.com']) {
      const res = await new ApiClient(h.app).post('/auth/login', {
        identifier,
        password: PASSWORD,
      });
      expect(res.status).toBe(200);
    }
    const legacy = await new ApiClient(h.app).post('/auth/login', {
      email: 'ana@example.com',
      password: PASSWORD,
    });
    expect(legacy.status).toBe(200);
    const wrong = await new ApiClient(h.app).post('/auth/login', {
      identifier: 'ana',
      password: 'not the password',
    });
    expect(wrong.status).toBe(401);
  });

  it('confirms an email address with a one-use link', async () => {
    const { client } = await register('Ana');
    const sent = mail.last('verify-email', 'ana@example.com')!;
    expect(sent.subject).toContain('Confirm your email');
    const link = linkIn(sent.text);
    expect(link.startsWith('https://sls.example.test/verify-email#')).toBe(true);
    // Only the hash is stored.
    const stored = await h.prisma.emailVerification.findFirstOrThrow();
    expect(stored.tokenHash).not.toBe(tokenOf(link));

    // A second request within a minute is refused.
    expect((await client.post('/auth/resend-verification')).status).toBe(429);

    const ok = await new ApiClient(h.app).post('/auth/verify-email', { token: tokenOf(link) });
    expect(ok.status).toBe(200);
    expect((await client.get('/auth/me')).body.user.emailVerified).toBe(true);
    const again = await new ApiClient(h.app).post('/auth/verify-email', { token: tokenOf(link) });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('LINK_INVALID');
    expect((await client.post('/auth/resend-verification')).status).toBe(409);
  });

  it('resets a forgotten password by email without revealing who has an account', async () => {
    const { client } = await register('Ana');
    const unknown = await new ApiClient(h.app).post('/auth/forgot-password', {
      email: 'nobody@example.com',
    });
    const known = await new ApiClient(h.app).post('/auth/forgot-password', {
      email: 'ana@example.com',
    });
    expect(unknown.status).toBe(202);
    expect(known.status).toBe(202);
    expect(unknown.body).toEqual(known.body);
    expect(mail.sent.filter((m) => m.kind === 'password-reset')).toHaveLength(1);

    const link = linkIn(mail.last('password-reset')!.text);
    expect(link.startsWith('https://sls.example.test/reset-password#')).toBe(true);
    const short = await new ApiClient(h.app).post('/auth/reset-password', {
      token: tokenOf(link),
      password: 'short',
      confirmPassword: 'short',
    });
    expect(short.status).toBe(400);
    const done = await new ApiClient(h.app).post('/auth/reset-password', {
      token: tokenOf(link),
      password: 'a brand new password 7',
      confirmPassword: 'a brand new password 7',
    });
    expect(done.status).toBe(204);
    // Signed out everywhere; the old password no longer works; the link works once.
    expect((await client.get('/auth/me')).status).toBe(401);
    expect(
      (await new ApiClient(h.app).post('/auth/login', { identifier: 'ana', password: PASSWORD }))
        .status,
    ).toBe(401);
    const signIn = await new ApiClient(h.app).post('/auth/login', {
      identifier: 'ana',
      password: 'a brand new password 7',
    });
    expect(signIn.status).toBe(200);
    expect(signIn.body.user.emailVerified).toBe(true);
    const reuse = await new ApiClient(h.app).post('/auth/reset-password', {
      token: tokenOf(link),
      password: 'another new password 8',
      confirmPassword: 'another new password 8',
    });
    expect(reuse.body.error.code).toBe('LINK_INVALID');

    // An expired link is refused.
    await h.prisma.passwordReset.updateMany({
      data: { createdAt: new Date(Date.now() - 7_200_000) },
    });
    await new ApiClient(h.app).post('/auth/forgot-password', { email: 'ana@example.com' });
    const second = linkIn(mail.last('password-reset')!.text);
    await h.prisma.passwordReset.updateMany({
      where: { usedAt: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await new ApiClient(h.app).post('/auth/reset-password', {
      token: tokenOf(second),
      password: 'another new password 8',
      confirmPassword: 'another new password 8',
    });
    expect(expired.body.error.code).toBe('LINK_INVALID');
  });

  it('finishes the setup wizard in Solo or Partner mode', async () => {
    const { client } = await register('Ana');
    const bad = await client.post('/auth/complete-setup', { mode: 'TRIO' });
    expect(bad.status).toBe(400);
    expect(
      (await client.post('/auth/complete-setup', { mode: 'PARTNER', workspaceName: 'Our home' }))
        .status,
    ).toBe(204);
    expect((await client.get('/auth/me')).body.user.setupCompleted).toBe(true);
    const ws = await client.get('/workspace');
    expect(ws.body).toMatchObject({ type: 'PARTNER', name: 'Our home', partner: null });
    await client.post('/auth/complete-setup', { mode: 'SOLO' });
    expect((await client.get('/workspace')).body.type).toBe('SOLO');
  });

  it('keeps whole-server backups to the administrator', async () => {
    const { client: admin } = await register('Ana');
    const { client: ben } = await register('Ben');
    expect((await admin.get('/backup')).status).toBe(200);
    const refused = await ben.get('/backup');
    expect(refused.status).toBe(403);
    expect(refused.body.error.message).toContain('administrator');
  });

  it('updates the profile and keeps the photo between partners', async () => {
    const { client: ana } = await register('Ana');
    const { client: ben } = await register('Ben');
    const { client: cara } = await register('Cara');

    const renamed = await ana.patch('/users/me/profile', {
      username: 'ana.reyes',
      displayName: 'Ana Reyes',
    });
    expect(renamed.body.profile).toMatchObject({ username: 'ana.reyes', displayName: 'Ana Reyes' });
    const clash = await ben.patch('/users/me/profile', { username: 'ana.reyes' });
    expect(clash.status).toBe(400);
    expect((await ben.patch('/users/me/profile', { dateOfBirth: '2999-01-01' })).status).toBe(400);
    expect((await ben.patch('/users/me/profile', {})).status).toBe(400);

    const fake = await ana.put('/users/me/avatar', {
      dataUrl: `data:image/png;base64,${Buffer.from('not really a png').toString('base64')}`,
    });
    expect(fake.status).toBe(400);
    const tooBig = await ana.put('/users/me/avatar', {
      dataUrl: `data:image/png;base64,${Buffer.concat([PNG, Buffer.alloc(1_100_000)]).toString('base64')}`,
    });
    expect([400, 413]).toContain(tooBig.status);
    const up = await ana.put('/users/me/avatar', {
      dataUrl: `data:image/png;base64,${PNG.toString('base64')}`,
    });
    expect(up.status).toBe(200);
    const url: string = up.body.profile.avatarUrl;
    expect(url).toMatch(/\/users\/.+\/avatar\?v=\d+/);
    const path = url.replace('/api/v1', '');

    const mine = await ana.get(path);
    expect(mine.status).toBe(200);
    expect(mine.headers['content-type']).toBe('image/png');
    // A stranger can't see it; a connected partner can.
    expect((await cara.get(path)).status).toBe(404);
    const { link } = (await ana.post('/workspace/invitations', { email: 'ben@example.com' })).body;
    expect((await ben.post('/workspace/join', { token: tokenOf(link) })).status).toBe(201);
    expect((await ben.get(path)).status).toBe(200);

    expect((await ana.delete('/users/me/avatar')).body.profile.avatarUrl).toBeNull();
    expect((await ana.get(path)).status).toBe(404);
  });

  it('connects two independently registered accounts, each keeping private records', async () => {
    const { client: ana } = await register('Ana');
    await ana.post('/auth/complete-setup', { mode: 'PARTNER' });
    const { client: ben } = await register('Ben');
    await ben.post('/auth/complete-setup', { mode: 'SOLO' });

    // Ben's own task, before anything is connected.
    await ben.post('/tasks', { title: "Ben's private errand", dueDate: today });

    const invited = await ana.post('/workspace/invitations', {
      email: 'ben@example.com',
      name: 'Ben',
    });
    expect(invited.status).toBe(201);
    expect(invited.body.invitation.delivery).toBe('LINK');
    const token = tokenOf(invited.body.link);

    const preview = await ben.post('/invitations/preview', { token });
    expect(preview.body.invitation).toMatchObject({
      valid: true,
      accountExists: true,
      ownerName: 'Ana Santos',
    });
    // Someone else's account can't use a link meant for Ben's email.
    const { client: cara } = await register('Cara');
    const wrong = await cara.post('/workspace/join', { token });
    expect(wrong.status).toBe(403);

    const joined = await ben.post('/workspace/join', { token });
    expect(joined.status).toBe(201);
    expect(joined.body).toMatchObject({ ownerName: 'Ana Santos' });
    const me = await ben.get('/auth/me');
    expect(me.body).toMatchObject({ space: 'personal', partnerOf: { ownerName: 'Ana Santos' } });

    // In Ana's workspace, Ben is the partner and works on Ana's records.
    ben.space = 'workspace';
    expect((await ben.get('/auth/me')).body).toMatchObject({
      space: 'workspace',
      access: { role: 'PARTNER', ownerName: 'Ana Santos' },
    });
    expect((await ben.post('/tasks', { title: 'Buy rice for us', dueDate: today })).status).toBe(
      201,
    );
    ben.space = null;

    const anaTasks = (await ana.get('/tasks')).body.items.map((t: { title: string }) => t.title);
    expect(anaTasks).toContain('Buy rice for us');
    expect(anaTasks).not.toContain("Ben's private errand");
    const benTasks = (await ben.get('/tasks')).body.items.map((t: { title: string }) => t.title);
    expect(benTasks).toEqual(["Ben's private errand"]);

    // Ana's workspace shows her partner.
    expect((await ana.get('/workspace')).body.partner).toMatchObject({
      displayName: 'Ben Santos',
      status: 'ACTIVE',
    });
  });

  it('allows one active partnership per person', async () => {
    const { client: ana } = await register('Ana');
    const { client: ben } = await register('Ben');
    const { client: cara } = await register('Cara');
    const { client: dan } = await register('Dan');

    const toBen = (await ana.post('/workspace/invitations', { email: 'ben@example.com' })).body
      .link;
    expect((await ben.post('/workspace/join', { token: tokenOf(toBen) })).status).toBe(201);

    // Ben, already Ana's partner, can't join Cara or invite anyone to his own workspace.
    const toBenFromCara = (await cara.post('/workspace/invitations', { email: 'ben@example.com' }))
      .body.link;
    const second = await ben.post('/workspace/join', { token: tokenOf(toBenFromCara) });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('ALREADY_CONNECTED');
    const benInvites = await ben.post('/workspace/invitations', { email: 'dan@example.com' });
    expect(benInvites.status).toBe(409);
    // Ana, who has a partner, can't join Dan.
    const toAna = (await dan.post('/workspace/invitations', { email: 'ana@example.com' })).body
      .link;
    expect((await ana.post('/workspace/join', { token: tokenOf(toAna) })).status).toBe(409);
    // You can't invite yourself.
    expect((await dan.post('/workspace/invitations', { email: 'dan@example.com' })).status).toBe(
      400,
    );
  });

  it('lets the partner leave; personal records stay and the workspace closes to them', async () => {
    const { client: ana } = await register('Ana');
    const { client: ben } = await register('Ben');
    const link = (await ana.post('/workspace/invitations', { email: 'ben@example.com' })).body.link;
    await ben.post('/workspace/join', { token: tokenOf(link) });
    await ben.post('/tasks', { title: 'Mine' });

    ben.space = 'workspace';
    expect((await ben.post('/workspace/leave')).status).toBe(403); // from his own space only
    ben.space = null;
    expect((await ben.post('/workspace/leave')).status).toBe(204);
    expect((await ana.get('/workspace')).body.partner).toMatchObject({ status: 'REVOKED' });
    ben.space = 'workspace';
    expect((await ben.get('/tasks')).body.error.code).toBe('WORKSPACE_UNAVAILABLE');
    ben.space = null;
    expect((await ben.get('/tasks')).body.items.map((t: { title: string }) => t.title)).toEqual([
      'Mine',
    ]);
    expect((await ben.post('/workspace/leave')).status).toBe(404);
  });

  it('never lets one person reach another person’s records by id', async () => {
    const { client: ana } = await register('Ana');
    const { client: eve } = await register('Eve');

    const made = {
      task: (await ana.post('/tasks', { title: 'Private task', dueDate: today })).body.task.id,
      transaction: (
        await ana.post('/finance/transactions', {
          type: 'EXPENSE',
          amount: '150.00',
          category: 'food',
          date: today,
          description: 'Lunch',
        })
      ).body.transaction.id,
      bill: (
        await ana.post('/bills', {
          name: 'Rent',
          category: 'rent',
          amount: '8000',
          frequency: 'MONTHLY',
          firstDueDate: today,
        })
      ).body.bill.id,
      condition: (await ana.post('/health/conditions', { name: 'Asthma' })).body,
    };
    expect(made.task && made.transaction && made.bill).toBeTruthy();

    const attempts: Array<[string, () => Promise<{ status: number }>]> = [
      ['read task', () => eve.get(`/tasks/${made.task}`)],
      ['edit task', () => eve.patch(`/tasks/${made.task}`, { title: 'Mine now' })],
      ['delete task', () => eve.delete(`/tasks/${made.task}?confirm=true`)],
      ['read transaction', () => eve.get(`/finance/transactions/${made.transaction}`)],
      [
        'edit transaction',
        () => eve.patch(`/finance/transactions/${made.transaction}`, { amount: '1.00' }),
      ],
      ['delete transaction', () => eve.delete(`/finance/transactions/${made.transaction}`)],
      ['read bill', () => eve.get(`/bills/${made.bill}`)],
      ['delete bill', () => eve.delete(`/bills/${made.bill}`)],
    ];
    for (const [what, attempt] of attempts) {
      const res = await attempt();
      expect([403, 404], what).toContain(res.status);
    }
    // Lists never mix people.
    expect((await eve.get('/tasks')).body.items).toEqual([]);
    expect((await eve.get('/finance/transactions')).body.items).toEqual([]);
    expect((await eve.get('/health/conditions')).body.items ?? []).toEqual([]);
    // Ana's records are untouched.
    expect((await ana.get(`/tasks/${made.task}`)).body.task.title).toBe('Private task');
  });
});

describe('V2 accounts: invite-only servers and emailed invitations', () => {
  let h: TestHarness;
  let mail: OutboxMailer;

  beforeAll(() => {
    mail = new OutboxMailer(undefined, true);
    h = createHarness(
      { REGISTRATION: 'invite-only', APP_URL: 'https://sls.example.test' },
      { mailer: mail },
    );
  });
  afterAll(async () => h.close());
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    mail.sent.length = 0;
  });

  it('only lets invited people sign up, and emails the invitation', async () => {
    const ana = new ApiClient(h.app);
    expect((await ana.post('/auth/register', person('Ana'))).status).toBe(201); // the first account
    const closed = await new ApiClient(h.app).post('/auth/register', person('Ben'));
    expect(closed.status).toBe(403);
    expect(closed.body.error.code).toBe('REGISTRATION_CLOSED');

    const invited = await ana.post('/workspace/invitations', {
      email: 'ben@example.com',
      name: 'Ben',
      delivery: 'EMAIL',
    });
    expect(invited.status).toBe(201);
    expect(invited.body.invitation).toMatchObject({ delivery: 'EMAIL' });
    expect(invited.body.invitation.emailSentAt).toBeTruthy();
    const sent = mail.last('partner-invitation', 'ben@example.com')!;
    expect(sent.subject).toContain('Ana Santos invited you');
    const token = tokenOf(linkIn(sent.text));

    // The invitation is for Ben's email only.
    const otherEmail = await new ApiClient(h.app).post('/auth/register', {
      ...person('Cara'),
      invitationToken: token,
    });
    expect(otherEmail.status).toBe(400);
    expect(otherEmail.body.error.details[0].path).toBe('email');

    const ben = new ApiClient(h.app);
    const joined = await ben.post('/auth/register', { ...person('Ben'), invitationToken: token });
    expect(joined.status).toBe(201);
    expect(joined.body.user).toMatchObject({
      emailVerified: true,
      setupCompleted: true,
      isAdmin: false,
    });
    expect(joined.body.partnerOf).toMatchObject({ ownerName: 'Ana Santos' });
    // The emailed invitation confirmed his address, so no verification email was needed.
    expect(
      mail.sent.filter((m) => m.kind === 'verify-email' && m.to === 'ben@example.com'),
    ).toHaveLength(0);
  });

  it('refuses an emailed invitation when the server has no email', async () => {
    const noMail = createHarness(
      { APP_URL: 'https://sls.example.test' },
      { mailer: new OutboxMailer(undefined, false) },
    );
    try {
      await resetDatabase(noMail.prisma);
      const ana = new ApiClient(noMail.app);
      await ana.post('/auth/register', person('Ana'));
      const res = await ana.post('/workspace/invitations', {
        email: 'ben@example.com',
        delivery: 'EMAIL',
      });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_NOT_CONFIGURED');
      expect((await ana.get('/workspace')).body.emailDelivery).toBe(false);
    } finally {
      await noMail.close();
    }
  });
});
