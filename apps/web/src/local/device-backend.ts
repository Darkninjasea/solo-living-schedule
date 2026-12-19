/**
 * Storage for the on-device edition (the free installable app on GitHub Pages).
 *
 * Every record lives in this browser's IndexedDB, in the same database the first published
 * version used (`solo-living-schedule`, store `docs`, keys `profile` and `<collection>/<id>`),
 * so updating the app keeps everything people already saved. Other open windows of the app are
 * kept in step through a BroadcastChannel.
 *
 * It also stands in for the Claude host where the app asks for one: downloads and the install
 * button work; Claude-only features (AI) report themselves as unavailable.
 */
import type { Json } from './records';
import {
  COLLECTIONS,
  StorageError,
  deepMerge,
  perCollection,
  type ClaudeRuntime,
  type CollectionName,
  type StorageBackend,
  type StorageListener,
  type WriteTarget,
} from './backend';

const DB_NAME = 'solo-living-schedule';
const STORE = 'docs';
const PROFILE = 'profile';
const CHANNEL = 'sls-local-sync';
export const BACKUP_FORMAT = 'solo-living-schedule-backup';
export const BACKUP_VERSION = 1;

type Key = string;
type Message = { type: 'changed'; keys: Key[] } | { type: 'restore' };

const memory = {
  profile: null as Json | null,
  collections: perCollection<Map<string, Json>>(() => new Map()),
};
let dbPromise: Promise<IDBDatabase> | null = null;
let listener: StorageListener | null = null;
let channel: BroadcastChannel | null | undefined;

const clone = <T>(value: T): T =>
  value === null || value === undefined
    ? value
    : typeof structuredClone === 'function'
      ? structuredClone(value)
      : (JSON.parse(JSON.stringify(value)) as T);

const keyOf = (target: WriteTarget, id: string): Key =>
  target === 'profile' ? PROFILE : `${target}/${id}`;

function isCollection(name: string): name is CollectionName {
  return (COLLECTIONS as readonly string[]).includes(name);
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('Storage could not be opened'));
    request.onblocked = () => reject(new Error('Storage is blocked by another window'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

async function readEntries(keys?: Key[]): Promise<[Key, Json | null][]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const store = tx.objectStore(STORE);
    const out: [Key, Json | null][] = [];
    if (keys) {
      for (const key of keys) {
        const get = store.get(key);
        get.onsuccess = () => out.push([key, (get.result as Json | undefined) ?? null]);
      }
    } else {
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return;
        out.push([String(c.key), c.value as Json]);
        c.continue();
      };
    }
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function persist(ops: [Key, Json | null][], clearFirst = false): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    if (clearFirst) store.clear();
    for (const [key, value] of ops) {
      if (value === null || value === undefined) store.delete(key);
      else store.put(value, key);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Save aborted'));
  });
}

/** Puts one stored entry into memory; returns which collection (or the profile) changed. */
function apply(key: Key, value: Json | null): CollectionName | typeof PROFILE | null {
  if (key === PROFILE) {
    memory.profile = value ?? null;
    return PROFILE;
  }
  const slash = key.indexOf('/');
  if (slash < 1) return null;
  const name = key.slice(0, slash);
  const id = key.slice(slash + 1);
  if (!isCollection(name)) return null;
  if (value === null || value === undefined) memory.collections[name].delete(id);
  else memory.collections[name].set(id, value);
  return name;
}

function current(key: Key): Json | null {
  if (key === PROFILE) return memory.profile;
  const slash = key.indexOf('/');
  const name = key.slice(0, slash);
  return isCollection(name) ? (memory.collections[name].get(key.slice(slash + 1)) ?? null) : null;
}

async function loadAll(): Promise<void> {
  memory.profile = null;
  for (const name of COLLECTIONS) memory.collections[name].clear();
  for (const [key, value] of await readEntries()) apply(key, value);
}

function emit(what: CollectionName | typeof PROFILE) {
  if (!listener) return;
  if (what === PROFILE) listener.profile(clone(memory.profile), true);
  else listener.collection(what, [...memory.collections[what].values()].map(clone), true);
}

