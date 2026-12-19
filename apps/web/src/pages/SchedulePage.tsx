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
import { Alert, Button, Dialog, SegmentedControl, toast } from '@sls/ui';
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

  const update = (next: Record<string, string>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) p.set(k, v);
    setParams(p, { replace: true });
  };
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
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
              <h2 className="ml-1 font-display text-lg font-semibold" aria-live="polite">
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

          {!weekReady ? (
            <div
              role="status"
              aria-label="Loading calendar"
              className="glass h-[560px] animate-pulse rounded-2xl motion-reduce:animate-none"
            />
          ) : view === 'agenda' ? (
            <AgendaList
              days={range.days}
              occurrences={occurrences.data?.occurrences ?? []}
              today={today}
              handlers={handlers}
            />
          ) : view === 'month' ? (
            <MonthGrid
              days={range.days}
              focusDate={date}
              occurrences={occurrences.data?.occurrences ?? []}
              today={today}
              handlers={handlers}
              onOpenDay={(day) => update({ view: 'day', date: day })}
            />
          ) : (
            <TimeGrid
              days={range.days}
              occurrences={occurrences.data?.occurrences ?? []}
              today={today}
              now={now}
              handlers={handlers}
            />
          )}
        </>
      )}

      <EventDialog state={eventDialog} onClose={() => setEventDialog(null)} />
      <OccurrenceDialog
        occurrence={openOccurrence}
        onClose={() => setOpenOccurrence(null)}
        onEditSeries={editSeries}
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
