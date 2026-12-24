import { createECDH, createHash, hkdfSync } from 'node:crypto';
import webpush from 'web-push';
import type { AppContext } from '../../context.ts';

/** Reminders older than this are not worth waking a phone for; they still wait in the app. */
const FRESH_MS = 30 * 60_000;
const SEND_TIMEOUT_MS = 8_000;
const BATCH = 100;
const MAX_DEVICES = 10;

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}
interface Message {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
}
interface Device {
  id: string;
  endpoint: string;
  p256dh: string;
  authSecret: string;
}
type Sent = 'sent' | 'gone' | 'failed';

/**
 * The server's push identity, made from SESSION_SECRET so there is no extra key to set up or
 * lose. A new SESSION_SECRET means a new identity; the web app notices and subscribes again.
 */
export function pushKeys(secret: string): { publicKey: string; privateKey: string } {
  for (let attempt = 0; ; attempt++) {
    const raw = Buffer.from(hkdfSync('sha256', secret, 'sls-web-push', `p256:${attempt}`, 32));
    try {
      const ecdh = createECDH('prime256v1');
      ecdh.setPrivateKey(raw);
      return {
        publicKey: ecdh.getPublicKey().toString('base64url'),
        privateKey: raw.toString('base64url'),
      };
    } catch (error) {
      // A random number is outside the curve's range about once in four billion.
      if (attempt >= 5) throw error;
    }
  }
}

const hashOf = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex');

/**
 * Sends new notifications to the phones and computers that asked for them, through the browser
 * makers' push services. The text is encrypted for the device; those services can't read it.
 */
export class PushService {
  private readonly keys: { publicKey: string; privateKey: string };
  private readonly subject: string;

  constructor(
    private readonly ctx: AppContext,
    private readonly send: typeof fetch = (...args) => fetch(...args),
  ) {
    this.keys = pushKeys(ctx.config.session.secret);
    const { appUrl } = ctx.config;
    this.subject = appUrl?.startsWith('https://') ? appUrl : 'mailto:alerts@example.com';
  }

  get publicKey(): string {
    return this.keys.publicKey;
  }

  async devices(userId: string): Promise<number> {
    return this.ctx.prisma.pushDevice.count({ where: { userId } });
  }

  /** Turning alerts on again, or as someone else on the same browser, moves the one row. */
  async subscribe(userId: string, sessionId: string, input: PushSubscriptionInput): Promise<void> {
    const endpointHash = hashOf(input.endpoint);
    const data = {
      userId,
      sessionId,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      authSecret: input.keys.auth,
    };
    await this.ctx.prisma.pushDevice.upsert({
      where: { endpointHash },
      create: { endpointHash, ...data },
      update: data,
    });
    const extra = await this.ctx.prisma.pushDevice.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: MAX_DEVICES,
      take: 100,
      select: { id: true },
    });
    if (extra.length > 0) {
      await this.ctx.prisma.pushDevice.deleteMany({
        where: { id: { in: extra.map((d) => d.id) } },
      });
    }
  }

  async unsubscribe(userId: string, endpoint: string): Promise<void> {
    await this.ctx.prisma.pushDevice.deleteMany({
      where: { userId, endpointHash: hashOf(endpoint) },
    });
  }

  /** A sample alert to one device, so the person can see that it works. */
  async test(userId: string, endpoint: string): Promise<Sent> {
    const device = await this.ctx.prisma.pushDevice.findFirst({
      where: { userId, endpointHash: hashOf(endpoint) },
    });
    if (!device) return 'gone';
    return this.toDevice(device, {
      id: 'test',
      title: 'Alerts are working',
      body: 'Your reminders will show up like this, even when the app is closed.',
      link: '/notifications',
    });
  }

  /**
   * Hands over everything new. Each notification is claimed first, so two servers running at
   * once never send it twice; if no device could be reached it is released for the next run.
   */
  async deliver(now: Date = new Date()): Promise<{ sent: number }> {
    const { prisma } = this.ctx;
    const waiting = await prisma.notification.findMany({
      where: {
        pushedAt: null,
        readAt: null,
        createdAt: { gte: new Date(now.getTime() - FRESH_MS) },
        user: { pushDevices: { some: {} } },
      },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
      select: { id: true, userId: true, title: true, body: true, link: true },
    });
    let sent = 0;
    for (const n of waiting) {
      const claimed = await prisma.notification.updateMany({
        where: { id: n.id, pushedAt: null },
        data: { pushedAt: now },
      });
      if (claimed.count === 0) continue;
      const devices = await prisma.pushDevice.findMany({ where: { userId: n.userId } });
      const results = await Promise.all(devices.map((d) => this.toDevice(d, n)));
      if (results.includes('sent')) sent++;
      else if (results.includes('failed')) {
        await prisma.notification.updateMany({ where: { id: n.id }, data: { pushedAt: null } });
      }
    }
    return { sent };
  }

  private async toDevice(device: Device, message: Message): Promise<Sent> {
    const { prisma, logger } = this.ctx;
    try {
      const request = webpush.generateRequestDetails(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.authSecret } },
        JSON.stringify({
          id: message.id,
          title: message.title,
          body: message.body,
          link: message.link,
        }),
        {
          vapidDetails: { subject: this.subject, ...this.keys },
          TTL: FRESH_MS / 1000,
          urgency: 'high',
        },
      );
      const response = await this.send(request.endpoint, {
        method: 'POST',
        headers: request.headers as Record<string, string>,
        body: new Uint8Array(request.body!),
        redirect: 'error',
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (response.ok) {
        await prisma.pushDevice.updateMany({
          where: { id: device.id },
          data: { lastSentAt: new Date() },
        });
        return 'sent';
      }
      // Alerts were turned off in the browser, or belong to an older push identity.
      if ([403, 404, 410].includes(response.status)) {
        await prisma.pushDevice.deleteMany({ where: { id: device.id } });
        return 'gone';
      }
      logger.warn({ status: response.status }, 'Push service refused an alert');
      return 'failed';
    } catch (error) {
      logger.warn({ err: error }, 'An alert could not be sent');
      return 'failed';
    }
  }
}
