import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, Coffee, MoveRight, TriangleAlert } from 'lucide-react';
import type { DayOptimization, ScheduleSuggestion } from '@sls/shared';
import {
  Button,
  DialogBody,
  DialogContent,
  DialogFooter,
  Skeleton,
  Spinner,
  cn,
  toast,
} from '@sls/ui';
import { useAccess } from '../../hooks/useAccess';
import { api, errorMessage } from '../../services/api';
import { schedulesApi, tasksApi } from '../../services/endpoints';

const ICONS = {
  move: MoveRight,
  'task-time': Clock,
  overload: TriangleAlert,
  break: Coffee,
} as const;

/**
 * V2: "a better day". The optimiser suggests what to move when things overlap and when to do
 * the day's tasks. Nothing changes until the person presses Apply on a suggestion.
 */
export function OptimizeDialog({ date, onClose }: { date: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useAccess();
  const plan = useQuery({
    queryKey: ['optimize', date],
    queryFn: () => api<DayOptimization>(`/schedules/optimize?date=${date}`),
    // Always fresh: the day may have changed since the panel was last open.
    staleTime: 0,
    gcTime: 0,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());

  const apply = async (s: ScheduleSuggestion) => {
    setBusy(s.key);
    try {
      if (s.move) {
        await schedulesApi.moveOccurrence(s.move.scheduleId, s.move.originalStart, {
          startDate: s.move.date,
          startTime: s.move.startTime,
          endDate: s.move.date,
          endTime: s.move.endTime,
        });
      } else if (s.task) {
        await tasksApi.update(s.task.id, { dueDate: s.task.date, dueTime: s.task.time });
      }
      setDone((d) => new Set(d).add(s.key));
      toast.success(s.title.replace(/^Move/, 'Moved').replace(/^Do/, 'Planned'));
      void qc.invalidateQueries({ queryKey: ['occurrences'] });
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['optimize'] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const mayApply = (s: ScheduleSuggestion) =>
    s.move
      ? can('schedule.reschedule')
      : s.task
        ? can('tasks.progress') || can('tasks.assign')
        : false;

  return (
    <DialogContent
      title="A better day"
      description="Suggestions only: nothing changes until you apply one."
      size="md"
    >
      <DialogBody className="flex flex-col gap-4">
        {plan.isPending ? (
          <Skeleton className="h-32" />
        ) : plan.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(plan.error)}
          </p>
        ) : (
          <>
            <p className="text-sm font-medium" data-testid="optimize-headline">
              {plan.data.headline}
            </p>
            {plan.data.suggestions.length > 0 && (
              <ul className="flex flex-col gap-3" aria-label="Suggestions">
                {plan.data.suggestions.map((s) => {
                  const Icon = ICONS[s.kind];
                  const applied = done.has(s.key);
                  const actionable = s.kind === 'move' || s.kind === 'task-time';
                  return (
                    <li
                      key={s.key}
                      className={cn(
                        'flex gap-3 rounded-control border border-border/60 bg-background/30 p-3',
                        applied && 'opacity-70',
                      )}
                    >
                      <Icon
                        aria-hidden
                        className={cn(
                          'mt-0.5 size-4 shrink-0',
                          actionable ? 'text-primary' : 'text-warning',
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{s.title}</p>
                        <p className="text-sm text-muted-foreground">{s.reason}</p>
                      </div>
                      {actionable &&
                        (applied ? (
                          <span className="inline-flex items-center gap-1 self-center text-sm text-success">
                            <Check aria-hidden className="size-4" />
                            Done
                          </span>
                        ) : mayApply(s) ? (
                          <Button
                            size="sm"
                            className="self-center"
                            onClick={() => void apply(s)}
                            disabled={busy !== null}
                            aria-label={`Apply: ${s.title}`}
                          >
                            {busy === s.key && <Spinner label="Applying" />}
                            Apply
                          </Button>
                        ) : null)}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
