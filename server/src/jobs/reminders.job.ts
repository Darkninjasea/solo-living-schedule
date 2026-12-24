import type { AppContext } from '../context.ts';
import type { Services } from '../services/index.ts';

export const REMINDERS_JOB = 'reminders';
const EVERY_MINUTE = 60_000;

/**
 * Creates reminder and overdue notifications once a minute.
 * Each run covers (cursor, now], always re-scanning the last 15 minutes so reminders for items
 * created just before their reminder time are still sent; dedupe keys prevent duplicates.
 * After downtime the run catches up on at most the last 24 hours.
 */
export function runRemindersOnce(services: Services, now?: Date) {
  return services.jobs.run(REMINDERS_JOB, (window) => services.reminders.dispatch(window), {
    minLookbackMs: 15 * 60_000,
    maxLookbackMs: 24 * 60 * 60_000,
    lockMs: 2 * 60_000,
    now,
  });
}

/** Sends whatever is new to people's phones and computers; safe to run at any time. */
export async function deliverAlertsOnce(ctx: AppContext, services: Services): Promise<void> {
  try {
    const { sent } = await services.push.deliver();
    if (sent > 0) ctx.logger.info({ sent }, 'Alerts sent to devices');
  } catch (error) {
    ctx.logger.error({ err: error }, 'Alerts could not be sent');
  }
}

export function startRemindersJob(
  ctx: AppContext,
  services: Services,
  intervalMs: number = EVERY_MINUTE,
): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const outcome = await runRemindersOnce(services);
      if (outcome.status === 'succeeded') {
        const result = outcome.result as { created: number };
        if (result.created > 0)
          ctx.logger.info({ created: result.created }, 'Reminder notifications created');
      }
      await deliverAlertsOnce(ctx, services);
    } catch (error) {
      ctx.logger.error({ err: error }, 'Reminder job crashed');
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
