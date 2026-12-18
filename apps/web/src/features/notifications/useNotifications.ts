import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@sls/ui';
import { notificationsApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';

const BROWSER_ALERTS_KEY = 'sls.browserAlerts';
export const UNREAD_POLL_MS = 30_000;

export function useUnreadCount() {
  return useQuery({
    queryKey: queryKeys.unreadCount,
    queryFn: async () => (await notificationsApi.unreadCount()).count,
    refetchInterval: UNREAD_POLL_MS,
    refetchIntervalInBackground: true,
  });
}

/** Per-device preference: also show system notifications while the app is open. */
export function getBrowserAlerts(): boolean {
  try {
    return (
      localStorage.getItem(BROWSER_ALERTS_KEY) === 'on' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    );
  } catch {
    return false;
  }
}

export function setBrowserAlerts(on: boolean): void {
  try {
    localStorage.setItem(BROWSER_ALERTS_KEY, on ? 'on' : 'off');
  } catch {
    // Storage can be unavailable (private mode); the toggle then lasts for this page only.
  }
}

/**
 * Watches the unread count. When it rises, shows the newest notifications as in-app toasts
 * (and as system notifications when the owner turned that on for this device).
 */
/** In the desktop app, a clicked Windows notification opens its screen. */
export function useDesktopNavigation() {
  const navigate = useNavigate();
  useEffect(() => window.slsDesktop?.onNavigate((path) => navigate(path)), [navigate]);
}

export function useNotificationWatcher() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const unread = useUnreadCount();
  const previous = useRef<number | null>(null);

  useEffect(() => {
    const count = unread.data;
    if (count === undefined) return;
    const before = previous.current;
    previous.current = count;
    if (before === null || count <= before) return;

    void (async () => {
      const latest = await notificationsApi.list(1, true, Math.min(3, count - before));
      void qc.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      for (const n of latest.items) {
        toast(n.title, {
          description: n.body ?? undefined,
          action: n.link
            ? {
                label: 'Open',
                onClick: () => {
                  void notificationsApi
                    .markRead(n.id)
                    .then(() => qc.invalidateQueries({ queryKey: queryKeys.notificationsAll }));
                  navigate(n.link!);
                },
              }
            : undefined,
        });
        if (window.slsDesktop) {
          // The desktop app shows a Windows notification when its window isn't in front.
          void window.slsDesktop
            .notify({ title: n.title, body: n.body, link: n.link })
            .catch(() => undefined);
        } else if (getBrowserAlerts()) {
          try {
            new Notification(n.title, { body: n.body ?? undefined, tag: n.id });
          } catch {
            // Some browsers only allow notifications from a service worker; the toast still shows.
          }
        }
      }
    })().catch(() => undefined);
  }, [unread.data, qc, navigate]);
}
