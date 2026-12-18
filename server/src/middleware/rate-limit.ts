import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AppConfig } from '../config/env.ts';
import { AppError } from '../utils/errors.ts';

export interface RateLimiters {
  global: RequestHandler;
  /** Strict limiter for credential endpoints (login, setup, password change). */
  auth: RequestHandler;
  /** Health Checker requests, which may call a paid AI provider. */
  ai: RequestHandler;
}

const passThrough: RequestHandler = (_req, _res, next) => next();

export function createRateLimiters(config: AppConfig): RateLimiters {
  if (!config.rateLimit.enabled) return { global: passThrough, auth: passThrough, ai: passThrough };

  const handler: RequestHandler = (_req, _res, next) => {
    next(
      new AppError(
        429,
        'RATE_LIMITED',
        'Too many requests. Please slow down and try again shortly.',
      ),
    );
  };

  return {
    global: rateLimit({
      windowMs: 60 * 1000,
      limit: config.rateLimit.globalPerMinute,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler,
    }),
    auth: rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: config.rateLimit.authPer15Min,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler,
    }),
    ai: rateLimit({
      windowMs: 10 * 60 * 1000,
      limit: 20,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler,
    }),
  };
}
