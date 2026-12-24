import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { addDays, todayLocal, zonedTimeToUtc } from '@sls/shared';
import { pushKeys } from '../../server/src/modules/notifications/push.service.ts';
import { BackupNotices } from '../../server/src/modules/backup/backup-notices.ts';
import { createVercelApp, TICK_PATH } from '../../server/src/vercel.ts';
import request from 'supertest';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';
import { getTestDatabaseUrl } from './test-env.ts';

/** A browser's side of Web Push: its keys, and reading what was sent to it (RFC 8291). */
function fakeBrowser(name: string) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const subscription = {
    endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
    keys: {
      p256dh: ecdh.getPublicKey().toString('base64url'),
      auth: auth.toString('base64url'),
    },
  };
  const read = (body: Uint8Array) => {
    const data = Buffer.from(body);
    const salt = data.subarray(0, 16);
    const keyLength = data[20]!;
    const serverKey = data.subarray(21, 21 + keyLength);
    const secret = ecdh.computeSecret(serverKey);
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), serverKey]);
    const ikm = Buffer.from(hkdfSync('sha256', secret, auth, info, 32));
    const key = Buffer.from(
      hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
    );
    const nonce = Buffer.from(
      hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12),
    );
    const sealed = data.subarray(21 + keyLength);
    const open = createDecipheriv('aes-128-gcm', key, nonce);
    open.setAuthTag(sealed.subarray(-16));
    const text = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]);
    return JSON.parse(text.subarray(0, text.lastIndexOf(2)).toString()) as {
      title: string;
      body: string | null;
      link: string | null;
    };
  };
  return { subscription, read };
}

