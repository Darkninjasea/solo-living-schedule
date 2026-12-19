import { useEffect, useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import { useNavigate } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  Bell,
  BellRing,
  CalendarClock,
  CheckCheck,
  ListChecks,
  Repeat,
  type LucideIcon,
  Wallet,
  Receipt,
  PiggyBank,
  Refrigerator,
  Sparkles,
  Moon,
  Stethoscope,
  Workflow,
  StickyNote,
  MessagesSquare,
  Flame,
  UtensilsCrossed,
  HeartHandshake,
  CalendarX2,
  Trophy,
  Swords,
  Activity,
  HandCoins,
} from 'lucide-react';
import {
  formatDateTime,
  formatRelative,
  type NotificationDTO,
  type NotificationType,
} from '@sls/shared';
import { Button, SegmentedControl, Skeleton, Switch, cn, toast } from '@sls/ui';
import { getBrowserAlerts, setBrowserAlerts } from '../features/notifications/useNotifications';
import { errorMessage } from '../services/api';
import { notificationsApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';
import { IS_CLAUDE } from '../services/platform';

const TYPE_ICONS: Record<NotificationType, LucideIcon> = {
  EVENT_REMINDER: CalendarClock,
  ROUTINE_REMINDER: Repeat,
  TASK_REMINDER: AlarmClock,
  TASK_OVERDUE: ListChecks,
  BUDGET_ALERT: Wallet,
  BILL_REMINDER: Receipt,
  BILL_OVERDUE: Receipt,
  SAVINGS_MILESTONE: PiggyBank,
  INVENTORY_ALERT: Refrigerator,
  CHORE_REMINDER: Sparkles,
  SLEEP_REMINDER: Moon,
  HEALTH_REMINDER: Stethoscope,
  AUTOMATION: Workflow,
  SCHEDULE_CHANGE: CalendarClock,
  TASK_UPDATE: ListChecks,
  NOTE_POSTED: StickyNote,
  MESSAGE_RECEIVED: MessagesSquare,
  DEADLINE_SOON: AlarmClock,
  HABIT_REMINDER: Flame,
  MEAL_REMINDER: UtensilsCrossed,
  INVITATION: HeartHandshake,
  SCHEDULE_CONFLICT: CalendarX2,
  ACHIEVEMENT: Trophy,
  CHALLENGE_UPDATE: Swords,
  WELLNESS_REMINDER: Activity,
  SHARED_EXPENSE: HandCoins,
};

const PAGE_SIZE = 20;

function BrowserAlertsToggle() {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [on, setOn] = useState(getBrowserAlerts);
  const denied = supported && Notification.permission === 'denied';

  const change = async (next: boolean) => {
    if (next && Notification.permission !== 'granted') {
      const result = await Notification.requestPermission();
      if (result !== 'granted') {
        toast.error('Alerts are blocked for this site', {
          description: 'Allow notifications in your browser settings.',
        });
        return;
      }
    }
    setBrowserAlerts(next);
    setOn(next);
  };

  // Claude shows the app in a frame that can't raise system alerts; in-app alerts still work.
  if (!supported || IS_CLAUDE) return null;
  return (
    <label className="flex items-center gap-3 text-sm">
      <Switch checked={on} disabled={denied} onCheckedChange={change} />
      <span>
        Show system alerts on this device while the app is open
        {denied && (
          <span className="block text-xs text-muted-foreground">
            Blocked in your browser settings.
          </span>
        )}
      </span>
    </label>
  );
}

export function NotificationsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const unreadOnly = filter === 'unread';
  const list = useQuery({
    queryKey: queryKeys.notifications(page, unreadOnly),
    queryFn: () => notificationsApi.list(page, unreadOnly, PAGE_SIZE),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });

  useEffect(() => {
    document.title = 'Notifications · SOLO LIVING SCHEDULE';
  }, []);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.notificationsAll });
  };

  const open = async (n: NotificationDTO) => {
    if (!n.readAt) {
      try {
        await notificationsApi.markRead(n.id);
      } finally {
        refresh();
      }
    }
    if (n.link) navigate(n.link);
  };

  const markAll = async () => {
    try {
      const { updated } = await notificationsApi.markAllRead();
      toast.success(updated ? `Marked ${updated} as read` : 'Everything was already read');
    } catch (error) {
      toast.error("Notifications weren't updated", { description: errorMessage(error) });
    } finally {
      refresh();
    }
  };

  const data = list.data;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <PageTitle icon={Bell}>Notifications</PageTitle>
          <p className="mt-3 text-muted-foreground">
            Reminders for events, routines and tasks, and notices when a task becomes overdue.
          </p>
        </div>
        <Button variant="outline" onClick={markAll} disabled={!data || data.unreadCount === 0}>
          <CheckCheck aria-hidden />
          Mark all as read
        </Button>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <SegmentedControl
          label="Show"
          value={filter}
          onValueChange={(f) => {
            setFilter(f);
            setPage(1);
          }}
          options={[
            { value: 'all', label: 'All' },
            { value: 'unread', label: `Unread${data ? ` (${data.unreadCount})` : ''}` },
          ]}
        />
        <BrowserAlertsToggle />
      </div>

      {list.isPending ? (
        <Skeleton className="h-48" />
      ) : !data || data.items.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-panel border border-dashed border-border p-6">
          <BellRing aria-hidden className="size-5 text-muted-foreground" />
          <p className="text-muted-foreground">
            {unreadOnly
              ? "You're all caught up."
              : 'No notifications yet. Add a reminder to an event, routine or task and it will appear here.'}
          </p>
        </div>
      ) : (
        <ul className="glass divide-y divide-border rounded-panel" aria-label="Notifications">
          {data.items.map((n) => {
            const Icon = TYPE_ICONS[n.type];
            const unread = !n.readAt;
            return (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => open(n)}
                  className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface/50"
                >
                  <span
                    className={cn(
                      'mt-0.5 grid size-8 shrink-0 place-items-center rounded-control',
                      n.type === 'TASK_OVERDUE'
                        ? 'bg-destructive/12 text-destructive'
                        : 'bg-primary/10 text-primary',
                    )}
                  >
                    <Icon aria-hidden className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        'block text-sm',
                        unread ? 'font-semibold' : 'text-muted-foreground',
                      )}
                    >
                      {n.title}
                      {unread && <span className="sr-only"> (unread)</span>}
                    </span>
                    {n.body && (
                      <span className="block text-xs text-muted-foreground">{n.body}</span>
                    )}
                    <span
                      className="mt-1 block text-xs text-muted-foreground"
                      title={formatDateTime(new Date(n.createdAt))}
                    >
                      {formatRelative(new Date(n.createdAt))}
                    </span>
                  </span>
                  {unread && (
                    <span
                      aria-hidden
                      className="mt-2 size-2 shrink-0 rounded-full bg-primary shadow-glow"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {data && data.totalPages > 1 && (
        <nav aria-label="Notification pages" className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Page {page} of {data.totalPages}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Newer
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= data.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Older
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}
