import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { AppContext } from '../context.ts';
import { isUniqueConstraintError } from '../lib/prisma.ts';
import { AppError } from '../utils/errors.ts';

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
const KEY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
export const IDEMPOTENCY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * For a change sent with an Idempotency-Key (the offline queue sends one with every change):
 * the first request runs and its response is kept; the same key again replays that response
 * instead of applying the change twice. Keys belong to one signed-in person. Server errors are
 * not kept, so a retry can succeed.
 */
export function idempotency(ctx: AppContext): RequestHandler {
  return async (req, res, next) => {
    const key = req.get(IDEMPOTENCY_HEADER);
    if (!key || req.method === 'GET' || req.method === 'HEAD' || !req.auth) return next();
    if (!KEY_PATTERN.test(key)) {
      return next(
        AppError.invalidField(IDEMPOTENCY_HEADER, 'Use 16 to 64 letters, digits, - or _'),
      );
    }
    const userId = req.auth.user.id;
    const path = req.originalUrl.slice(0, 255);
    const requestHash = createHash('sha256')
      .update(`${req.method} ${path}\n${JSON.stringify(req.body ?? null)}`)
      .digest('hex');
    const prisma = ctx.prisma;

    let id: string;
    try {
      id = (
        await prisma.idempotencyKey.create({
          data: { userId, key, method: req.method, path, requestHash },
          select: { id: true },
        })
      ).id;
    } catch (error) {
      if (!isUniqueConstraintError(error)) return next(error);
      const seen = await prisma.idempotencyKey.findUnique({
        where: { userId_key: { userId, key } },
      });
      if (!seen)
        return next(AppError.conflict('This change is being saved. Try again in a moment.'));
      if (seen.requestHash !== requestHash) {
        return next(AppError.conflict('This change key was already used for a different change.'));
      }
      if (seen.statusCode === null) {
        return next(AppError.conflict('This change is being saved. Try again in a moment.'));
      }
      res.setHeader('Idempotent-Replayed', 'true');
      res.status(seen.statusCode);
      if (seen.response === null) return res.end();
      return res.type('application/json').send(seen.response);
    }

    let body: unknown;
    const json = res.json.bind(res);
    res.json = (value: unknown) => {
      body = value;
      return json(value);
    };
    res.on('finish', () => {
      const write =
        res.statusCode >= 500
          ? prisma.idempotencyKey.delete({ where: { id } })
          : prisma.idempotencyKey.update({
              where: { id },
              data: {
                statusCode: res.statusCode,
                response: body === undefined ? null : JSON.stringify(body),
              },
            });
      write.catch((error: unknown) =>
        ctx.logger.error({ err: error }, 'Could not store an idempotent response'),
      );
    });
    next();
  };
}