describe('alerts on phones and computers', () => {
  let h: TestHarness;
  let client: ApiClient;
  let ownerId: string;
  let sent: { url: string; init: RequestInit }[];
  let status: number;

  beforeAll(() => {
    h = createHarness(
      {},
      {
        pushFetch: async (url, init) => {
          sent.push({ url: String(url), init: init! });
          return new Response(null, { status });
        },
      },
    );
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    sent = [];
    status = 201;
    client = new ApiClient(h.app);
    await setupOwner(client);
    ownerId = (await h.prisma.user.findFirstOrThrow({ where: { isOwner: true } })).id;
  });
  afterAll(() => h.close());

  const notify = (key: string, userId = ownerId) =>
    h.services.notifications.createMany([
      {
        userId,
        type: 'EVENT_REMINDER',
        title: 'Dentist starts in 10 minutes',
        body: '9:00 AM',
        link: '/schedule',
        dedupeKey: key,
      },
    ]);

  it('sends a new reminder once, encrypted so only that browser can read it', async () => {
    const phone = fakeBrowser('phone');
    expect((await client.put('/notifications/push', phone.subscription)).status).toBe(204);
    await notify('a');
    expect(await h.services.push.deliver()).toEqual({ sent: 1 });
    expect(await h.services.push.deliver()).toEqual({ sent: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(phone.subscription.endpoint);
    const body = sent[0]!.init.body as Uint8Array;
    expect(Buffer.from(body).toString('latin1')).not.toContain('Dentist');
    expect(phone.read(body)).toMatchObject({
      title: 'Dentist starts in 10 minutes',
      body: '9:00 AM',
      link: '/schedule',
    });
    const headers = sent[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toContain(
      (await client.get('/notifications/push')).body.publicKey,
    );
  });

  it('sends nothing that is old or already read, and nothing to somebody else', async () => {
    const other = await createOtherUser(h.prisma);
    await client.put('/notifications/push', fakeBrowser('phone').subscription);
    await notify('theirs', other.id);
    await notify('read');
    await client.post('/notifications/read-all');
    await notify('old');
    await h.prisma.notification.updateMany({
      where: { dedupeKey: 'old' },
      data: { createdAt: new Date(Date.now() - 2 * 3_600_000) },
    });
    expect(await h.services.push.deliver()).toEqual({ sent: 0 });
    expect(sent).toHaveLength(0);
  });

  it('tries again after a hiccup and forgets a device that turned alerts off', async () => {
    await client.put('/notifications/push', fakeBrowser('phone').subscription);
    await notify('a');
    status = 503;
    expect(await h.services.push.deliver()).toEqual({ sent: 0 });
    status = 201;
    expect(await h.services.push.deliver()).toEqual({ sent: 1 });
    status = 410;
    await notify('b');
    expect(await h.services.push.deliver()).toEqual({ sent: 0 });
    expect(await h.prisma.pushDevice.count()).toBe(0);
  });

  it('stops when the device signs out', async () => {
    await client.put('/notifications/push', fakeBrowser('phone').subscription);
    expect(await h.prisma.pushDevice.count()).toBe(1);
    await client.post('/auth/logout');
    expect(await h.prisma.pushDevice.count()).toBe(0);
  });

  it('sends a test, turns off, and only ever talks to known push services', async () => {
    const { subscription } = fakeBrowser('phone');
    const { endpoint } = subscription;
    await client.put('/notifications/push', subscription);
    expect((await client.post('/notifications/push/test', { endpoint })).body.result).toBe('sent');
    expect((await client.delete('/notifications/push', { endpoint })).status).toBe(204);
    expect((await client.post('/notifications/push/test', { endpoint })).body.result).toBe('gone');
    for (const bad of [
      'http://fcm.googleapis.com/x',
      'https://169.254.169.254/latest',
      'https://fcm.googleapis.com.evil.example/x',
      'https://fcm.googleapis.com:8443/x',
      'https://a@fcm.googleapis.com/x',
    ]) {
      const res = await client.put('/notifications/push', { ...subscription, endpoint: bad });
      expect(res.status, bad).toBe(400);
    }
  });

  it('needs a sign-in', async () => {
    expect((await new ApiClient(h.app).get('/notifications/push')).status).toBe(401);
  });

  it('keeps the same identity for the same secret', () => {
    expect(pushKeys('one')).toEqual(pushKeys('one'));
    expect(pushKeys('one').publicKey).not.toBe(pushKeys('two').publicKey);
  });

  it('reminds the administrator about a backup once a week until it is done', async () => {
    const ctx = {
      ...h.ctx,
      config: { ...h.ctx.config, backup: { ...h.ctx.config.backup, key: null } },
    };
    const notices = new BackupNotices(ctx);
    await h.prisma.user.update({
      where: { id: ownerId },
      data: { createdAt: new Date(Date.now() - 30 * 86_400_000) },
    });
    const ten = zonedTimeToUtc(addDays(todayLocal(), 1), '10:00');
    const window = [new Date(ten.getTime() - 60_000), ten] as const;
    expect(await notices.notices(ownerId, ...window)).toMatchObject([
      { title: 'Download your first backup', link: '/backup' },
    ]);
    // Not at any other time of the day, and not where the server keeps backups itself.
    expect(await notices.notices(ownerId, ten, new Date(ten.getTime() + 60_000))).toEqual([]);
    expect(await new BackupNotices(h.ctx).notices(ownerId, ...window)).toEqual([]);
    await h.prisma.auditLog.create({ data: { userId: ownerId, action: 'backup.exported' } });
    expect(await notices.notices(ownerId, ...window)).toEqual([]);
    await h.prisma.auditLog.updateMany({
      where: { action: 'backup.exported' },
      data: { createdAt: new Date(Date.now() - 8 * 86_400_000) },
    });
    expect(await notices.notices(ownerId, ...window)).toMatchObject([
      { title: 'Time for your weekly backup' },
    ]);
  });

  it('the scheduler address runs the reminders, at most about once a minute', async () => {
    const app: Express = createVercelApp(
      {
        DATABASE_URL: getTestDatabaseUrl(),
        SESSION_SECRET: 'a-long-enough-secret-for-the-tick-test-0123456789',
        HEALTH_DATA_KEY: Buffer.alloc(32, 1).toString('base64'),
        APP_URL: 'https://app.example.com',
        LOG_LEVEL: 'silent',
      },
      () => undefined,
    );
    const started = () =>
      h.prisma.scheduledJob
        .findUnique({ where: { name: 'reminders' } })
        .then((j) => j?.lastStartedAt?.getTime());
    const res = await request(app).get(TICK_PATH);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    const first = await started();
    expect(first).toBeTypeOf('number');
    await request(app).get(TICK_PATH);
    expect(await started()).toBe(first);
  });
});
