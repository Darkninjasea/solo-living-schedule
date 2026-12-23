/**
 * Where to go after signing in: the page the visitor originally asked for, if it is a
 * same-site path (never an external URL, never back to the auth pages).
 */
export function postLoginPath(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from;
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//')) return '/';
  if (
    ['/login', '/setup', '/register', '/welcome', '/forgot-password', '/reset-password'].includes(
      from.split('?')[0]!,
    )
  ) {
    return '/';
  }
  return from;
}
