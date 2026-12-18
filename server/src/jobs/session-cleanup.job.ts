import type { AppContext } from '../context.ts';
import { IDEMPOTENCY_TTL_MS } from '../middleware/idempotency.ts';
import type { SessionService } from '../services/session.service.ts';

const ONE_HOUR = 60 * 60 * 1000;

/**
 * Periodically removes expired and idle sessions. Safe to run on several instances:
 * the delete is idempotent. Returns a function that stops the job.
 *
 * Phase 6 replaces ad-hoc intervals with the database-backed automation engine.
 */
export function startSessionCleanupJob(
  ctx: AppContext,
  sessions: SessionService,
  intervalMs: number = ONE_HOUR,
): () => void {
  const run = async () => {
    try {
      const removed = await sessions.purgeExpired();
      if (removed > 0) ctx.logger.info({ removed }, 'Purged expired sessions');
      // Offline-queue keys are only needed while a device might still resend a change.
      await ctx.prisma.idempotencyKey.deleteMany({
        where: { createdAt: { lt: new Date(Date.now() - IDEMPOTENCY_TTL_MS) } },
      });
    } catch (error) {
      ctx.logger.error({ err: error }, 'Session cleanup job failed');
    }
  };

  void run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
