import { Moon, Plus, Sunrise } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  addDays,
  toLocalDate,
  type OccurrenceDTO,
  type OccurrencesResponse,
  type ScheduleDTO,
} from '@sls/shared';
import { Button, Checkbox, Skeleton, toast } from '@sls/ui';
import { errorMessage } from '../../services/api';
import { schedulesApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { formatDateLabel, formatTimeRange } from './calendar-utils';
import { refreshScheduleData, useOccurrences } from './useSchedule';

/**
 * Morning and evening routines: today's checklist for each, or when each runs next.
 */
export function RoutinesPanel({
  today,
  onNew,
  onEdit,
}: {
  today: string;
  onNew: (period: 'MORNING' | 'EVENING') => void;
  onEdit: (schedule: ScheduleDTO) => void;
}) {
  const end = addDays(today, 7);
  const qc = useQueryClient();
  const week = useOccurrences(today, end);

  const routines = new Map<string, OccurrenceDTO>();
  for (const occ of week.data?.occurrences ?? []) {
    if (occ.kind === 'ROUTINE' && !routines.has(occ.scheduleId)) routines.set(occ.scheduleId, occ);
  }
  const list = [...routines.values()];

  const toggle = async (occ: OccurrenceDTO, stepId: string, completed: boolean) => {
    const key = queryKeys.occurrences(today, end);
    const previous = qc.getQueryData<OccurrencesResponse>(key);
    qc.setQueryData<OccurrencesResponse>(
      key,
      (data) =>
        data && {
          ...data,
          occurrences: data.occurrences.map((o) =>
            o.id === occ.id && o.routine
              ? {
                  ...o,
                  routine: {
                    ...o.routine,
                    steps: o.routine.steps.map((s) => (s.id === stepId ? { ...s, completed } : s)),
                    completedCount: o.routine.completedCount + (completed ? 1 : -1),
                  },
                }
              : o,
          ),
        },
    );
    try {
      await schedulesApi.setStep(occ.scheduleId, stepId, occ.routine!.date, completed);
      refreshScheduleData(qc);
    } catch (error) {
      qc.setQueryData(key, previous);
      toast.error("That step wasn't updated", { description: errorMessage(error) });
    }
  };

  const edit = async (occ: OccurrenceDTO) => {
    try {
      onEdit((await schedulesApi.get(occ.scheduleId)).schedule);
    } catch (error) {
      toast.error("That routine couldn't be opened", { description: errorMessage(error) });
    }
  };

  const section = (period: 'MORNING' | 'EVENING') => {
    const items = list.filter((o) => o.routinePeriod === period);
    const Icon = period === 'MORNING' ? Sunrise : Moon;
    const label = period === 'MORNING' ? 'Morning' : 'Evening';
    return (
      <section aria-labelledby={`routines-${period}`} className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2
            id={`routines-${period}`}
            className="flex items-center gap-2 font-display text-lg font-semibold"
          >
            <Icon aria-hidden className="size-5 text-primary" />
            {label}
          </h2>
          <Button variant="ghost" size="sm" onClick={() => onNew(period)}>
            <Plus aria-hidden />
            New {label.toLowerCase()} routine
          </Button>
        </div>
        {items.length === 0 ? (
          <p className="empty-state rounded-panel p-4 text-sm text-muted-foreground">
            No {label.toLowerCase()} routine yet. A routine is a short checklist that repeats at the
            same time.
          </p>
        ) : (
          items.map((occ) => {
            const isToday = occ.routine?.date === today;
            const done = occ.routine?.completedCount ?? 0;
            const total = occ.routine?.totalCount ?? 0;
            return (
              <article
                key={occ.scheduleId}
                aria-label={occ.title}
                className="glass rounded-panel p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-medium">{occ.title}</h3>
                    <p className="text-sm text-muted-foreground">
                      {isToday
                        ? `Today, ${formatTimeRange(occ)}`
                        : `Next: ${formatDateLabel(toLocalDate(new Date(occ.startAt)), { weekday: 'long' })}, ${formatTimeRange(occ)}`}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => edit(occ)}>
                    Edit
                  </Button>
                </div>
                {total > 0 && (
                  <>
                    <div
                      className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface"
                      role="progressbar"
                      aria-label={`${occ.title} progress`}
                      aria-valuemin={0}
                      aria-valuemax={total}
                      aria-valuenow={isToday ? done : 0}
                    >
                      <div
                        className="h-full origin-left animate-grow-x rounded-full bg-success transition-[width] duration-300"
                        style={{ width: `${isToday && total ? (done / total) * 100 : 0}%` }}
                      />
                    </div>
                    <ul className="mt-4 flex flex-col gap-2.5">
                      {occ.routine!.steps.map((step) => (
                        <li key={step.id}>
                          <label className="flex items-center gap-3 text-sm">
                            <Checkbox
                              checked={isToday && step.completed}
                              disabled={!isToday}
                              onCheckedChange={(v) => toggle(occ, step.id, v === true)}
                            />
                            <span
                              className={
                                isToday && step.completed
                                  ? 'text-muted-foreground line-through'
                                  : undefined
                              }
                            >
                              {step.title}
                            </span>
                            {step.durationMinutes && (
                              <span className="text-xs text-muted-foreground">
                                {step.durationMinutes} min
                              </span>
                            )}
                          </label>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </article>
            );
          })
        )}
      </section>
    );
  };

  if (week.isPending) return <Skeleton className="h-64" />;
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      {section('MORNING')}
      {section('EVENING')}
    </div>
  );
}
