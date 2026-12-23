import { API_PREFIX, CSRF_HEADER, type ApiErrorBody } from '@sls/shared';
import { outbox, type QueuedChange, type QueuedKind } from '../features/offline/outbox';
import { ApiError } from './api-error';
import { getSpace, setSpace, spaceHeaders } from './space';

export { ApiError };

/** Thrown when a change was kept on this device to send later, instead of an error. */
export class QueuedOfflineError extends Error {
  constructor(public readonly change: QueuedChange) {
    super(
      "You're offline. The change is saved on this device and will be sent when you reconnect.",
    );
    this.name = 'QueuedOfflineError';
  }
}

export const isQueuedOffline = (e: unknown): e is QueuedOfflineError =>
  e instanceof QueuedOfflineError;

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

let csrfToken: string | null = null;
let csrfRequest: Promise<string> | null = null;

async function fetchCsrfToken(): Promise<string> {
  csrfRequest ??= (async () => {
    try {
      const res = await fetch(`${API_PREFIX}/auth/csrf`, { credentials: 'same-origin' });
      if (!res.ok)
        throw new ApiError(res.status, 'SERVICE_UNAVAILABLE', 'Could not start a secure session');
      const body = (await res.json()) as { csrfToken: string };
      csrfToken = body.csrfToken;
      return body.csrfToken;
    } finally {
      csrfRequest = null;
    }
  })();
  return csrfRequest;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOptions {
  method?: Method;
  body?: unknown;
  signal?: AbortSignal;
  /**
   * A change that may wait in the offline queue. It always carries an Idempotency-Key, so a
   * resend after a lost response is applied once.
   */
  queue?: { kind: QueuedKind; label: string };
  /** V2: send in this space instead of the current one (joining and leaving use "personal"). */
  space?: 'personal' | 'workspace';
}

const UNREACHABLE_MESSAGE = "Can't reach the server. Check that it is running, then try again.";

/**
 * Money is recorded once: while a change is being saved, the same change sent again (a double
 * press, Enter held down) joins the first request instead of adding a second record.
 */
const MONEY_PATHS = /^\/(finance|bills|budgets|savings|shared-expenses)(\/|$)/;
const inFlight = new Map<string, Promise<unknown>>();

/**
 * JSON request to /api/v1. Sends the CSRF token on state-changing requests, refreshes it
 * once if the server reports it stale, and keeps the latest token the server issues.
 */
export function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body } = options;
  if (method === 'GET' || !MONEY_PATHS.test(path)) return request<T>(path, options);
  const id = `${method} ${path} ${JSON.stringify(body ?? null)}`;
  const running = inFlight.get(id);
  if (running) return running as Promise<T>;
  const sent = request<T>(path, options).finally(() => inFlight.delete(id));
  inFlight.set(id, sent);
  return sent;
}

