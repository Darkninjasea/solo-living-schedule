import { useState } from 'react';
import { Check, SlidersHorizontal } from 'lucide-react';
import { APP_TIMEZONE, isWidgetImplemented } from '@sls/shared';
import { Alert, Button, Skeleton } from '@sls/ui';
import { CustomizePanel } from '../features/dashboard/CustomizePanel';
import { DayHero } from '../features/dashboard/DayHero';
import { useDashboard, useResetLayout, useSaveLayout } from '../features/dashboard/useDashboard';
import { DormantWidget, LiveWidget } from '../features/dashboard/widgets';
import { useMe } from '../hooks/useAuth';
import { PartnerStrip } from '../features/partner/PartnerStrip';
import { useNow } from '../hooks/useNow';
import { errorMessage } from '../services/api';

export function DashboardPage() {
  const now = useNow(1000);
  const me = useMe();
  const dashboard = useDashboard();
  const saveLayout = useSaveLayout();
  const resetLayout = useResetLayout();
  const [customizing, setCustomizing] = useState(false);

  const data = dashboard.data;
  const timeZone = data?.timezone ?? APP_TIMEZONE;
  const displayName = data?.owner.displayName ?? me.data?.user.displayName ?? '';
  const visible = data?.layout.filter((w) => w.visible) ?? [];
  const live = visible.filter((w) => isWidgetImplemented(w.id));
  const dormant = visible.filter((w) => !isWidgetImplemented(w.id));
  const payloads = new Map(data?.widgets.map((w) => [w.id, w]) ?? []);
  const scheduleWidget = payloads.get('schedule-today');
  const scheduleToday =
    scheduleWidget?.status === 'ready' && scheduleWidget.id === 'schedule-today'
      ? scheduleWidget.data
      : null;

  return (
    <div className="flex flex-col gap-10">
      <DayHero
        now={now}
        timeZone={timeZone}
        displayName={displayName}
        schedule={scheduleToday}
        actions={
          <Button
            variant={customizing ? 'default' : 'outline'}
            size="sm"
            onClick={() => setCustomizing((c) => !c)}
            aria-expanded={customizing}
            aria-controls="customize-region"
          >
            {customizing ? <Check aria-hidden /> : <SlidersHorizontal aria-hidden />}
            {customizing ? 'Done' : 'Customize'}
          </Button>
        }
      />

      <PartnerStrip />

      {dashboard.isPending && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
          <Skeleton className="h-64 sm:col-span-2" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      )}

      {dashboard.isError && (
        <Alert variant="destructive">
          <span>
            Your dashboard couldn't be loaded. {errorMessage(dashboard.error)}{' '}
            <button
              type="button"
              className="font-medium underline"
              onClick={() => dashboard.refetch()}
            >
              Try again
            </button>
          </span>
        </Alert>
      )}

      {data && customizing && (
        <div id="customize-region">
          <CustomizePanel
            layout={data.layout}
            onChange={(layout) => saveLayout.mutate(layout)}
            onReset={() => resetLayout.mutate()}
            resetting={resetLayout.isPending}
          />
        </div>
      )}

      {data && !customizing && (
        <>
          <section aria-label="Live widgets">
            {live.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {live.map((w) => {
                  const payload = payloads.get(w.id);
                  return payload ? (
                    <LiveWidget key={w.id} payload={payload} now={now} size={w.size} />
                  ) : null;
                })}
              </div>
            ) : (
              <p className="text-muted-foreground">
                All live widgets are hidden.{' '}
                <button
                  type="button"
                  className="text-primary underline-offset-4 hover:underline"
                  onClick={() => setCustomizing(true)}
                >
                  Choose what to show
                </button>
              </p>
            )}
          </section>

          {dormant.length > 0 && (
            <section aria-labelledby="upcoming-heading">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                <h2
                  id="upcoming-heading"
                  className="font-display text-lg font-semibold tracking-[-0.01em]"
                >
                  On the way
                </h2>
                <p className="text-sm text-muted-foreground">
                  These fill in with your real records as each module is built.
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 sm:gap-3 xl:grid-cols-4">
                {dormant.map((w) => (
                  <DormantWidget key={w.id} id={w.id} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
