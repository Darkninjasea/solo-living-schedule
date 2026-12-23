import { WeekStrip } from '../features/schedule/WeekStrip';
import { useSwipe } from '../hooks/useSwipe';
import { useNewFromLink } from '../hooks/useNewFromLink';
import { useEffect, useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import { useAccess } from '../hooks/useAccess';
import { useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus, Sparkles } from 'lucide-react';
import {
  isLocalDate,
  todayLocal,
  type OccurrenceDTO,
  type OccurrencesResponse,
  type ScheduleDTO,
} from '@sls/shared';
import { Alert, Input, Select, Button, Dialog, SegmentedControl, toast } from '@sls/ui';
import { IS_CLAUDE } from '../services/platform';
import { OptimizeDialog } from '../features/schedule/OptimizeDialog';
import {
  isValidView,
  shiftDate,
  viewRange,
  viewTitle,
  type CalendarView,
  type MoveTarget,
} from '../features/schedule/calendar-utils';
import { EventDialog, type EventDialogState } from '../features/schedule/EventDialog';
import { MonthGrid } from '../features/schedule/MonthGrid';
import { AgendaList } from '../features/schedule/AgendaList';
import { OccurrenceDialog } from '../features/schedule/OccurrenceDialog';
import { RoutinesPanel } from '../features/schedule/RoutinesPanel';
import { TimeGrid, type CalendarHandlers } from '../features/schedule/TimeGrid';
import { ConflictCancelled, useConflictGuard } from '../features/schedule/useConflictGuard';
import {
  refreshScheduleData,
  useOccurrences,
  useWeekStart,
  useCategories,
} from '../features/schedule/useSchedule';
import { useNow } from '../hooks/useNow';
import { errorMessage } from '../services/api';
import { schedulesApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';
import { zonedTimeToUtc } from '@sls/shared';

function defaultView(): CalendarView {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches
    ? 'week'
    : 'day';
}

export function SchedulePage() {
  const now = useNow(60_000);
  const today = todayLocal(now);
  const [params, setParams] = useSearchParams();
  const view: CalendarView = isValidView(params.get('view'))
    ? (params.get('view') as CalendarView)
    : defaultView();
  const dateParam = params.get('date');
  const date = dateParam && isLocalDate(dateParam) ? dateParam : today;
  const tab = params.get('tab') === 'routines' ? 'routines' : 'calendar';
  const { weekStartsOn, ready: weekReady } = useWeekStart();
  const range = viewRange(view, date, weekStartsOn);
  const occurrences = useOccurrences(range.start, range.end, weekReady);
  const qc = useQueryClient();
  const { guard, conflictDialog } = useConflictGuard();

  const [eventDialog, setEventDialog] = useState<EventDialogState | null>(null);
  const { can, isPartner, ownerName } = useAccess();
  const [openOccurrence, setOpenOccurrence] = useState<OccurrenceDTO | null>(null);

  useNewFromLink(() => {
    if (can('schedule.create')) setEventDialog({ mode: 'create', defaults: { date } });
  });

  // Filtering happens on what is already loaded, so it answers as you type.
  const categories = useCategories();
  const [find, setFind] = useState('');
  const [category, setCategory] = useState('');
  const needle = find.trim().toLocaleLowerCase();
  const all = occurrences.data?.occurrences ?? [];
  const visible =
    needle || category
      ? all.filter(
          (o) =>
            (!category || o.category?.id === category) &&
            (!needle ||
              o.title.toLocaleLowerCase().includes(needle) ||
              (o.location ?? '').toLocaleLowerCase().includes(needle)),
        )
      : all;

  // Moving through time slides the way you went; changing the view rises in place.
  const place = `${view} ${range.start}`;
  const [shown, setShown] = useState({ place, view, start: range.start, motion: '' });
  if (shown.place !== place) {
    setShown({
      place,
      view,
      start: range.start,
      motion:
        shown.view !== view
          ? 'animate-rise-in'
          : range.start > shown.start
            ? 'animate-slide-next'
            : 'animate-slide-prev',
    });
  }

  const update = (next: Record<string, string>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) p.set(k, v);
    setParams(p, { replace: true });
  };
  const swipe = useSwipe((direction) => update({ date: shiftDate(view, date, direction) }));
  // V2: "?optimize=1" (from the dashboard or a suggestion) opens the better-day panel.
  const optimizing = !IS_CLAUDE && params.get('optimize') === '1';
  const closeOptimize = () => {
    const p = new URLSearchParams(params);
    p.delete('optimize');
    setParams(p, { replace: true });
  };

  useEffect(() => {
    document.title = 'Daily Schedule · SOLO LIVING SCHEDULE';
  }, []);

  const handlers: CalendarHandlers = {
    onOpen: setOpenOccurrence,
    onCreate: (day, time) => {
      if (!can('schedule.create')) {
        toast.error(`${ownerName} hasn't given your account permission to add schedules.`);
        return;
      }
      setEventDialog({ mode: 'create', defaults: { date: day, time } });
    },
    onMove: async (occ: OccurrenceDTO, target: MoveTarget) => {
      if (!can('schedule.reschedule')) {
        toast.error(`${ownerName} hasn't given your account permission to reschedule.`);
        return;
      }
      // Optimistic: show the new position right away, then confirm with the server.
      const key = queryKeys.occurrences(range.start, range.end);
      const previous = qc.getQueryData<OccurrencesResponse>(key);
      const newStart = zonedTimeToUtc(target.startDate, target.startTime ?? '00:00');
      const duration = new Date(occ.endAt).getTime() - new Date(occ.startAt).getTime();
      qc.setQueryData<OccurrencesResponse>(
        key,
        (data) =>
          data && {
            ...data,
            occurrences: data.occurrences.map((o) =>
              o.id === occ.id
                ? {
                    ...o,
                    startAt: newStart.toISOString(),
                    endAt: new Date(newStart.getTime() + duration).toISOString(),
                  }
                : o,
            ),
          },
      );
      try {
        await guard(
          (confirmConflicts, slot) =>
            schedulesApi.moveOccurrence(occ.scheduleId, occ.originalStart, {
              ...target,
              ...(slot
                ? {
                    startDate: slot.startDate,
                    startTime: slot.startTime,
                    endDate: slot.endDate,
                    endTime: slot.endTime,
                  }
                : {}),
              confirmConflicts,
            }),
          { retime: !occ.allDay },
        );
        toast.success(occ.recurring ? 'Moved this occurrence only' : 'Event moved', {
          description: occ.recurring ? 'To move every occurrence, edit the series.' : undefined,
        });
      } catch (error) {
        qc.setQueryData(key, previous);
        if (!(error instanceof ConflictCancelled))
          toast.error("The event wasn't moved", { description: errorMessage(error) });
      } finally {
        refreshScheduleData(qc);
      }
    },
  };

  const editSeries = (schedule: ScheduleDTO) => {
    setOpenOccurrence(null);
    setEventDialog({ mode: 'edit', schedule });
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <PageTitle>Daily Schedule</PageTitle>
          <p className="mt-3 text-muted-foreground">
            {isPartner
              ? `${ownerName}’s calendar and routines, in Manila time.`
              : 'Your calendar and routines, in Manila time.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="Section"
            value={tab}
            onValueChange={(t) => update({ tab: t })}
            options={[
              { value: 'calendar', label: 'Calendar' },
              { value: 'routines', label: 'Routines' },
            ]}
          />
          {!IS_CLAUDE && (
            <Button variant="outline" onClick={() => update({ optimize: '1' })}>
              <Sparkles aria-hidden />
              Better day
            </Button>
          )}
          {can('schedule.create') && (
            <Button
              onClick={() =>
                setEventDialog({
                  mode: 'create',
                  defaults: { date: view === 'month' || view === 'agenda' ? today : date },
                })
              }
            >
              <Plus aria-hidden />
              New event
            </Button>
          )}
        </div>
      </header>

      {tab === 'routines' ? (
        <RoutinesPanel
          today={today}
          onNew={(period) =>
            setEventDialog({
              mode: 'create',
              defaults: { kind: 'ROUTINE', routinePeriod: period, date: today },
            })
          }
          onEdit={editSeries}
        />
      ) : (
        <>
          <div className="glass-float sticky top-[4.5rem] z-20 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-panel p-2 max-sm:static">
            <div className="flex items-center gap-2 max-sm:w-full max-sm:flex-wrap">
              <Button variant="outline" size="sm" onClick={() => update({ date: today })}>
                Today
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Previous ${view === 'agenda' ? 'two weeks' : view}`}
                onClick={() => update({ date: shiftDate(view, date, -1) })}
              >
                <ChevronLeft aria-hidden />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Next ${view === 'agenda' ? 'two weeks' : view}`}
                onClick={() => update({ date: shiftDate(view, date, 1) })}
              >
                <ChevronRight aria-hidden />
              </Button>
              <h2
                className="ml-1 font-display text-base font-semibold max-sm:order-first max-sm:basis-full max-sm:pt-1 sm:text-lg"
                aria-live="polite"
              >
                {weekReady || view === 'day' ? viewTitle(view, date, range) : '\u00a0'}
              </h2>
            </div>
            <SegmentedControl
              label="Calendar view"
              value={view}
              onValueChange={(v) => update({ view: v })}
              options={[
                { value: 'day', label: 'Day' },
                { value: 'week', label: 'Week' },
                { value: 'month', label: 'Month' },
                { value: 'agenda', label: 'Agenda' },
              ]}
            />
          </div>

          {occurrences.isError && (
            <Alert variant="destructive">
              <span>
                Your calendar couldn't be loaded. {errorMessage(occurrences.error)}{' '}
                <button
                  type="button"
                  className="font-medium underline"
                  onClick={() => occurrences.refetch()}
                >
                  Try again
                </button>
              </span>
            </Alert>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="search"
              aria-label="Filter the calendar"
              placeholder="Filter by title or place"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              className="max-w-64 min-w-0 flex-1"
            />
            <Select
              aria-label="Filter by category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-40 sm:w-44"
            >
              <option value="">All categories</option>
              {categories.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            {(needle || category) && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                {visible.length === 0
                  ? 'Nothing matches here'
                  : `Showing ${visible.length} of ${all.length}`}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFind('');
                    setCategory('');
                  }}
                >
                  Clear
                </Button>
              </p>
            )}
          </div>

          {view === 'day' && weekReady && (
            <WeekStrip
              days={viewRange('week', date, weekStartsOn).days}
              selected={date}
              today={today}
              onSelect={(day) => update({ date: day })}
            />
          )}

          <div key={place} className={shown.motion} {...(view === 'week' ? {} : swipe)}>
            {!weekReady ? (
              <div
                role="status"
                aria-label="Loading calendar"
                className="skeleton h-[560px] rounded-shell"
              />
            ) : view === 'agenda' ? (
              <AgendaList
                days={range.days}
                occurrences={visible}
                today={today}
                handlers={handlers}
              />
            ) : view === 'month' ? (
              <MonthGrid
                days={range.days}
                focusDate={date}
                occurrences={visible}
                today={today}
                handlers={handlers}
                onOpenDay={(day) => update({ view: 'day', date: day })}
              />
            ) : (
              <TimeGrid
                days={range.days}
                occurrences={visible}
                today={today}
                now={now}
                handlers={handlers}
              />
            )}
          </div>
        </>
      )}

      <EventDialog state={eventDialog} onClose={() => setEventDialog(null)} />
      <OccurrenceDialog
        occurrence={openOccurrence}
        onClose={() => setOpenOccurrence(null)}
        onEditSeries={editSeries}
        onDuplicate={(schedule, day) => {
          setOpenOccurrence(null);
          setEventDialog({ mode: 'create', defaults: { date: day }, copyOf: schedule });
        }}
      />
      {conflictDialog}
      <Dialog
        open={optimizing}
        onOpenChange={(o) => {
          if (!o) closeOptimize();
        }}
      >
        {optimizing && (
          <OptimizeDialog
            date={view === 'month' || view === 'agenda' ? today : date}
            onClose={closeOptimize}
          />
        )}
      </Dialog>
    </div>
  );
}
