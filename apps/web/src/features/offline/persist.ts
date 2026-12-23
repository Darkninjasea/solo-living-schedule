import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import type { Query } from '@tanstack/react-query';

/**
 * What this device keeps for offline viewing: the day-to-day screens only. Health, sleep,
 * money, reports and AI conversations are never written to the device's storage.
 */
const OFFLINE_ROOTS = new Set([
  'auth',
  'settings',
  'dashboard',
  'occurrences',
  'tasks',
  'task-categories',
  'notifications',
  'command-center',
  'notes',
  'habits',
  'household',
]);

export const CACHE_KEY = 'sls.offline-cache';
/** Saved screens older than this are not shown. */
export const CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

/**
 * "Signed out" and "needs setting up" are never saved: read back moments after signing in, they
 * would send the person to the sign-in page and drop the address they opened.
 */
export function shouldKeepOffline(query: Pick<Query, 'queryKey' | 'state'>): boolean {
  const root = query.queryKey[0];
  const data = query.state.data as { setupRequired?: boolean } | null | undefined;
  if (root === 'auth' && (!data || data.setupRequired === true)) return false;
  return typeof root === 'string' && OFFLINE_ROOTS.has(root) && query.state.status === 'success';
}

function storage(): Storage | undefined {
  try {
    localStorage.getItem('sls.probe');
    return localStorage;
  } catch {
    return undefined;
  }
}

export const persister = createSyncStoragePersister({
  storage: storage(),
  key: CACHE_KEY,
  throttleTime: 2_000,
});

/** A new app version starts with an empty cache (the shapes may have changed). */
export const CACHE_BUSTER = typeof __SLS_BUILD_ID__ === 'string' ? __SLS_BUILD_ID__ : 'dev';

/** Forgets the saved screens: on sign-out, and when the session turns out to be over. */
export function clearOfflineCache(): void {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    // nothing saved
  }
}
