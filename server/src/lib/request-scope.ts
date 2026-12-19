import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Who a request is for, available to services without threading it through every call.
 * Set once per request by accessLoader; background jobs run without one (owner rules).
 */
export interface RequestScope {
  role: 'OWNER' | 'PARTNER';
  actorId: string;
  ownerId: string;
  /** The signed-in person is a partner in someone else's workspace (they may be in their own space now). */
  isPartnerElsewhere: boolean;
}

const storage = new AsyncLocalStorage<RequestScope>();

export function runWithScope<T>(scope: RequestScope, fn: () => T): T {
  return storage.run(scope, fn);
}

export function currentScope(): RequestScope | undefined {
  return storage.getStore();
}

export type Visibility = 'PRIVATE' | 'SHARED';

/**
 * Where-clause fragment for schedules and tasks: a partner working in someone's workspace sees
 * only what is shared with them. Everyone else (and background jobs) sees their own records.
 * Spread it into every query that reads, changes or deletes those records.
 */
export function visibleToCaller(): { visibility?: Visibility } {
  return storage.getStore()?.role === 'PARTNER' ? { visibility: 'SHARED' } : {};
}

/**
 * Visibility for a new schedule or task when the form doesn't say. What a partner adds in the
 * owner's workspace is always shared; an owner's own records are shared with their partner by
 * default; someone who is a partner elsewhere keeps their own records private by default.
 */
export function defaultVisibility(requested?: Visibility | null): Visibility {
  const scope = storage.getStore();
  if (scope?.role === 'PARTNER') return 'SHARED';
  if (requested) return requested;
  return scope?.isPartnerElsewhere ? 'PRIVATE' : 'SHARED';
}

/** Only the owner of the records decides who sees them. */
export function mayChangeVisibility(): boolean {
  return storage.getStore()?.role !== 'PARTNER';
}
