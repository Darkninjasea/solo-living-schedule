/**
 * The offline queue: changes made while the server can't be reached, kept on this device and
 * sent in order when it can. Each change carries its own Idempotency-Key (its id), so a change
 * resent after a lost response is applied once. Only a few kinds of change are queued: new
 * tasks, ticking tasks done or not done, and new income or expenses.
 */

export type QueuedKind = 'task-create' | 'task-complete' | 'task-reopen' | 'transaction-create';

export interface QueuedChange {
  id: string;
  kind: QueuedKind;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  body: unknown;
  /** What the person sees in the list, e.g. "New task: Buy rice" */
  label: string;
  /** V2: the life the change was made in (missing on changes queued before V2: personal). */
  space?: 'personal' | 'workspace';
  createdAt: string;
  status: 'pending' | 'failed';
  error?: string;
  attempts: number;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memory = (): KeyValueStorage => {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
};

export class Outbox {
  private userId: string | null = null;
  private listeners = new Set<() => void>();
  private cache: QueuedChange[] = [];

  constructor(private readonly storage: KeyValueStorage = safeLocalStorage()) {}

  private get storageKey() {
    return this.userId ? `sls.outbox.${this.userId}` : null;
  }

  /** Each person's queue is their own; set when the signed-in person is known. */
  setUser(userId: string | null): void {
    if (userId === this.userId) return;
    this.userId = userId;
    this.cache = this.read();
    this.emit();
  }

  get user(): string | null {
    return this.userId;
  }

  private read(): QueuedChange[] {
    const key = this.storageKey;
    if (!key) return [];
    try {
      const parsed = JSON.parse(this.storage.getItem(key) ?? '[]') as unknown;
      return Array.isArray(parsed) ? (parsed as QueuedChange[]) : [];
    } catch {
      return [];
    }
  }

  private write(list: QueuedChange[]): void {
    this.cache = list;
    const key = this.storageKey;
    if (key) {
      if (list.length === 0) this.storage.removeItem(key);
      else this.storage.setItem(key, JSON.stringify(list));
    }
    this.emit();
  }

  list(): QueuedChange[] {
    return this.cache;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  add(change: Omit<QueuedChange, 'createdAt' | 'status' | 'attempts'>): QueuedChange | null {
    if (!this.userId) return null;
    const full: QueuedChange = {
      ...change,
      createdAt: new Date().toISOString(),
      status: 'pending',
      attempts: 0,
    };
    this.write([...this.cache, full]);
    return full;
  }

  remove(id: string): void {
    this.write(this.cache.filter((c) => c.id !== id));
  }

  update(id: string, patch: Partial<QueuedChange>): void {
    this.write(this.cache.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  retry(id: string): void {
    this.update(id, { status: 'pending', error: undefined });
  }
}

function safeLocalStorage(): KeyValueStorage {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.getItem('sls.probe');
      return localStorage;
    }
  } catch {
    // Storage blocked: the queue still works for this page load.
  }
  return memory();
}

export interface SendResult {
  status: number;
  /** The server's error message, when there is one */
  message?: string;
}

export type FlushOutcome = {
  sent: number;
  failed: number;
  stopped: 'offline' | 'signed-out' | null;
};

/**
 * Sends pending changes in the order they were made. Stops at the first change the server
 * can't take yet (offline, server error, still saving) so later changes never jump ahead;
 * a change the server refuses (validation, permission) is marked failed for the person to see.
 */
export async function flushOutbox(
  outbox: Outbox,
  send: (change: QueuedChange) => Promise<SendResult>,
): Promise<FlushOutcome> {
  let sent = 0;
  let failed = 0;
  for (const change of outbox.list().filter((c) => c.status === 'pending')) {
    let result: SendResult;
    try {
      result = await send(change);
    } catch {
      return { sent, failed, stopped: 'offline' };
    }
    if (result.status >= 200 && result.status < 300) {
      outbox.remove(change.id);
      sent += 1;
    } else if (result.status === 401) {
      return { sent, failed, stopped: 'signed-out' };
    } else if (
      result.status === 0 ||
      result.status >= 500 ||
      (result.status === 409 && /being saved/.test(result.message ?? ''))
    ) {
      outbox.update(change.id, { attempts: change.attempts + 1 });
      return { sent, failed, stopped: 'offline' };
    } else {
      outbox.update(change.id, {
        status: 'failed',
        attempts: change.attempts + 1,
        error: result.message ?? `The server refused this change (${result.status}).`,
      });
      failed += 1;
    }
  }
  return { sent, failed, stopped: null };
}

/** The app's one queue. */
export const outbox = new Outbox();
