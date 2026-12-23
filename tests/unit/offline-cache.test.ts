import type { Query } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { shouldKeepOffline } from '../../apps/web/src/features/offline/persist';

const query = (queryKey: string[], data: unknown, status = 'success') =>
  ({ queryKey, state: { status, data } }) as unknown as Query;

describe('what is saved for offline use', () => {
  it('saves the signed-in person, never a signed-out state', () => {
    expect(shouldKeepOffline(query(['auth', 'me'], { user: {} }))).toBe(true);
    expect(shouldKeepOffline(query(['auth', 'me'], null))).toBe(false);
    expect(shouldKeepOffline(query(['auth', 'setup-status'], { setupRequired: true }))).toBe(false);
    expect(shouldKeepOffline(query(['auth', 'setup-status'], { setupRequired: false }))).toBe(true);
  });

  it('keeps day-to-day screens and leaves out private ones', () => {
    expect(shouldKeepOffline(query(['tasks'], []))).toBe(true);
    expect(shouldKeepOffline(query(['finance'], {}))).toBe(false);
    expect(shouldKeepOffline(query(['tasks'], undefined, 'error'))).toBe(false);
  });
});
