/**
 * Where the Claude edition keeps its data.
 *
 * - `createClaudeBackend` uses the artifact's `db` capability. Everything lives under the
 *   viewer's own `data/users/<id>/` subtree, which Claude keeps private to that person (not even
 *   the artifact's owner can read another viewer's subtree).
 * - `createBrowserBackend` keeps the same documents in localStorage. It exists for local
 *   development and automated tests of the Claude build; it is never used inside Claude.
 */
import type { Json } from './records';
import { ON_DEVICE } from './edition';

export type CollectionName =
  | 'schedules'
  | 'tasks'
  | 'notifications'
  | 'steplogs'
  | 'transactions'
  | 'bills'
  | 'budgets'
  | 'savings'
  | 'recipes'
  | 'foods'
  | 'foodlogs'
  | 'waterlogs'
  | 'nutritiontargets'
  | 'mealplans'
  | 'shoppinglists'
  | 'inventory'
  | 'chores'
  | 'chorelog'
  | 'habits'
  | 'habitlog'
  | 'goals'
  | 'goallog'
  | 'sleeplogs'
  | 'sleepgoal'
  | 'sleepreminders'
  | 'sleepimports'
  | 'healthrecords'
  | 'healthreadings'
  | 'healthprofile'
  | 'healthchecks'
  | 'aistate'
  | 'automationrules'
  | 'automationlogs'
  | 'weeklyreports'
  | 'aiconversations'
  | 'photoanalyses';
export const COLLECTIONS: readonly CollectionName[] = [
  'schedules',
  'tasks',
  'notifications',
  'steplogs',
  'transactions',
  'bills',
  'budgets',
  'savings',
  'recipes',
  'foods',
  'foodlogs',
  'waterlogs',
  'nutritiontargets',
  'mealplans',
  'shoppinglists',
  'inventory',
  'chores',
  'chorelog',
  'habits',
  'habitlog',
  'goals',
  'goallog',
  'sleeplogs',
  'sleepgoal',
  'sleepreminders',
  'sleepimports',
  'healthrecords',
  'healthreadings',
  'healthprofile',
  'healthchecks',
  'aistate',
  'automationrules',
  'automationlogs',
  'weeklyreports',
  'aiconversations',
  'photoanalyses',
];

/** One empty map or record per collection. */
export function perCollection<T>(make: () => T): Record<CollectionName, T> {
  return Object.fromEntries(COLLECTIONS.map((n) => [n, make()])) as Record<CollectionName, T>;
}
export type WriteTarget = CollectionName | 'profile';

export interface Identity {
  id: string;
  /** The person's name as Claude knows it; may be empty. Never stored. */
  name: string;
}

export type StorageErrorKind = 'unavailable' | 'quota' | 'revoked' | 'invalid';

export class StorageError extends Error {
  constructor(
    public readonly kind: StorageErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'StorageError';
  }
}

export interface StorageListener {
  collection(name: CollectionName, docs: Json[], confirmed: boolean): void;
  profile(doc: Json | null, confirmed: boolean): void;
  error(error: StorageError): void;
}

export interface StorageBackend {
  readonly kind: 'claude' | 'browser' | 'device';
  /** Resolves the viewer, or null when this view has no storage (signed out, not granted). */
  connect(): Promise<Identity | null>;
  /** Live updates for every collection and the profile. Call once. */
  listen(listener: StorageListener): () => void;
  /** Writes (or, with null, deletes) one document. One write at a time per document. */
  write(target: WriteTarget, id: string, body: Json | null): Promise<void>;
  /**
   * Merges nested objects into one document, creating it if needed. Used for month documents
   * that hold many entries, so two devices adding entries don't overwrite each other.
   */
  merge(target: CollectionName, id: string, patch: Json): Promise<void>;
}

// ── Claude ──────────────────────────────────────────────────────────────────