function emitAll() {
  emit(PROFILE);
  for (const name of COLLECTIONS) emit(name);
}

function toStorageError(error: unknown): StorageError {
  return (error as { name?: string } | null)?.name === 'QuotaExceededError'
    ? new StorageError(
        'quota',
        "This device has no room left for the app's data. Delete old records or free up space, then try again.",
      )
    : new StorageError('unavailable', "Couldn't save on this device. Try again.");
}

function broadcast(message: Message) {
  try {
    sync()?.postMessage(message);
  } catch {
    // Another window simply won't refresh until it reloads.
  }
}

/** The channel to the app's other open windows, opened on first use. */
function sync(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;
  if (!channel) return null;
  channel.onmessage = async (event: MessageEvent<Message>) => {
    const message = event.data;
    if (message?.type === 'restore') {
      location.reload();
      return;
    }
    if (message?.type !== 'changed' || !Array.isArray(message.keys)) return;
    try {
      const changed = new Set<CollectionName | typeof PROFILE>();
      for (const [key, value] of await readEntries(message.keys)) {
        const what = apply(key, value);
        if (what) changed.add(what);
      }
      changed.forEach(emit);
    } catch {
      // The next change or reload brings this window up to date.
    }
  };
  return channel;
}

/** One write at a time per document. */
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

/** Month documents mark removed entries with null; on this device they are simply dropped. */
function dropRemovedItems(doc: Json): Json {
  const items = doc.items;
  if (!items || typeof items !== 'object' || Array.isArray(items)) return doc;
  const kept: Json = {};
  for (const [id, row] of Object.entries(items as Json))
    if (row !== null && row !== undefined) kept[id] = row;
  return { ...doc, items: kept };
}

export function createDeviceBackend(): StorageBackend {
  const enqueue = writeQueue();

  const save = (key: Key, next: Json | null) =>
    enqueue(key, async () => {
      const previous = current(key);
      apply(key, next);
      try {
        await persist([[key, next]]);
      } catch (error) {
        apply(key, previous);
        throw toStorageError(error);
      }
      broadcast({ type: 'changed', keys: [key] });
    });

  return {
    kind: 'device',

    async connect() {
      sync();
      try {
        await openDb();
        await loadAll();
      } catch {
        return null;
      }
      // Ask the browser not to clear the app's data when space runs low.
      try {
        void navigator.storage?.persist?.();
      } catch {
        // Not offered here.
      }
      return { id: 'owner', name: '' };
    },

    listen(next) {
      listener = next;
      queueMicrotask(emitAll);
      return () => {
        if (listener === next) listener = null;
      };
    },

    write(target, id, body) {
      return save(keyOf(target, id), body === null ? null : clone(body));
    },

    merge(target, id, patch) {
      const key = keyOf(target, id);
      return enqueue(key, async () => {
        const previous = current(key);
        const next = dropRemovedItems(deepMerge(previous ?? {}, clone(patch)));
        apply(key, next);
        try {
          await persist([[key, next]]);
        } catch (error) {
          apply(key, previous);
          throw toStorageError(error);
        }
        broadcast({ type: 'changed', keys: [key] });
      });
    },
  };
}

// ── Stand-in for the Claude host ────────────────────────────────────────────

interface InstallPromptEvent {
  prompt(): Promise<void>;
  userChoice: Promise<unknown>;
}
type InstallWindow = Window & { __slsInstallPrompt?: InstallPromptEvent | null };

