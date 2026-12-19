import type { ApiErrorBody, ApiErrorCode } from '@sls/shared';

/** Error thrown for any non-2xx API response (or when the server cannot be reached). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode,
    message: string,
    public readonly details: Array<{ path: string; message: string }> = [],
    /** Structured extras: schedule conflicts, duplicate ids. */
    public readonly extra: Pick<
      ApiErrorBody['error'],
      'conflicts' | 'conflictCount' | 'duplicateOf' | 'suggestions'
    > = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Field errors keyed by field path, for forms. */
  fieldErrors(): Record<string, string> {
    const result: Record<string, string> = {};
    for (const detail of this.details) result[detail.path] ??= detail.message;
    return result;
  }
}