async function request<T>(path: string, options: RequestOptions): Promise<T> {
  const { method = 'GET', body, signal, queue, space } = options;
  // The Claude edition has no server: the same requests are answered inside the page.
  if (__SLS_TARGET__ === 'claude') {
    const { localApi } = await import('../local/router');
    return localApi<T>(path, { method, body });
  }
  const mutating = method !== 'GET';
  const key = queue && mutating ? newKey() : null;
  const enqueue = () => {
    const change = outbox.add({
      id: key!,
      kind: queue!.kind,
      method: method as QueuedChange['method'],
      path,
      body,
      label: queue!.label,
      // Sent later to the same life it was made in, even if the person switches meanwhile.
      space: getSpace(),
    });
    return change ? new QueuedOfflineError(change) : null;
  };
  if (key && typeof navigator !== 'undefined' && navigator.onLine === false) {
    const queued = enqueue();
    if (queued) throw queued;
  }

  const send = async (): Promise<Response> => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...spaceHeaders(space ?? getSpace()),
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (key) headers['Idempotency-Key'] = key;
    if (mutating) {
      try {
        headers[CSRF_HEADER] = csrfToken ?? (await fetchCsrfToken());
      } catch (error) {
        const queued = key ? enqueue() : null;
        if (queued) throw queued;
        throw error;
      }
    }
    try {
      return await fetch(`${API_PREFIX}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
        signal,
      });
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error;
      const queued = key ? enqueue() : null;
      if (queued) throw queued;
      throw new ApiError(0, 'SERVICE_UNAVAILABLE', UNREACHABLE_MESSAGE);
    }
  };

  let res = await send();

  if (res.status === 403 && mutating) {
    const peek = (await res
      .clone()
      .json()
      .catch(() => null)) as ApiErrorBody | null;
    if (peek?.error?.code === 'CSRF_INVALID') {
      csrfToken = null;
      res = await send();
    }
  }

  if (res.status === 204) return undefined as T;

  const data = (await res.json().catch(() => null)) as
    (ApiErrorBody & { csrfToken?: string }) | null;

  if (!res.ok) {
    const error = data?.error;
    // The partnership ended while the app was showing the partner's workspace: go home.
    if (error?.code === 'WORKSPACE_UNAVAILABLE') setSpace('personal');
    if (!error) {
      throw new ApiError(
        res.status,
        res.status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST',
        UNREACHABLE_MESSAGE,
      );
    }
    throw new ApiError(res.status, error.code, error.message, error.details ?? [], {
      conflicts: error.conflicts,
      conflictCount: error.conflictCount,
      duplicateOf: error.duplicateOf,
      suggestions: error.suggestions,
    });
  }

  if (data && typeof data.csrfToken === 'string') csrfToken = data.csrfToken;
  return data as T;
}

/** A request that returns a file (backups). Errors arrive as JSON like any other request. */
export async function apiBlob(
  path: string,
  options: { method?: Method; body?: unknown } = {},
): Promise<Blob> {
  const { method = 'GET', body } = options;
  const headers: Record<string, string> = { ...spaceHeaders() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers[CSRF_HEADER] = csrfToken ?? (await fetchCsrfToken());
  let res: Response;
  try {
    res = await fetch(`${API_PREFIX}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'SERVICE_UNAVAILABLE', UNREACHABLE_MESSAGE);
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(
      res.status,
      data?.error?.code ?? 'INTERNAL_ERROR',
      data?.error?.message ?? 'The download failed. Please try again.',
      data?.error?.details ?? [],
    );
  }
  return res.blob();
}

/** GET that returns text (CSV exports). */
export async function apiText(path: string): Promise<string> {
  if (__SLS_TARGET__ === 'claude') {
    const { localApi } = await import('../local/router');
    return localApi<string>(path);
  }
  let res: Response;
  try {
    res = await fetch(`${API_PREFIX}${path}`, {
      credentials: 'same-origin',
      headers: spaceHeaders(),
    });
  } catch {
    throw new ApiError(0, 'SERVICE_UNAVAILABLE', UNREACHABLE_MESSAGE);
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(
      res.status,
      data?.error?.code ?? 'INTERNAL_ERROR',
      data?.error?.message ?? 'The export failed. Please try again.',
      data?.error?.details ?? [],
    );
  }
  return res.text();
}

/** Sends one change from the offline queue, with its own Idempotency-Key. */
export async function sendQueued(
  change: QueuedChange,
): Promise<{ status: number; message?: string }> {
  const attempt = async () => {
    const res = await fetch(`${API_PREFIX}${change.path}`, {
      method: change.method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...spaceHeaders(change.space ?? 'personal'),
        'Idempotency-Key': change.id,
        [CSRF_HEADER]: csrfToken ?? (await fetchCsrfToken()),
      },
      body: change.body !== undefined ? JSON.stringify(change.body) : undefined,
      credentials: 'same-origin',
    });
    const data = (await res.json().catch(() => null)) as
      (ApiErrorBody & { csrfToken?: string }) | null;
    if (data && typeof data.csrfToken === 'string') csrfToken = data.csrfToken;
    return { res, data };
  };
  let { res, data } = await attempt();
  if (res.status === 403 && data?.error?.code === 'CSRF_INVALID') {
    csrfToken = null;
    ({ res, data } = await attempt());
  }
  return { status: res.status, message: data?.error?.message };
}

export function resetCsrfToken(): void {
  csrfToken = null;
}

export function errorMessage(
  error: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  if (error instanceof ApiError || error instanceof QueuedOfflineError) return error.message;
  return fallback;
}
