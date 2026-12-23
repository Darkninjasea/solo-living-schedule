import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { API_PREFIX, type NotificationsResponse } from '@sls/shared';
import { useMe } from '../../hooks/useAuth';
import { api } from '../../services/api';
import { IS_CLAUDE } from '../../services/platform';
import { queryKeys } from '../../services/query-client';
import { readBrowserPreference } from './browser-notifications';

type Topic =
  'schedules' | 'tasks' | 'notes' | 'messages' | 'notifications' | 'workspace' | 'finance';

/** Which cached screens to refresh for each kind of change. */
const AFFECTS: Record<Topic, string[]> = {
  schedules: ['occurrences', 'schedules', 'dashboard', 'reports', 'command-center', 'together'],
  tasks: ['tasks', 'dashboard', 'reports', 'command-center', 'together'],
  notes: ['notes', 'command-center', 'together'],
  messages: ['messages', 'command-center'],
  notifications: ['notifications'],
  // Membership, permissions, and (V2) a partner's change in a shared module.
  workspace: [
    'workspace',
    'auth',
    'together',
    'challenges',
    'recipes',
    'meal-plans',
    'groceries',
    'inventory',
    'nutrition',
    'household',
    'habits',
    'goals',
    'sleep',
    'budgets',
    'bills',
    'savings',
  ],
  finance: ['finance', 'shared-expenses', 'dashboard', 'reports', 'together'],
};

const POLL_MS = 60_000;

function refresh(qc: QueryClient, topic: Topic) {
  const roots = new Set(AFFECTS[topic] ?? []);
  void qc.invalidateQueries({ predicate: (q) => roots.has(String(q.queryKey[0])) });
}

async function showBrowserNotification() {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (!readBrowserPreference() || document.visibilityState === 'visible') return;
  const latest = await api<NotificationsResponse>(
    '/notifications?page=1&pageSize=1&unreadOnly=true',
  );
  const n = latest.items[0];
  if (!n) return;
  const shown = new Notification(n.title, { body: n.body ?? undefined, tag: n.id });
  shown.onclick = () => {
    window.focus();
    if (n.link) window.location.assign(n.link);
  };
}

/**
 * Real-time sync with the other person in the shared workspace: the server says which area
 * changed (never the data), and the screens showing it refetch. Reconnects on its own; screens
 * also refetch when the window regains focus, so nothing is missed if the stream drops.
 */
export function useLiveUpdates() {
  const qc = useQueryClient();
  const me = useMe();
  const userId = me.data?.user.id;
  const space = me.data?.space;

  useEffect(() => {
    if (IS_CLAUDE || !userId || typeof EventSource === 'undefined') return;
    // EventSource can't send headers, so the partner's workspace view is named in the address.
    const query = space === 'workspace' ? '?space=workspace' : '';
    const source = new EventSource(`${API_PREFIX}/events${query}`, { withCredentials: true });
    source.addEventListener('change', (e) => {
      let event: { topic: Topic; actorId: string };
      try {
        event = JSON.parse((e as MessageEvent<string>).data);
      } catch {
        return;
      }
      if (event.actorId === userId && event.topic !== 'notifications') return;
      refresh(qc, event.topic);
      if (event.topic === 'notifications') void showBrowserNotification().catch(() => undefined);
    });
    // Access was removed: sign out of this screen now.
    source.addEventListener('revoked', () => {
      source.close();
      qc.setQueryData(queryKeys.me, null);
    });
    // A host without live updates (Vercel) refuses the stream for good: check every minute instead.
    let poll: ReturnType<typeof setInterval> | undefined;
    source.addEventListener('error', () => {
      if (source.readyState !== EventSource.CLOSED || poll) return;
      poll = setInterval(() => {
        if (document.visibilityState !== 'visible') return;
        for (const topic of Object.keys(AFFECTS) as Topic[]) refresh(qc, topic);
      }, POLL_MS);
    });
    return () => {
      source.close();
      clearInterval(poll);
    };
  }, [qc, userId, space]);
}
