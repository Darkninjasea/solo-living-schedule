import { pino, type Logger } from 'pino';
import type { AppConfig } from '../config/env.ts';

/** Paths that must never reach logs. */
export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.passwordHash',
  '*.token',
  '*.setupToken',
];

export function createLogger(
  config: Pick<AppConfig, 'logLevel' | 'isProduction' | 'nodeEnv'>,
): Logger {
  const pretty = !config.isProduction && config.nodeEnv !== 'test' && process.stdout.isTTY;
  return pino({
    level: config.logLevel,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    base: { app: 'solo-living-schedule' },
    timestamp: pino.stdTimeFunctions.isoTime,
    ...(pretty
      ? {
          transport: {
            target: 'pino-pretty',
            options: { colorize: true, translateTime: 'SYS:standard' },
          },
        }
      : {}),
  });
}

export type { Logger };
