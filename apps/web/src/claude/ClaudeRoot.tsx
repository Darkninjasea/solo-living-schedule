/**
 * Shell for the Claude edition: in-page routing that keeps a plain #name in the address, a
 * gate that waits for Claude's storage, live refresh when another device changes data, and
 * the reminders loop.
 */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { CloudOff, LogIn } from 'lucide-react';
import { MODULES } from '@sls/shared';
import { Alert, Spinner } from '@sls/ui';
import { App } from '../App';
import { BrandGlyph } from '../components/BrandMark';
import { getRuntime, startReminders } from '../local/runtime';
import type { StoreStatus } from '../local/store';
import { IS_DEVICE } from '../services/platform';
import { queryClient, queryKeys } from '../services/query-client';

// ── Routing ─────────────────────────────────────────────────────────────────

/** Paths ↔ the plain #names Claude allows in an artifact's address ("settings" is reserved). */
const ROUTE_NAMES: Record<string, string> = {
  ...Object.fromEntries(MODULES.map((m) => [m.path, m.path.slice(1)])),
  '/': 'dashboard',
  '/notifications': 'notifications',
  '/settings': 'preferences',
  '/together': 'together',
};
const PATHS_BY_NAME = new Map(Object.entries(ROUTE_NAMES).map(([path, name]) => [name, path]));

const pathForHash = (hash: string): string | null =>
  PATHS_BY_NAME.get(hash.replace(/^#/, '')) ?? null;

function HashSync() {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const name = ROUTE_NAMES[pathname];
    if (name && window.location.hash.slice(1) !== name) window.location.hash = name;
  }, [pathname]);

  useEffect(() => {
    // Browser back/forward and links that set the address change the page; in-page anchors don't.
    const onHashChange = () => {
      const path = pathForHash(window.location.hash);
      if (path) navigate(path);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [navigate]);

  return null;
}

function ClaudeRouter({ children }: { children?: ReactNode }) {
  const [initial] = useState(() => pathForHash(window.location.hash) ?? '/');
  return (
    <MemoryRouter initialEntries={[initial]}>
      <HashSync />
      {children}
    </MemoryRouter>
  );
}

// ── Storage gate ────────────────────────────────────────────────────────────

function useStoreStatus(): StoreStatus {
  const { store } = getRuntime();
  return useSyncExternalStore(
    (onChange) => store.onStatus(onChange),
    () => store.status,
  );
}

function CenteredCard({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="glass flex max-w-md flex-col items-start gap-4 rounded-shell p-8">
        {children}
      </div>
    </main>
  );
}

function StorageGate({ children }: { children?: ReactNode }) {
  const status = useStoreStatus();

  useEffect(() => {
    const { store } = getRuntime();
    store.start();
    // Another device or tab changed something: refresh whatever is on screen.
    const stopChanges = store.onExternalChange(() => void queryClient.invalidateQueries());
    const stopReminders = startReminders(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.unreadCount });
    });
    return () => {
      stopChanges();
      stopReminders();
    };
  }, []);

  if (status.state === 'connecting') {
    return (
      <div className="grid min-h-dvh place-items-center px-6" aria-busy="true">
        <div className="flex max-w-sm flex-col items-center gap-4 text-center text-muted-foreground">
          <BrandGlyph className="size-16 drop-shadow-[0_0_28px_rgb(101_217_255/0.25)]" />
          <Spinner label={IS_DEVICE ? 'Loading your data' : 'Loading your data from Claude'} />
          {status.slow && (
            <p className="text-sm leading-relaxed">
              {IS_DEVICE
                ? "Still opening this device's storage. Your schedule appears as soon as it's ready."
                : "Still waiting for Claude's storage. Your schedule appears as soon as it answers."}
            </p>
          )}
        </div>
      </div>
    );
  }

  if (status.state === 'unavailable') {
    return (
      <CenteredCard>
        <LogIn className="size-6 text-primary" aria-hidden />
        <h1 className="font-display text-xl font-semibold">
          {IS_DEVICE ? "This browser isn't letting the app save" : 'Open this in Claude to use it'}
        </h1>
        <p className="leading-relaxed text-muted-foreground">
          {IS_DEVICE
            ? 'SOLO LIVING SCHEDULE keeps your schedule on this device. Private or incognito windows often block that: open the app in a normal browser window, or install it to your home screen, then try again.'
            : 'SOLO LIVING SCHEDULE keeps your schedule privately in your Claude account. Open it in Claude while signed in, as its owner or with edit access, to see and save your data.'}
        </p>
      </CenteredCard>
    );
  }

  return (
    <>
      {status.error && (
        <div className="fixed inset-x-3 top-3 z-50 mx-auto max-w-xl">
          <Alert variant="destructive">
            <span className="flex items-start gap-2">
              <CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden />
              {status.error}
            </span>
          </Alert>
        </div>
      )}
      {children}
    </>
  );
}

export function ClaudeRoot() {
  return <App Router={ClaudeRouter} Gate={StorageGate} />;
}
