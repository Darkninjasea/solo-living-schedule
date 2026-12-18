import type { AppContext } from '../context.ts';
import type { Services } from '../services/index.ts';

export const BACKUP_JOB = 'backups';
const EVERY_15_MINUTES = 15 * 60_000;

/** One check for due automatic backups, under the job runner's lease so only one server runs it. */
export function runBackupsOnce(services: Services, now?: Date) {
  return services.jobs.run(BACKUP_JOB, () => services.backup.runDue(now ?? new Date()), {
    lockMs: 30 * 60_000,
    attempts: 1,
    now,
  });
}

export function startBackupJob(
  ctx: AppContext,
  services: Services,
  intervalMs = EVERY_15_MINUTES,
): () => void {
  if (!ctx.config.backup.key) {
    ctx.logger.warn(
      'Automatic backups are off: set BACKUP_KEY (32 random bytes, base64) to turn them on',
    );
    return () => undefined;
  }
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const outcome = await runBackupsOnce(services);
      if (outcome.status === 'succeeded') {
        const { made, failed } = outcome.result as { made: number; failed: number };
        if (made > 0 || failed > 0) ctx.logger.info({ made, failed }, 'Automatic backups');
      }
    } catch (error) {
      ctx.logger.error({ err: error }, 'Backup job crashed');
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