interface DbErrorLike {
  code?: string;
  message?: string;
}
interface SnapshotLike {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
  metadata: { fromCache: boolean };
}
interface QuerySnapshotLike {
  docs: SnapshotLike[];
  metadata: { fromCache: boolean };
}
interface DocRefLike {
  set(data: Json): Promise<void>;
  update(data: Json): Promise<void>;
  get(): Promise<SnapshotLike>;
  delete(): Promise<void>;
  onSnapshot(next: (s: SnapshotLike) => void, error: (e: DbErrorLike) => void): () => void;
  collection(name: string): CollectionRefLike;
}
interface CollectionRefLike {
  doc(id: string): DocRefLike;
  onSnapshot(next: (s: QuerySnapshotLike) => void, error: (e: DbErrorLike) => void): () => void;
}
interface DbLike {
  doc(path: string): DocRefLike;
}
interface UserLike {
  id(): Promise<string | null>;
  me(): Promise<{ name?: string } | null>;
}
export interface ClaudeRuntime {
  use(name: string): Promise<unknown>;
}

/** The runtime injects `window.claude`; wait briefly for it rather than assuming it is there. */
export async function waitForClaude(timeoutMs = 10_000): Promise<ClaudeRuntime | null> {
  // The on-device edition has no Claude host; a stand-in offers downloads and install.
  if (ON_DEVICE) return (await import('./device-backend')).deviceHost;
  const started = Date.now();
  for (;;) {
    const runtime = (window as unknown as { claude?: ClaudeRuntime }).claude;
    if (runtime && typeof runtime.use === 'function') return runtime;
    if (Date.now() - started > timeoutMs) return null;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

function toStorageError(error: unknown): StorageError {
  const code = (error as DbErrorLike | null)?.code;
  switch (code) {
    case 'quota_exceeded':
      return new StorageError(
        'quota',
        "Claude's storage for this app is full. Delete old tasks or events, then try again.",
      );
    case 'revoked':
    case 'not_granted':
    case 'capability_disabled':
    case 'capability_removed':
      return new StorageError(
        'revoked',
        "This view lost its connection to Claude's storage. Reopen the app to keep saving.",
      );
    case 'invalid_argument':
    case 'transform_error':
      return new StorageError('invalid', "That change couldn't be saved.");
    default:
      return new StorageError(
        'unavailable',
        "Couldn't reach Claude's storage. Check your connection and try again.",
      );
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Serialises writes per document: each waits for the previous one to settle. */
function writeQueue() {
  const chains = new Map<string, Promise<void>>();
  return (key: string, run: () => Promise<void>): Promise<void> => {
    const previous = chains.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(run);
    chains.set(key, next);
    void next
      .catch(() => undefined)
      .finally(() => {
        if (chains.get(key) === next) chains.delete(key);
      });
    return next;
  };
}

export function createClaudeBackend(): StorageBackend {
  let profileRef: DocRefLike | null = null;
  const enqueue = writeQueue();

  const ref = (target: WriteTarget, id: string): DocRefLike => {
    if (!profileRef) throw new StorageError('unavailable', "Claude's storage isn't connected yet.");
    return target === 'profile' ? profileRef : profileRef.collection(target).doc(id);
  };

  return {
    kind: 'claude',

    async connect() {
      const runtime = await waitForClaude();
      if (!runtime) return null;
      const [db, user] = (await Promise.all([runtime.use('db'), runtime.use('user')])) as [
        DbLike | null,
        UserLike | null,
      ];
      if (!db || !user) return null;
      const id = await user.id();
      if (!id) return null;
      const me = await user.me().catch(() => null);
      profileRef = db.doc(`data/users/${id}/profile`);
      return { id, name: me?.name || '' };
    },

    listen(listener) {
      if (!profileRef)
        throw new StorageError('unavailable', "Claude's storage isn't connected yet.");
      const onError = (e: DbErrorLike) => listener.error(toStorageError(e));
      const stops = [
        profileRef.onSnapshot(
          (snap) =>
            listener.profile(snap.exists ? (snap.data() ?? null) : null, !snap.metadata.fromCache),
          onError,
        ),
        ...COLLECTIONS.map((name) =>
          profileRef!.collection(name).onSnapshot(
            (snap) =>
              listener.collection(
                name,
                snap.docs.filter((d) => d.exists).map((d) => d.data() ?? {}),
                !snap.metadata.fromCache,
              ),
            onError,
          ),
        ),
      ];
      return () => stops.forEach((stop) => stop());
    },

    write(target, id, body) {
      return enqueue(`${target}/${id}`, async () => {
        const doc = ref(target, id);
        const attempt = () => (body === null ? doc.delete() : doc.set(body));
        try {
          await attempt();
        } catch (error) {
          // A transient condition gets one retry after a short randomised delay.
          if ((error as DbErrorLike)?.code !== 'unavailable') throw toStorageError(error);
          await sleep(300 + Math.random() * 500);
          try {
            await attempt();
          } catch (retryError) {
            throw toStorageError(retryError);
          }
        }
      });
    },

    merge(target, id, patch) {
      return enqueue(`${target}/${id}`, async () => {
        const doc = ref(target, id);
        try {
          await doc.update(patch);
        } catch (error) {
          // update needs an existing document: create it on the first write.
          if ((error as DbErrorLike)?.code !== 'invalid_argument') throw toStorageError(error);
          const snap = await doc.get().catch(() => null);
          if (snap?.exists) throw toStorageError(error);
          try {
            await doc.set(patch);
          } catch (setError) {
            throw toStorageError(setError);
          }
        }
      });
    },
  };
}

/** Recursive merge with the store's semantics: objects merge, everything else replaces. */
export function deepMerge(base: Json, patch: Json): Json {
  const out: Json = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = out[key];
    const bothObjects =
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      current !== null &&
      typeof current === 'object' &&
      !Array.isArray(current);
    out[key] = bothObjects ? deepMerge(current as Json, value as Json) : value;
  }
  return out;
}

// ── Browser (development and tests only) ────────────────────────────────────

const BROWSER_KEY = 'sls.claude-edition.v1';

interface BrowserState {
  profile: Json | null;
  collections: Record<CollectionName, Record<string, Json>>;
}

function readBrowserState(): BrowserState {
  const empty: BrowserState = {
    profile: null,
    collections: perCollection<Record<string, Json>>(() => ({})),
  };
  try {
    const raw = localStorage.getItem(BROWSER_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<BrowserState>;
    return {
      profile: parsed.profile ?? null,
      collections: { ...empty.collections, ...(parsed.collections ?? {}) },
    };
  } catch {
    return empty;
  }
}

export function createBrowserBackend(): StorageBackend {
  let state = readBrowserState();
  const listeners = new Set<StorageListener>();
  const deliver = (listener: StorageListener) => {
    listener.profile(state.profile, true);
    for (const name of COLLECTIONS) {
      listener.collection(name, Object.values(state.collections[name]), true);
    }
  };

  return {
    kind: 'browser',
    async connect() {
      return { id: 'browser-owner', name: '' };
    },
    listen(listener) {
      listeners.add(listener);
      setTimeout(() => deliver(listener), 0);
      const onStorage = (e: StorageEvent) => {
        if (e.key !== BROWSER_KEY) return;
        state = readBrowserState();
        deliver(listener);
      };
      window.addEventListener('storage', onStorage);
      return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', onStorage);
      };
    },
    async merge(target, id, patch) {
      const current = state.collections[target][id] ?? {};
      state.collections[target][id] = deepMerge(current, patch);
      localStorage.setItem(BROWSER_KEY, JSON.stringify(state));
      for (const listener of listeners) deliver(listener);
    },
    async write(target, id, body) {
      if (target === 'profile') state.profile = body;
      else if (body === null) delete state.collections[target][id];
      else state.collections[target][id] = body;
      localStorage.setItem(BROWSER_KEY, JSON.stringify(state));
      for (const listener of listeners) deliver(listener);
    },
  };
}
