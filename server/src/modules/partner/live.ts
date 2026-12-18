import type { Request, Response, Router } from 'express';
import { Router as createRouter } from 'express';
import type { Logger } from 'pino';
import { getAccess } from './access.ts';

/** What changed, so open screens refetch only what they show. */
export type LiveTopic =
  'schedules' | 'tasks' | 'notes' | 'messages' | 'notifications' | 'workspace' | 'finance';

export interface LiveEvent {
  topic: LiveTopic;
  /** Who made the change; a screen ignores its own changes (it already updated). */
  actorId: string;
}

interface Connection {
  userId: string;
  res: Response;
}

const HEARTBEAT_MS = 25_000;

/**
 * Real-time sync for the shared workspace over Server-Sent Events: one long-lived response per
 * open app, authenticated by the normal session cookie. Events carry no record data, only
 * which area changed, so nothing private travels this way; the client refetches with its own
 * permissions. Works for one server instance (the supported deployment).
 */
export class LiveHub {
  private readonly byWorkspace = new Map<string, Set<Connection>>();

  constructor(private readonly logger: Logger) {}

  publish(workspaceId: string, event: LiveEvent, onlyUserId?: string) {
    const connections = this.byWorkspace.get(workspaceId);
    if (!connections) return;
    const payload = `event: change\ndata: ${JSON.stringify(event)}\n\n`;
    for (const c of connections) {
      if (onlyUserId && c.userId !== onlyUserId) continue;
      c.res.write(payload);
    }
  }

  /** Ends a person's open streams at once (used when the partner's access is removed). */
  disconnectUser(userId: string) {
    for (const connections of this.byWorkspace.values()) {
      for (const c of connections) {
        if (c.userId === userId) {
          c.res.write('event: revoked\ndata: {}\n\n');
          c.res.end();
          connections.delete(c);
        }
      }
    }
  }

  connections(workspaceId: string): number {
    return this.byWorkspace.get(workspaceId)?.size ?? 0;
  }

  router(): Router {
    const router = createRouter();
    router.get('/', (req: Request, res: Response) => {
      const access = getAccess(req);
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();
      res.write('retry: 5000\n\n');
      res.write(`event: ready\ndata: ${JSON.stringify({ role: access.role })}\n\n`);

      const connection: Connection = { userId: access.actorId, res };
      const set = this.byWorkspace.get(access.workspaceId) ?? new Set<Connection>();
      set.add(connection);
      this.byWorkspace.set(access.workspaceId, set);

      const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), HEARTBEAT_MS);
      heartbeat.unref();
      req.on('close', () => {
        clearInterval(heartbeat);
        set.delete(connection);
        if (set.size === 0) this.byWorkspace.delete(access.workspaceId);
      });
      this.logger.debug({ workspace: access.workspaceId }, 'Live updates connected');
    });
    return router;
  }
}
