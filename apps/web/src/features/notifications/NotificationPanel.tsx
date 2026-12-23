import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, CheckCheck, ChevronRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { formatRelative, type NotificationDTO } from '@sls/shared';
import { Button, Sheet, SheetContent, Skeleton, cn, toast } from '@sls/ui';
import { errorMessage } from '../../services/api';
import { notificationsApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { useUiStore } from '../../stores/ui';

/** The newest notifications, beside whatever you were doing. The page has the full history. */
export default function NotificationPanel() {
  const open = useUiStore((s) => s.alertsOpen);
  const setOpen = useUiStore((s) => s.setAlertsOpen);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent title="Latest notifications" side="right">
        <Body onClose={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery({
    queryKey: ['notifications', 'latest'],
    queryFn: () => notificationsApi.list(1, false, 12),
    staleTime: 0,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.notificationsAll });

  const openOne = async (n: NotificationDTO) => {
    onClose();
    if (n.link) navigate(n.link);
    if (n.readAt) return;
    try {
      await notificationsApi.markRead(n.id);
    } catch (error) {
      toast.error("That notification wasn't marked as read", { description: errorMessage(error) });
    } finally {
      void refresh();
    }
  };
  const readAll = async () => {
    try {
      await notificationsApi.markAllRead();
    } catch (error) {
      toast.error("Notifications weren't updated", { description: errorMessage(error) });
    } finally {
      void refresh();
    }
  };

  const items = list.data?.items ?? [];
  const unread = list.data?.unreadCount ?? 0;
  return (
    <>
      <div className="flex min-h-16 items-center gap-3 border-b border-border py-3 pr-16 pl-5">
        <p aria-hidden className="font-display text-lg font-semibold tracking-[-0.02em]">
          Latest
        </p>
        <p className="text-sm text-muted-foreground tabular">
          {list.data && (unread > 0 ? `${unread} unread` : 'All read')}
        </p>
        {unread > 0 && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={readAll}>
            <CheckCheck aria-hidden />
            Read all
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin]">
        {list.isPending ? (
          <div className="flex flex-col gap-2 p-2" aria-busy="true">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : list.isError ? (
          <div className="flex flex-col items-start gap-3 p-4" role="alert">
            <p className="text-sm text-muted-foreground">
              Notifications couldn't be loaded. {errorMessage(list.error)}
            </p>
            <Button size="sm" variant="outline" onClick={() => void list.refetch()}>
              Try again
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state m-2 flex flex-col items-start gap-2 rounded-panel p-6">
            <BellRing aria-hidden className="size-5 text-primary" />
            <p className="text-sm text-muted-foreground">
              Nothing yet. Reminders you set on events, tasks and bills arrive here.
            </p>
          </div>
        ) : (
          <ul className="stagger flex flex-col">
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => void openOne(n)}
                  className="flex w-full cursor-pointer items-start gap-3 rounded-control px-3 py-3 text-left transition-colors duration-(--duration-micro) hover:bg-surface/70"
                >
                  <span
                    aria-hidden
                    className={cn(
                      'mt-2 size-2 shrink-0 rounded-full',
                      n.readAt ? 'bg-surface' : 'bg-primary',
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        'block text-sm',
                        n.readAt ? 'text-muted-foreground' : 'font-medium',
                      )}
                    >
                      {n.title}
                      {!n.readAt && <span className="sr-only"> (unread)</span>}
                    </span>
                    {n.body && (
                      <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                        {n.body}
                      </span>
                    )}
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {formatRelative(new Date(n.createdAt))}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="border-t border-border p-3">
        <Button asChild variant="ghost" className="w-full">
          <Link to="/notifications" onClick={onClose}>
            See the full history
            <ChevronRight aria-hidden />
          </Link>
        </Button>
      </div>
    </>
  );
}
