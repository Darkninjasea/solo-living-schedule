/** A new version was deployed and an old page asked for a file that's gone: reload, once. */
const RELOADED_KEY = 'sls:reloaded-for-update';
export function isStaleChunkError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|error loading dynamically imported module/i.test(
    text,
  );
}
export function reloadForUpdateOnce(): boolean {
  try {
    if (sessionStorage.getItem(RELOADED_KEY)) return false;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    // No storage: reload anyway; the boundary shows the message if it happens again.
  }
  window.location.reload();
  return true;
}