export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function saveFile(name: string, data: string | Blob, type?: string): void {
  const blob =
    data instanceof Blob
      ? data
      : new Blob([data], {
          type:
            type ||
            (name.endsWith('.csv')
              ? 'text/csv'
              : name.endsWith('.json')
                ? 'application/json'
                : 'application/octet-stream'),
        });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const install = {
  async state(): Promise<string> {
    if (isStandalone()) return 'running';
    return (window as InstallWindow).__slsInstallPrompt ? 'available' : 'unavailable';
  },
  async request(): Promise<void> {
    const w = window as InstallWindow;
    const prompt = w.__slsInstallPrompt;
    if (!prompt) throw new Error("Install isn't offered here");
    w.__slsInstallPrompt = null;
    await prompt.prompt();
    await prompt.userChoice;
  },
};

export const deviceHost: ClaudeRuntime = {
  async use(capability: string) {
    if (capability === 'downloads') {
      return {
        async save({ filename, data }: { filename: string; data: string }) {
          saveFile(filename, data);
        },
      };
    }
    if (capability === 'desktop') return { install };
    return null;
  },
};

// ── Backup and restore: one JSON file with every record ─────────────────────

export interface DeviceBackup {
  format: typeof BACKUP_FORMAT;
  version: number;
  app: string;
  exportedAt: string;
  profile: Json | null;
  collections: Partial<Record<CollectionName, Record<string, Json>>>;
}

export async function exportDeviceData(): Promise<DeviceBackup> {
  await openDb();
  await loadAll();
  const collections: DeviceBackup['collections'] = {};
  for (const name of COLLECTIONS) {
    const docs = memory.collections[name];
    if (docs.size) collections[name] = Object.fromEntries([...docs].map(([k, v]) => [k, clone(v)]));
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: 'SOLO LIVING SCHEDULE',
    exportedAt: new Date().toISOString(),
    profile: clone(memory.profile),
    collections,
  };
}

/** How many records a backup holds (entries of month documents count one by one). */
export function summarizeBackup(backup: DeviceBackup): {
  records: number;
  exportedAt: string | null;
  hasProfile: boolean;
} {
  let records = 0;
  for (const docs of Object.values(backup.collections ?? {})) {
    for (const doc of Object.values(docs ?? {})) {
      const items = (doc as Json | null)?.items;
      records +=
        doc && typeof doc === 'object' && items && typeof items === 'object' && 'month' in doc
          ? Object.keys(items).length
          : 1;
    }
  }
  return { records, exportedAt: backup.exportedAt || null, hasProfile: Boolean(backup.profile) };
}

const NOT_A_BACKUP = "That file isn't a SOLO LIVING SCHEDULE backup.";

export function parseDeviceBackup(text: string): DeviceBackup {
  let backup: DeviceBackup;
  try {
    backup = JSON.parse(text) as DeviceBackup;
  } catch {
    throw new StorageError('invalid', NOT_A_BACKUP);
  }
  if (
    !backup ||
    backup.format !== BACKUP_FORMAT ||
    !backup.collections ||
    typeof backup.collections !== 'object'
  ) {
    throw new StorageError('invalid', NOT_A_BACKUP);
  }
  if ((Number(backup.version) | 0) > BACKUP_VERSION) {
    throw new StorageError('invalid', 'That backup was made by a newer version of the app.');
  }
  for (const name of Object.keys(backup.collections)) {
    if (!isCollection(name)) {
      throw new StorageError('invalid', `That backup has records this app doesn't know (${name}).`);
    }
  }
  return backup;
}

/** Replaces everything on this device with the backup, then reloads every open window. */
export async function importDeviceData(backup: DeviceBackup): Promise<void> {
  const ops: [Key, Json][] = [];
  if (backup.profile) ops.push([PROFILE, clone(backup.profile)]);
  for (const [name, docs] of Object.entries(backup.collections)) {
    for (const [id, doc] of Object.entries(docs ?? {})) {
      if (doc && typeof doc === 'object') ops.push([`${name}/${id}`, clone(doc)]);
    }
  }
  try {
    await persist(ops, true);
  } catch (error) {
    throw toStorageError(error);
  }
  broadcast({ type: 'restore' });
}

/** Whether the browser has agreed to keep the app's data when space runs low. */
export async function storageIsKept(): Promise<boolean | null> {
  try {
    const kept = await navigator.storage?.persisted?.();
    return typeof kept === 'boolean' ? kept : null;
  } catch {
    return null;
  }
}
