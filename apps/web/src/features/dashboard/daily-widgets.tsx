import { useState, type ReactNode } from 'react';
import { reportQueued } from '../offline/useOffline';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Plus, TriangleAlert } from 'lucide-react';
import {
  type ScheduleTodayWidgetData,
  type TasksProgressWidgetData,
  type WeeklyProductivityWidgetData,
} from '@sls/shared';
import { Checkbox, cn, toast } from '@sls/ui';
import { AnimatedNumber } from '../../components/AnimatedNumber';
import { ProgressRing } from '../../components/ProgressRing';
import { errorMessage } from '../../services/api';
import { tasksApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { formatDateLabel, formatTimeRange } from '../schedule/calendar-utils';
import { dueLabel } from '../tasks/task-utils';

/** The way into a widget's page. */
export function WidgetLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="-my-1.5 -mr-1.5 inline-flex min-h-8 items-center gap-0.5 rounded-control py-1 pr-1 pl-2.5 text-sm text-muted-foreground transition-colors duration-150 hover:bg-surface hover:text-foreground pointer-coarse:min-h-11"
    >
      <span className="@max-[16rem]:sr-only">{children}</span>
      <ChevronRight aria-hidden className="size-4" />
    </Link>
  );
}

/** Today's events and routines, with what's next. */
export function ScheduleTodayContent({ data, now }: { data: ScheduleTodayWidgetData; now: Date }) {
  if (data.items.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 py-2">
        <p className="text-sm text-muted-foreground">Nothing scheduled today.</p>
        <Link
          to={`/schedule?view=day&date=${data.date}`}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 transition-colors duration-150 hover:text-foreground hover:underline"
        >
          <Plus aria-hidden className="size-4" />
          Plan your day
        </Link>
      </div>
    );
  }
  const ended = (i: (typeof data.items)[number]) =>
    !i.allDay && new Date(i.endAt).getTime() <= now.getTime();
  const begun = (i: (typeof data.items)[number]) =>
    !i.allDay && new Date(i.startAt).getTime() <= now.getTime();
  // The "now" line goes before the first item that hasn't started, unless one is under way.
  const underWay = data.items.some((i) => begun(i) && !ended(i));
  const lineBefore = underWay ? -1 : data.items.findIndex((i) => !i.allDay && !begun(i));
  return (
    <ol className="flex flex-col" aria-label="Today's schedule">
      {data.items.map((item, index) => {
        const past = ended(item);
        const current = begun(item) && !past;
        const next = item.occurrenceId === data.nextUpId;
        const [from, to] = item.allDay ? ['All day', ''] : formatTimeRange(item).split(' – ');
        return (
          <li key={item.occurrenceId}>
            {index === lineBefore && (
              <div aria-hidden className="flex items-center gap-3 py-1">
                <span className="w-[4.5rem] shrink-0 text-right text-xs font-medium text-primary">
                  Now
                </span>
                <span className="relative -mx-[3px] size-2 shrink-0">
                  <span className="absolute inset-0 animate-now rounded-full bg-primary" />
                  <span className="absolute inset-0 rounded-full bg-primary" />
                </span>
                <span className="h-px flex-1 bg-primary/50" />
              </div>
            )}
            <div className="flex items-stretch gap-3">
              <p
                className={cn(
                  'w-[4.5rem] shrink-0 py-2.5 text-right text-sm whitespace-nowrap tabular',
                  past ? 'text-muted-foreground' : 'text-foreground',
                )}
              >
                {from}
              </p>
              <span
                aria-hidden
                className={cn('w-0.5 shrink-0 rounded-full', past && 'opacity-40')}
                style={{ background: item.category?.color ?? 'var(--color-muted-foreground)' }}
              />
              <div
                className={cn('min-w-0 flex-1 rounded-control px-3 py-2', current && 'bg-surface')}
              >
                <p className="flex items-center gap-2 text-base leading-snug font-medium">
                  <span className={cn('truncate', past && 'font-normal text-muted-foreground')}>
                    {item.title}
                  </span>
                  {next && (
                    <span className="shrink-0 rounded-full bg-primary/15 px-2 text-xs text-primary">
                      {current ? 'Now' : 'Next'}
                    </span>
                  )}
                  {item.conflict && (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-warning">
                      <TriangleAlert aria-hidden className="size-3" />
                      Overlaps
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground tabular">
                  {to ? `until ${to}` : 'No set time'}
                  {item.routineProgress && item.routineProgress.total > 0
                    ? `, ${item.routineProgress.completed} of ${item.routineProgress.total} steps done`
                    : ''}
                </p>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Progress through today's to-dos, with the most pressing ones to tick off. */
export function TasksProgressContent({ data }: { data: TasksProgressWidgetData }) {
  const qc = useQueryClient();
  const [completing, setCompleting] = useState<string | null>(null);
  const total = data.completedToday + data.top.length;

  const complete = async (id: string, title: string) => {
    setCompleting(id);
    try {
      await tasksApi.setCompleted(id, true, title);
      toast.success('Done', { description: title });
    } catch (error) {
      if (reportQueued(error)) return;
      toast.error("That task wasn't updated", { description: errorMessage(error) });
    } finally {
      setCompleting(null);
      void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      void qc.invalidateQueries({ queryKey: queryKeys.tasksAll });
    }
  };

  if (data.percent === null) {
    return (
      <div className="flex flex-col items-start gap-3 py-2">
        <p className="text-sm text-muted-foreground">No tasks due today.</p>
        <WidgetLink to="/tasks">Add a task</WidgetLink>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-6">
      <div className="flex shrink-0 items-center gap-4 sm:flex-col sm:gap-2">
        <ProgressRing
          percent={data.percent}
          label="Today's tasks completed"
          className="w-24 sm:w-32"
        >
          <span className="font-display text-2xl font-semibold tracking-[-0.03em] tabular sm:text-3xl">
            <AnimatedNumber id="tasks-percent" value={data.percent} />
            <span className="text-base text-muted-foreground">%</span>
          </span>
        </ProgressRing>
        <p className="text-sm text-muted-foreground">
          {data.completedToday} done
          {data.overdue > 0 && <span className="text-destructive">, {data.overdue} overdue</span>}
        </p>
      </div>
      <div className="min-w-0 flex-1">
        {data.top.length > 0 && (
          <ul
            className="-mt-2.5 flex flex-col divide-y divide-border"
            aria-label="Still to do today"
          >
            {data.top.map((task) => (
              <li key={task.id} className="flex items-start gap-3 py-2.5">
                <Checkbox
                  className="mt-0.5"
                  aria-label={`Complete "${task.title}"`}
                  checked={false}
                  disabled={completing === task.id}
                  onCheckedChange={() => complete(task.id, task.title)}
                />
                <div className="min-w-0">
                  <p className="truncate text-base leading-snug">{task.title}</p>
                  <p
                    className={cn(
                      'text-xs',
                      task.overdue ? 'text-destructive' : 'text-muted-foreground',
                    )}
                  >
                    {task.overdue ? `Overdue, ${dueLabel(task)}` : dueLabel(task)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {total > data.top.length + data.completedToday && (
          <p className="mt-3 text-xs text-muted-foreground">More on the Tasks page.</p>
        )}
      </div>
    </div>
  );
}

const BAR_COLOR = 'var(--color-success)';
const CHART_HEIGHT = 96;

/**
 * Tasks completed per day this week (one series: one hue, no legend), with a hover tooltip per
 * bar and a table for screen readers. Routine completion is a separate figure, not a second axis.
 */
export function WeeklyProductivityContent({
  data,
  today,
}: {
  data: WeeklyProductivityWidgetData;
  today: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(5, ...data.days.map((d) => d.tasksCompleted));
  const rate =
    data.routineCompletionRate === null ? null : Math.round(data.routineCompletionRate * 100);
  const hovered = data.days.find((d) => d.date === hover);

  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <p className="text-sm">
          <span className="font-display text-2xl font-semibold tabular">{data.tasksCompleted}</span>{' '}
          <span className="text-muted-foreground">tasks done this week</span>
        </p>
        <p className="text-sm">
          <span className="font-display text-2xl font-semibold tabular">
            {rate === null ? '–' : `${rate}%`}
          </span>{' '}
          <span className="text-muted-foreground">
            {rate === null ? 'no routine steps planned yet' : 'of routine steps so far'}
          </span>
        </p>
      </div>

      <div className="relative mt-4" aria-hidden>
        <div className="flex items-end gap-2" style={{ height: CHART_HEIGHT }}>
          {data.days.map((d) => {
            const h =
              d.tasksCompleted === 0 ? 0 : Math.max(4, (d.tasksCompleted / max) * CHART_HEIGHT);
            return (
              <div
                key={d.date}
                className="relative flex h-full flex-1 items-end overflow-hidden rounded-[6px] bg-surface/60"
                onMouseEnter={() => setHover(d.date)}
                onMouseLeave={() => setHover(null)}
              >
                <div
                  className={cn(
                    'w-full origin-bottom animate-grow-y rounded-[6px] transition-opacity',
                    hover && hover !== d.date && 'opacity-50',
                  )}
                  style={{ height: h, background: BAR_COLOR }}
                />
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex gap-2">
          {data.days.map((d) => (
            <span
              key={d.date}
              className={cn(
                'flex-1 text-center text-xs',
                d.date === today ? 'font-semibold text-foreground' : 'text-muted-foreground',
              )}
            >
              {formatDateLabel(d.date, { weekday: 'narrow' })}
            </span>
          ))}
        </div>
        {hovered && (
          <div className="glass-strong pointer-events-none absolute -top-2 left-1/2 z-10 -translate-x-1/2 -translate-y-full rounded-control px-3 py-2 text-xs whitespace-nowrap">
            <p className="font-medium">
              {formatDateLabel(hovered.date, { weekday: 'long', month: 'short', day: 'numeric' })}
            </p>
            <p className="text-muted-foreground tabular">
              {hovered.tasksCompleted} {hovered.tasksCompleted === 1 ? 'task' : 'tasks'} done
              {hovered.routineStepsPlanned > 0 &&
                `, ${hovered.routineStepsCompleted} of ${hovered.routineStepsPlanned} routine steps`}
            </p>
          </div>
        )}
      </div>

      <div className="sr-only">
        <table>
          <caption>Completed per day this week</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Tasks done</th>
              <th scope="col">Routine steps done</th>
            </tr>
          </thead>
          <tbody>
            {data.days.map((d) => (
              <tr key={d.date}>
                <th scope="row">
                  {formatDateLabel(d.date, { weekday: 'long', month: 'short', day: 'numeric' })}
                </th>
                <td>{d.tasksCompleted}</td>
                <td>
                  {d.routineStepsCompleted} of {d.routineStepsPlanned}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
