import type { AppContext } from '../context.ts';
import type { Services } from '../services/index.ts';

export const AUTOMATIONS_JOB = 'automations';
const EVERY_MINUTE = 60_000;

/**
 * One tick of the automation engine, under the job runner's lease lock so two server
 * instances never run it at once. The engine itself keeps per-run state (run keys, attempts,
 * backoff and catch-up), so the window is not used.
 */
export function runAutomationsOnce(services: Services, now?: Date) {
  return services.jobs.run(
    AUTOMATIONS_JOB,
    () => services.intelligence.automations.runDue(now ?? new Date()),
    { lockMs: 5 * 60_000, attempts: 1, now },
  );
}

export function startAutomationsJob(
  ctx: AppContext,
  services: Services,
  intervalMs: number = EVERY_MINUTE,
): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const outcome = await runAutomationsOnce(services);
      if (outcome.status === 'succeeded') {
        const { ran, failed } = outcome.result as { ran: number; failed: number };
        if (ran > 0) ctx.logger.info({ ran, failed }, 'Automations ran');
      }
    } catch (error) {
      ctx.logger.error({ err: error }, 'Automation job crashed');
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
