import { SPACE_HEADER, type Space } from '@sls/shared';

/**
 * V2: which life the app is showing. "personal" is the signed-in person's own records;
 * "workspace" is their partner's workspace, where they help as the partner. Every request
 * says which one it is for (header x-sls-space), and the server checks it each time.
 */
const KEY = 'sls.space';
const listeners = new Set<(space: Space) => void>();

function read(): Space {
  try {
    return localStorage.getItem(KEY) === 'workspace' ? 'workspace' : 'personal';
  } catch {
    return 'personal';
  }
}

let current: Space = read();

export function getSpace(): Space {
  return current;
}

export function setSpace(space: Space): void {
  if (space === current) return;
  current = space;
  try {
    if (space === 'workspace') localStorage.setItem(KEY, space);
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: the choice lasts for this page only */
  }
  for (const fn of listeners) fn(space);
}

export function onSpaceChange(fn: (space: Space) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Headers for a request made in the given space (the current one by default). */
export function spaceHeaders(space: Space = current): Record<string, string> {
  return space === 'workspace' ? { [SPACE_HEADER]: 'workspace' } : {};
}
