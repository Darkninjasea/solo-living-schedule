import { useMemo, useState } from 'react';
import { Check, SlidersHorizontal } from 'lucide-react';
import { APP_TIMEZONE, isWidgetImplemented, minutesIntoLocalDay, todayLocal } from '@sls/shared';
import { RoomStage, STAGE_HEIGHT } from '../features/room/RoomStage';
import { can3D } from '../features/room/can-3d';
import { roomState } from '../features/room/room-state';
import { isLowPower } from '../lib/motion';
import { useUiStore } from '../stores/ui';
import { Alert, Button, Skeleton } from '@sls/ui';
import { CustomizePanel } from '../features/dashboard/CustomizePanel';
import { DayHero } from '../features/dashboard/DayHero';
import { useDashboard, useResetLayout, useSaveLayout } from '../features/dashboard/useDashboard';
import { fillRows, heroFigures, isDrawn } from '../features/dashboard/arrange';
import { LiveWidget } from '../features/dashboard/widgets';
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
  const payloads = new Map(data?.widgets.map((w) => [w.id, w]) ?? []);
  const scheduleWidget = payloads.get('schedule-today');
  const scheduleToday =
    scheduleWidget?.status === 'ready' && scheduleWidget.id === 'schedule-today'
      ? scheduleWidget.data
      : null;

  const tasks = live.some((w) => w.id === 'tasks-progress') && payloads.get('tasks-progress');
  const progress =
    tasks &&
    tasks.status === 'ready' &&
    tasks.id === 'tasks-progress' &&
    tasks.data.percent !== null
      ? { percent: tasks.data.percent, done: tasks.data.completedToday }
      : null;

  const drawn = live.filter((w) => {
    const payload = payloads.get(w.id);
    return payload !== undefined && isDrawn(payload);
  });
  // The room is the default where the device can carry it; anyone can ask for it, or put it away.
  const { homeView, setHomeView } = useUiStore();
  const [able, setAble] = useState(can3D);
  const wantsRoom = able && (homeView ? homeView === 'room' : !isLowPower(navigator));
  const showRoom = wantsRoom && data !== undefined;
  const minute = Math.floor(now.getTime() / 60_000);
  const room = useMemo(() => {
    if (!data || !showRoom) return null;
    const shown = new Set(data.layout.filter((w) => w.visible).map((w) => w.id));
    return roomState(
      data.widgets.filter((w) => shown.has(w.id)),
      new Date(minute * 60_000),
      timeZone,
    );
  }, [data, showRoom, minute, timeZone]);

  const spans = fillRows(drawn.map((w) => ({ id: w.id, size: w.size })));

  return (
    <div className="flex flex-col gap-6">
      <DayHero
        now={now}
        timeZone={timeZone}
        displayName={displayName}
        schedule={scheduleToday}
        figures={heroFigures(live.flatMap((w) => payloads.get(w.id) ?? []))}
        progress={progress}
        onRoom={able && !showRoom && data ? () => setHomeView('room') : undefined}
        room={
          room
            ? (next) => (
                <RoomStage
                  state={room}
                  date={todayLocal(now, timeZone)}
                  minutes={minutesIntoLocalDay(now, timeZone)}
                  onFail={() => setAble(false)}
                  onSimple={() => setHomeView('simple')}
                >
                  {next}
                </RoomStage>
              )
            : wantsRoom && dashboard.isPending
              ? () => <div aria-hidden className={STAGE_HEIGHT} />
              : undefined
        }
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
          <Skeleton className="h-72 sm:col-span-2" />
          <Skeleton className="h-72 sm:col-span-2" />
          <Skeleton className="h-72 sm:col-span-2" />
          <Skeleton className="h-72 sm:col-span-2" />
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
            {drawn.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {drawn.map((w, i) => {
                  const payload = payloads.get(w.id);
                  return payload ? (
                    <LiveWidget
                      key={w.id}
                      payload={payload}
                      now={now}
                      size={w.size}
                      span={spans.get(w.id)}
                      eager={i < 3}
                    />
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
        </>
      )}
    </div>
  );
}
