import type { ApiErrorCode } from '@sls/shared';

export interface ValidationDetail {
  path: string;
  message: string;
}

/** An expected, client-facing error. Anything else is treated as an internal error. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode,
    message: string,
    public readonly details?: ValidationDetail[],
    public readonly headers?: Record<string, string>,
    /** Extra structured fields merged into the error body (e.g. schedule conflicts). */
    public readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static badRequest(message = 'Bad request') {
    return new AppError(400, 'BAD_REQUEST', message);
  }
  static validation(details: ValidationDetail[], message = 'Some fields are invalid') {
    return new AppError(400, 'VALIDATION_ERROR', message, details);
  }
  static unauthenticated(message = 'Please sign in to continue') {
    return new AppError(401, 'UNAUTHENTICATED', message);
  }
  static invalidCredentials() {
    return new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password');
  }
  static forbidden(message = 'You do not have permission to do that') {
    return new AppError(403, 'FORBIDDEN', message);
  }
  static csrf() {
    return new AppError(403, 'CSRF_INVALID', 'Your security token expired. Please retry.');
  }
  static notFound(message = 'Not found') {
    return new AppError(404, 'NOT_FOUND', message);
  }
  static conflict(message: string) {
    return new AppError(409, 'CONFLICT', message);
  }
  static invalidField(path: string, message: string) {
    return new AppError(400, 'VALIDATION_ERROR', message, [{ path, message }]);
  }
  static locked(retryAfterSeconds: number) {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    return new AppError(
      423,
      'ACCOUNT_LOCKED',
      `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      undefined,
      { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterSeconds))) },
    );
  }
}
