import { randomUUID } from 'node:crypto';
import type { AppContext } from '../context.ts';

export interface JobWindow {
  /** Exclusive lower bound of the period this run covers. */
  from: Date;
  /** Inclusive upper bound (the run's "now"). */
  to: Date;
}

export interface JobOptions {
  /** How long the lease lock lasts; another instance can take over after it expires. */
  lockMs?: number;
  /** Never look further back than this after downtime (avoids a flood of stale reminders). */
  maxLookbackMs?: number;
  /** Always re-scan at least this far back; idempotent jobs use it to catch late-created items. */
  minLookbackMs?: number;
  /** Attempts within one run before the run is recorded as failed. */
  attempts?: number;
  /** Base delay between attempts (doubles each time). */
  retryDelayMs?: number;
  now?: Date;
}

export type JobOutcome =
  | { status: 'succeeded'; window: JobWindow; result: unknown }
  | { status: 'locked' }
  | { status: 'failed'; window: JobWindow; error: string };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs named background jobs safely:
 *  - a lease lock in scheduled_jobs so two server instances never run the same job at once;
 *  - a cursor, advanced only after success, so a failed or missed run is covered by the next one
 *    (recovery after crashes or downtime, bounded by maxLookbackMs);
 *  - retries with exponential backoff inside a run, and failure tracking for monitoring.
 * The job function must be idempotent: windows can overlap.
 */
export class JobRunner {
  readonly instanceId = randomUUID();

  constructor(private readonly ctx: AppContext) {}

  async run<T>(
    name: string,
    job: (window: JobWindow) => Promise<T>,
    options: JobOptions = {},
  ): Promise<JobOutcome> {
    const {
      lockMs = 5 * 60_000,
      maxLookbackMs = 24 * 60 * 60_000,
      minLookbackMs = 0,
      attempts = 3,
      retryDelayMs = 250,
    } = options;
    const now = options.now ?? new Date();
    const { prisma } = this.ctx;

    await prisma.scheduledJob.upsert({ where: { name }, create: { name }, update: {} });
    const acquired = await prisma.scheduledJob.updateMany({
      where: { name, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
      data: {
        lockedUntil: new Date(now.getTime() + lockMs),
        lockedBy: this.instanceId,
        lastStartedAt: now,
      },
    });
    if (acquired.count === 0) return { status: 'locked' };

    const state = await prisma.scheduledJob.findUniqueOrThrow({ where: { name } });
    const floor = now.getTime() - maxLookbackMs;
    const cursor = state.cursor?.getTime() ?? now.getTime() - Math.max(minLookbackMs, 60_000);
    const fromMs = Math.max(floor, Math.min(cursor, now.getTime() - minLookbackMs));
    const window: JobWindow = { from: new Date(fromMs), to: now };

    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const result = await job(window);
        await prisma.scheduledJob.updateMany({
          where: { name, lockedBy: this.instanceId },
          data: {
            cursor: now,
            lastSucceededAt: new Date(),
            lastError: null,
            consecutiveFailures: 0,
            lockedUntil: null,
            lockedBy: null,
          },
        });
        return { status: 'succeeded', window, result };
      } catch (error) {
        lastError = error;
        this.ctx.logger.warn({ err: error, job: name, attempt }, 'Background job attempt failed');
        if (attempt < attempts) await sleep(retryDelayMs * 2 ** (attempt - 1));
      }
    }

    const message = lastError instanceof Error ? lastError.message : String(lastError);
    await prisma.scheduledJob
      .updateMany({
        where: { name, lockedBy: this.instanceId },
        data: {
          lastFailedAt: new Date(),
          lastError: message.slice(0, 1000),
          consecutiveFailures: { increment: 1 },
          lockedUntil: null,
          lockedBy: null,
        },
      })
      .catch((error: unknown) =>
        this.ctx.logger.error({ err: error, job: name }, 'Could not record job failure'),
      );
    this.ctx.logger.error(
      { err: lastError, job: name },
      'Background job failed; the next run will retry this window',
    );
    return { status: 'failed', window, error: message };
  }
}
