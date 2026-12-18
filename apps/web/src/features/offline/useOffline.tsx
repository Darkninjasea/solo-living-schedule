import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CloudOff, RefreshCw, TriangleAlert } from 'lucide-react';
import { Button, Dialog, DialogBody, DialogContent, DialogFooter, toast } from '@sls/ui';
import { useMe } from '../../hooks/useAuth';
import { isQueuedOffline, sendQueued } from '../../services/api';
import { IS_CLAUDE } from '../../services/platform';
import { queryKeys } from '../../services/query-client';
import { flushOutbox, outbox, type QueuedChange } from './outbox';

const subscribeOnline = (cb: () => void) => {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
};

/** Whether the browser says it has a connection. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

/** The changes waiting in this device's queue. */
export function useOutboxList(): QueuedChange[] {
  return useSyncExternalStore(
    (cb) => outbox.subscribe(cb),
    () => outbox.list(),
    () => outbox.list(),
  );
}

/** For callers: a change kept for later is not an error. */
export function reportQueued(error: unknown): boolean {
  if (!isQueuedOffline(error)) return false;
  toast('Saved on this device', {
    description: "You're offline. It will be sent when you reconnect.",
  });
  return true;
}

const RETRY_MS = 20_000;

/**
 * Keeps the queue tied to the signed-in person and sends it whenever the connection returns,
 * on start, and every 20 seconds while something is waiting. Mounted once, in the app layout.
 */
export function useOutboxSync(): void {
  const qc = useQueryClient();
  const me = useMe();
  const online = useOnline();
  const pending = useOutboxList().filter((c) => c.status === 'pending').length;
  const running = useRef(false);
  const userId = me.data?.user.id ?? null;

  useEffect(() => {
    if (!IS_CLAUDE) outbox.setUser(userId);
  }, [userId]);

  const flush = useCallback(async () => {
    if (running.current || !navigator.onLine || !outbox.user) return;
    running.current = true;
    try {
      const outcome = await flushOutbox(outbox, sendQueued);
      if (outcome.sent > 0) {
        toast.success(
          outcome.sent === 1
            ? 'Sent 1 change made offline'
            : `Sent ${outcome.sent} changes made offline`,
        );
        for (const key of [
          queryKeys.tasksAll,
          queryKeys.dashboard,
          queryKeys.commandCenter,
          ['finance'],
        ]) {
          void qc.invalidateQueries({ queryKey: key });
        }
      }
      if (outcome.failed > 0) {
        toast.error(
          outcome.failed === 1
            ? "1 change made offline couldn't be saved"
            : `${outcome.failed} changes made offline couldn't be saved`,
        );
      }
    } finally {
      running.current = false;
    }
  }, [qc]);

  useEffect(() => {
    if (IS_CLAUDE || !online || pending === 0) return;
    void flush();
    const timer = window.setInterval(() => void flush(), RETRY_MS);
    return () => window.clearInterval(timer);
  }, [online, pending, flush]);
}

/** A strip at the top of every screen while offline, sending, or holding changes that failed. */
export function OfflineStatus() {
  const online = useOnline();
  const list = useOutboxList();
  const [reviewing, setReviewing] = useState(false);
  if (IS_CLAUDE) return null;
  const pending = list.filter((c) => c.status === 'pending');
  const failed = list.filter((c) => c.status === 'failed');
  if (online && pending.length === 0 && failed.length === 0) return null;

  return (
    <>
      <div
        role="status"
        className="mb-4 flex flex-wrap items-center gap-3 rounded-panel border border-warning/40 bg-warning/10 px-4 py-2.5 text-sm"
      >
        {!online ? (
          <>
            <CloudOff aria-hidden className="size-4 shrink-0 text-warning" />
            <span className="min-w-0 flex-1">
              <span className="font-medium">You're offline.</span> You're seeing what this device
              saved earlier. New tasks, ticked tasks and new income or expenses are kept here
              {pending.length > 0 ? ` (${pending.length} waiting)` : ''} and sent when you
              reconnect.
            </span>
          </>
        ) : pending.length > 0 ? (
          <>
            <RefreshCw
              aria-hidden
              className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
            />
            <span className="min-w-0 flex-1">
              Sending {pending.length === 1 ? '1 change' : `${pending.length} changes`} made
              offline…
            </span>
          </>
        ) : null}
        {failed.length > 0 && (
          <>
            {online && pending.length === 0 && (
              <TriangleAlert aria-hidden className="size-4 shrink-0 text-destructive" />
            )}
            <span className={online && pending.length === 0 ? 'min-w-0 flex-1' : ''}>
              {failed.length === 1
                ? "1 change made offline couldn't be saved."
                : `${failed.length} changes made offline couldn't be saved.`}
            </span>
            <Button size="sm" variant="outline" onClick={() => setReviewing(true)}>
              Review
            </Button>
          </>
        )}
      </div>
      <Dialog open={reviewing} onOpenChange={setReviewing}>
        <DialogContent title="Changes that couldn't be saved" size="md">
          <DialogBody>
            {failed.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing left to review.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {failed.map((c) => (
                  <li key={c.id} className="rounded-control border border-border/70 p-3 text-sm">
                    <p className="font-medium">{c.label}</p>
                    <p className="text-muted-foreground">{c.error}</p>
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => outbox.retry(c.id)}>
                        Try again
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => outbox.remove(c.id)}>
                        Discard
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setReviewing(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** New tasks made offline, shown on the Tasks screen until they reach the server. */
export function QueuedTasks() {
  const items = useOutboxList().filter((c) => c.kind === 'task-create');
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="queued-tasks" className="glass rounded-panel p-4">
      <h2 id="queued-tasks" className="text-sm font-medium">
        Waiting to sync
      </h2>
      <ul className="mt-2 flex flex-col gap-1 text-sm">
        {items.map((c) => (
          <li key={c.id} className="flex items-center gap-2">
            <CloudOff aria-hidden className="size-3.5 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">
              {(c.body as { title?: string })?.title ?? c.label}
            </span>
            {c.status === 'failed' && (
              <span className="text-xs text-destructive">Couldn't be saved</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
