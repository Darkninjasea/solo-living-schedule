import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { ApiErrorBody } from '@sls/shared';
import type { AppContext } from '../context.ts';
import { Prisma } from '../lib/prisma.ts';
import { AppError } from '../utils/errors.ts';

export const apiNotFound: RequestHandler = (req) => {
  throw AppError.notFound(`No API route for ${req.method} ${req.originalUrl.split('?')[0]}`);
};

interface BodyParserError extends Error {
  type?: string;
  status?: number;
}

export function toAppError(error: unknown): AppError | null {
  if (error instanceof AppError) return error;

  const bodyError = error as BodyParserError;
  if (bodyError?.type === 'entity.parse.failed')
    return AppError.badRequest('Request body is not valid JSON');
  if (bodyError?.type === 'entity.too.large') {
    return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  }
  if (bodyError?.type === 'encoding.unsupported' || bodyError?.type === 'charset.unsupported') {
    return AppError.badRequest('Unsupported request encoding');
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002')
      return AppError.conflict('A record with these details already exists');
    if (error.code === 'P2025') return AppError.notFound('Record not found');
    // V2 Phase 6: two more that a busy shared workspace can hit.
    if (error.code === 'P2003') {
      return AppError.conflict('Something this refers to was just removed. Refresh and try again.');
    }
    if (error.code === 'P2034') {
      return new AppError(
        503,
        'SERVICE_UNAVAILABLE',
        'Two changes collided. Please try again.',
        undefined,
        { 'Retry-After': '1' },
      );
    }
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return new AppError(
      503,
      'SERVICE_UNAVAILABLE',
      'The database is unavailable. Please try again shortly.',
    );
  }
  return null;
}

/** Centralised error handler: consistent JSON errors, no internal details leaked. */
export function errorHandler(ctx: AppContext): ErrorRequestHandler {
  return (error, req, res, next) => {
    if (res.headersSent) return next(error);

    const appError = toAppError(error);
    const requestId =
      typeof req.id === 'string' || typeof req.id === 'number' ? String(req.id) : undefined;

    if (!appError || appError.status >= 500) {
      (req.log ?? ctx.logger).error({ err: error }, 'Unhandled error while processing request');
    }

    const status = appError?.status ?? 500;
    const body: ApiErrorBody = {
      error: {
        code: appError?.code ?? 'INTERNAL_ERROR',
        message: appError?.message ?? 'Something went wrong on our side. Please try again.',
        ...(appError?.details ? { details: appError.details } : {}),
        ...(appError?.extra ?? {}),
        ...(requestId ? { requestId } : {}),
      },
    };

    if (appError?.headers) res.set(appError.headers);
    res.status(status).json(body);
  };
}
