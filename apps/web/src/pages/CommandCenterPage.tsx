import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  CalendarDays,
  Check,
  ClipboardList,
  HeartPulse,
  ListChecks,
  NotebookPen,
  Plus,
  Star,
  TriangleAlert,
  WandSparkles,
  type LucideIcon,
} from 'lucide-react';
import {
  ACTIVITY_STATUS_LABELS,
  NOTE_KIND_LABELS,
  PRIORITY_LABELS,
  addDays,
  formatLongDate,
  toLocalDate,
  todayLocal,
  type ActivityStatus,
  type CommandCenterDTO,
  type NoteKind,
  type OccurrenceDTO,
  type ScheduleDTO,
  type TaskDTO,
} from '@sls/shared';
import { noteInputSchema } from '@sls/validation';
import {
  Badge,
  Button,
  Checkbox,
  Input,
  Label,
  Select,
  Skeleton,
  Switch,
  Textarea,
  cn,
  toast,
} from '@sls/ui';
import { PageTitle } from '../components/PageTitle';
import { PlannerBox } from '../features/partner/PlannerBox';
import { reportQueued } from '../features/offline/useOffline';
import { EventDialog, type EventDialogState } from '../features/schedule/EventDialog';
import { OccurrenceDialog } from '../features/schedule/OccurrenceDialog';
import { formatTimeRange } from '../features/schedule/calendar-utils';
import { TaskDialog } from '../features/tasks/TaskDialog';
import { dueLabel } from '../features/tasks/task-utils';
import { useAccess } from '../hooks/useAccess';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { commandCenterApi, notesApi, schedulesApi, tasksApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

const LIFESTYLE = new Set(['exercise', 'rest', 'household']);

const clock = (iso: string) =>
  new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

function untilWords(iso: string, now: number): string {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `in ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `in ${h} h${m ? ` ${m} min` : ''}`;
}

function Panel({
  id,
  title,
  Icon,
  action,
  className,
  children,
}: {
  id: string;
  title: string;
  Icon: LucideIcon;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`cc-${id}`} className={cn('glass-spot rounded-panel p-5', className)}>
      <header className="flex items-center gap-3">
        <span className="icon-chip grid size-8 place-items-center rounded-[9px]">
          <Icon aria-hidden className="size-4" />
        </span>
        <h2
          id={`cc-${id}`}
          className="font-display text-[0.9375rem] font-semibold tracking-[-0.01em]"
        >
          {title}
        </h2>
        {action && <div className="ml-auto flex items-center gap-2">{action}</div>}
      </header>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

/** The Partner Assistant Command Center: one screen to run the day from. */
export function CommandCenterPage() {
  const qc = useQueryClient();
  const { can, ownerName } = useAccess();
  const [now, setNow] = useState(() => Date.now());
  const [eventDialog, setEventDialog] = useState<EventDialogState | null>(null);
  const [occurrence, setOccurrence] = useState<OccurrenceDTO | null>(null);
  const [taskDialog, setTaskDialog] = useState<{ task: TaskDTO | null } | null>(null);
  const center = useQuery({
    queryKey: queryKeys.commandCenter,
    queryFn: commandCenterApi.get,
    refetchInterval: 60_000,
  });

  useEffect(() => {
    document.title = 'Command Center · SOLO LIVING SCHEDULE';
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.commandCenter });
    void qc.invalidateQueries({ queryKey: queryKeys.occurrencesAll });
    void qc.invalidateQueries({ queryKey: queryKeys.tasksAll });
  };
  const setStatus = useMutation({
    mutationFn: ({ occ, status }: { occ: OccurrenceDTO; status: ActivityStatus }) =>
      schedulesApi.setStatus(occ.scheduleId, occ.originalStart, status),
    onSuccess: (_d, v) => {
      toast.success(`“${v.occ.title}” marked ${ACTIVITY_STATUS_LABELS[v.status].toLowerCase()}`);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const complete = useMutation({
    mutationFn: ({ task, done }: { task: TaskDTO; done: boolean }) =>
      tasksApi.setCompleted(task.id, done, task.title),
    onSuccess: refresh,
    onError: (e) => {
      if (!reportQueued(e)) toast.error(errorMessage(e));
    },
  });

  const data = center.data;
  const today = data?.date ?? todayLocal();

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <PageTitle icon={ClipboardList}>Command Center</PageTitle>
          <p className="mt-3 text-muted-foreground">
            Helping {ownerName} on {formatLongDate(new Date(now))}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('schedule.create') && (
            <Button onClick={() => setEventDialog({ mode: 'create', defaults: { date: today } })}>
              <Plus aria-hidden />
              Add to schedule
            </Button>
          )}
          {can('tasks.assign') && (
            <Button variant="outline" onClick={() => setTaskDialog({ task: null })}>
              <ListChecks aria-hidden />
              New task
            </Button>
          )}
        </div>
      </header>

      {center.isPending ? (
        <div className="grid gap-4 lg:grid-cols-3" aria-busy="true">
          <Skeleton className="h-56 lg:col-span-2" />
          <Skeleton className="h-56" />
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      ) : center.isError ? (
        <p className="text-destructive">{errorMessage(center.error)}</p>
      ) : (
        data && (
          <>
            <div className="grid gap-4 lg:grid-cols-3">
              <NowAndNext data={data} now={now} onOpen={setOccurrence} />
              <Attention
                data={data}
                now={now}
                canEdit={can('schedule.edit')}
                onStatus={(occ, status) => setStatus.mutate({ occ, status })}
                onOpen={setOccurrence}
              />
            </div>
            {(can('schedule.view') || can('tasks.assign')) && (
              <Panel id="planner" title="Planner" Icon={WandSparkles}>
                <PlannerBox />
              </Panel>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              <ScheduleManager data={data} onOpen={setOccurrence} />
              <TaskManager
                data={data}
                today={today}
                canComplete={can('tasks.progress')}
                canAdd={can('tasks.assign')}
                onToggle={(task, done) => complete.mutate({ task, done })}
                onOpen={(task) => setTaskDialog({ task })}
                onAdded={refresh}
              />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Lifestyle data={data} ownerName={ownerName} onOpen={setOccurrence} />
              <NotesPanel data={data} />
            </div>
          </>
        )
      )}

      <EventDialog
        state={eventDialog}
        onClose={() => {
          setEventDialog(null);
          refresh();
        }}
      />
      <OccurrenceDialog
        occurrence={occurrence}
        onClose={() => {
          setOccurrence(null);
          refresh();
        }}
        onEditSeries={(schedule: ScheduleDTO) => {
          setOccurrence(null);
          setEventDialog({ mode: 'edit', schedule });
        }}
        onDuplicate={(schedule, day) => {
          setOccurrence(null);
          setEventDialog({ mode: 'create', defaults: { date: day }, copyOf: schedule });
        }}
      />
      <TaskDialog
        task={taskDialog?.task ?? null}
        open={taskDialog !== null}
        onClose={() => setTaskDialog(null)}
        onSaved={refresh}
      />
    </div>
  );
}

// ── A. Today's overview ─────────────────────────────────────────────────────

function NowAndNext({
  data,
  now,
  onOpen,
}: {
  data: CommandCenterDTO;
  now: number;
  onOpen: (o: OccurrenceDTO) => void;
}) {
  if (!data.schedule) {
    return (
      <Panel id="now" title="Right now" Icon={CalendarDays} className="lg:col-span-2">
        <Empty>Schedule access is turned off for your account.</Empty>
      </Panel>
    );
  }
  const current = data.schedule.current[0] ?? null;
  const todayUpcoming = data.schedule.upcoming.filter(
    (o) => toLocalDate(new Date(o.startAt)) === data.date,
  );
  const next = todayUpcoming[0] ?? null;
  const progress = current
    ? Math.min(
        1,
        Math.max(
          0,
          (now - new Date(current.startAt).getTime()) /
            (new Date(current.endAt).getTime() - new Date(current.startAt).getTime()),
        ),
      )
    : 0;
  return (
    <Panel id="now" title="Right now" Icon={CalendarDays} className="lg:col-span-2">
      <div className="grid gap-5 sm:grid-cols-[1.4fr_1fr]">
        <div>
          {current ? (
            <button
              type="button"
              onClick={() => onOpen(current)}
              className="w-full cursor-pointer rounded-panel text-left focus-visible:outline-2 focus-visible:outline-primary"
            >
              <p className="text-sm text-muted-foreground">{formatTimeRange(current)}</p>
              <p className="mt-1 font-display text-2xl font-semibold tracking-[-0.02em] text-balance">
                {current.title}
              </p>
              <div
                className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface"
                role="progressbar"
                aria-label="Time through this activity"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
              >
                <div
                  className="h-full origin-left animate-grow-x rounded-full bg-success"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Ends at {clock(current.endAt)}
                {current.location ? `, at ${current.location}` : ''}
              </p>
            </button>
          ) : (
            <div>
              <p className="font-display text-2xl font-semibold tracking-[-0.02em]">Free time</p>
              <p className="mt-2 text-sm text-muted-foreground">
                Nothing on {data.ownerName}’s schedule at the moment.
              </p>
            </div>
          )}
        </div>
        <div className="border-t border-border/60 pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
          <p className="text-sm text-muted-foreground">Next</p>
          {next ? (
            <button
              type="button"
              onClick={() => onOpen(next)}
              className="mt-1 w-full cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-primary"
            >
              <p className="font-medium">{next.title}</p>
              <p className="text-sm text-muted-foreground">
                {next.allDay
                  ? 'All day'
                  : `${clock(next.startAt)}, ${untilWords(next.startAt, now)}`}
              </p>
            </button>
          ) : (
            <p className="mt-1 text-sm">Nothing else today.</p>
          )}
          <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              ['Done', data.schedule.completed.length],
              ['To come', todayUpcoming.length + data.schedule.current.length],
              ['Missed', data.schedule.missed.length],
            ].map(([label, value]) => (
              <div key={label} className="rounded-control bg-surface/60 px-2 py-2">
                <dd className="font-display text-lg font-semibold tabular">{value}</dd>
                <dt className="text-xs text-muted-foreground">{label}</dt>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Panel>
  );
}

function Attention({
  data,
  now,
  canEdit,
  onStatus,
  onOpen,
}: {
  data: CommandCenterDTO;
  now: number;
  canEdit: boolean;
  onStatus: (o: OccurrenceDTO, s: ActivityStatus) => void;
  onOpen: (o: OccurrenceDTO) => void;
}) {
  const missed = data.schedule?.missed ?? [];
  const overdue = data.tasks?.overdue ?? [];
  const reminders = data.reminders;
  const nothing = missed.length === 0 && overdue.length === 0 && reminders.length === 0;
  return (
    <Panel id="attention" title="Needs attention" Icon={TriangleAlert}>
      {nothing ? (
        <Empty>Nothing missed, nothing overdue, no reminders in the next 24 hours.</Empty>
      ) : (
        <ul className="flex flex-col gap-3 text-sm">
          {missed.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="min-w-0 flex-1 cursor-pointer text-left"
                onClick={() => onOpen(o)}
              >
                <span className="font-medium">{o.title}</span>
                <span className="block text-xs text-warning">Missed, {formatTimeRange(o)}</span>
              </button>
              {canEdit && (
                <>
                  <Button size="sm" variant="outline" onClick={() => onStatus(o, 'COMPLETED')}>
                    <Check aria-hidden />
                    Done
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => onStatus(o, 'POSTPONED')}>
                    Postpone
                  </Button>
                </>
              )}
            </li>
          ))}
          {overdue.map((t) => (
            <li key={t.id}>
              <Link to="/tasks" className="font-medium hover:underline">
                {t.title}
              </Link>
              <span className="block text-xs text-destructive">
                Overdue, {dueLabel(t, data.date)}
              </span>
            </li>
          ))}
          {reminders.map((r) => (
            <li key={`${r.kind}-${r.id}`} className="flex items-start gap-2">
              <AlarmClock aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>
                <span className="font-medium">{r.title}</span>
                <span className="block text-xs text-muted-foreground">
                  Reminder at {clock(r.at)} ({untilWords(r.at, now)})
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// ── B. Schedule manager ─────────────────────────────────────────────────────

const STATUS_STYLE: Record<ActivityStatus, string> = {
  PENDING: 'bg-primary',
  COMPLETED: 'bg-success',
  POSTPONED: 'bg-warning',
  CANCELLED: 'bg-muted-foreground',
};

function ScheduleManager({
  data,
  onOpen,
}: {
  data: CommandCenterDTO;
  onOpen: (o: OccurrenceDTO) => void;
}) {
  const action = (
    <div className="hidden gap-1 sm:flex">
      {(['day', 'week', 'month'] as const).map((v) => (
        <Button key={v} asChild size="sm" variant="ghost">
          <Link to={`/schedule?view=${v}`}>{v[0]!.toUpperCase() + v.slice(1)}</Link>
        </Button>
      ))}
    </div>
  );
  if (!data.schedule) {
    return (
      <Panel id="schedule" title="Today’s plan" Icon={CalendarDays}>
        <Empty>Schedule access is turned off for your account.</Empty>
      </Panel>
    );
  }
  const s = data.schedule;
  const todays = [...s.completed, ...s.missed, ...s.current, ...s.upcoming]
    .filter((o) => toLocalDate(new Date(o.startAt)) === data.date || o.allDay)
    .filter((o, i, all) => all.findIndex((x) => x.id === o.id) === i)
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const tomorrow = s.upcoming.filter(
    (o) => toLocalDate(new Date(o.startAt)) === addDays(data.date, 1),
  );
  return (
    <Panel id="schedule" title="Today’s plan" Icon={CalendarDays} action={action}>
      {todays.length === 0 ? (
        <Empty>Nothing scheduled today.</Empty>
      ) : (
        <ol className="flex flex-col">
          {todays.map((o) => {
            const status = s.missed.some((m) => m.id === o.id) ? null : o.status;
            return (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => onOpen(o)}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-control px-2 py-2 text-left hover:bg-surface/60"
                >
                  <span className="w-20 shrink-0 text-xs text-muted-foreground tabular">
                    {o.allDay ? 'All day' : clock(o.startAt)}
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      'size-2 shrink-0 rounded-full',
                      status ? STATUS_STYLE[status] : 'bg-warning',
                    )}
                  />
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate text-sm',
                      o.status === 'COMPLETED' && 'text-muted-foreground line-through',
                    )}
                  >
                    {o.title}
                  </span>
                  {o.priority === 'HIGH' || o.priority === 'URGENT' ? (
                    <Badge variant="warning">{PRIORITY_LABELS[o.priority]}</Badge>
                  ) : null}
                  <span className="text-xs text-muted-foreground">
                    {status
                      ? status === 'PENDING'
                        ? ''
                        : ACTIVITY_STATUS_LABELS[status]
                      : 'Missed'}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {tomorrow.length > 0 && (
        <p className="mt-4 border-t border-border/60 pt-3 text-sm text-muted-foreground">
          Tomorrow: {tomorrow.map((o) => o.title).join(', ')}
        </p>
      )}
    </Panel>
  );
}

// ── C. Task manager ─────────────────────────────────────────────────────────

function TaskManager({
  data,
  today,
  canComplete,
  canAdd,
  onToggle,
  onOpen,
  onAdded,
}: {
  data: CommandCenterDTO;
  today: string;
  canComplete: boolean;
  canAdd: boolean;
  onToggle: (t: TaskDTO, done: boolean) => void;
  onOpen: (t: TaskDTO) => void;
  onAdded: () => void;
}) {
  const [title, setTitle] = useState('');
  const add = useMutation({
    mutationFn: (t: string) => tasksApi.create({ title: t, dueDate: today, priority: 'MEDIUM' }),
    onSuccess: () => {
      setTitle('');
      toast.success('Task added for today');
      onAdded();
    },
    onError: (e) => {
      if (reportQueued(e)) setTitle('');
      else toast.error(errorMessage(e));
    },
  });
  if (!data.tasks) {
    return (
      <Panel id="tasks" title="Tasks" Icon={ListChecks}>
        <Empty>Task access is turned off for your account.</Empty>
      </Panel>
    );
  }
  const t = data.tasks;
  const groups: Array<[string, TaskDTO[]]> = [
    ['Overdue', t.overdue],
    ['Due today', t.dueToday],
    ['Open', t.open],
    ['Done today', t.completedToday],
  ];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim()) add.mutate(title.trim());
  };
  return (
    <Panel
      id="tasks"
      title="Tasks"
      Icon={ListChecks}
      action={
        <Button asChild size="sm" variant="ghost">
          <Link to="/tasks">All {t.openCount} open</Link>
        </Button>
      }
    >
      {canAdd && (
        <form onSubmit={submit} className="mb-4 flex gap-2">
          <Input
            aria-label="New task for today"
            placeholder="Add a task for today"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Button type="submit" disabled={!title.trim() || add.isPending}>
            Add
          </Button>
        </form>
      )}
      {groups.every(([, list]) => list.length === 0) ? (
        <Empty>No open tasks.</Empty>
      ) : (
        <div className="flex flex-col gap-4">
          {groups
            .filter(([, list]) => list.length > 0)
            .map(([label, list]) => (
              <div key={label}>
                <p className="mb-1 text-xs font-medium text-muted-foreground">{label}</p>
                <ul className="flex flex-col gap-1">
                  {list.map((task) => (
                    <li key={task.id} className="flex items-center gap-3 py-1">
                      <Checkbox
                        checked={Boolean(task.completedAt)}
                        disabled={!canComplete}
                        onCheckedChange={(v) => onToggle(task, v === true)}
                        aria-label={
                          task.completedAt
                            ? `Mark “${task.title}” as not done`
                            : `Complete “${task.title}”`
                        }
                      />
                      <button
                        type="button"
                        onClick={() => onOpen(task)}
                        className={cn(
                          'min-w-0 flex-1 cursor-pointer truncate text-left text-sm hover:underline',
                          task.completedAt && 'text-muted-foreground line-through',
                        )}
                      >
                        {task.title}
                      </button>
                      {task.assignee && (
                        <Badge variant="outline">For {task.assignee.displayName}</Badge>
                      )}
                      {(task.priority === 'HIGH' || task.priority === 'URGENT') &&
                        !task.completedAt && (
                          <Badge variant={task.priority === 'URGENT' ? 'destructive' : 'warning'}>
                            {PRIORITY_LABELS[task.priority]}
                          </Badge>
                        )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      )}
    </Panel>
  );
}

// ── D. Lifestyle manager ────────────────────────────────────────────────────

function Lifestyle({
  data,
  ownerName,
  onOpen,
}: {
  data: CommandCenterDTO;
  ownerName: string;
  onOpen: (o: OccurrenceDTO) => void;
}) {
  const s = data.schedule;
  const today = s
    ? [...s.completed, ...s.missed, ...s.current, ...s.upcoming]
        .filter((o) => toLocalDate(new Date(o.startAt)) === data.date)
        .filter((o, i, all) => all.findIndex((x) => x.id === o.id) === i)
        .sort((a, b) => a.startAt.localeCompare(b.startAt))
    : [];
  const routines = today.filter((o) => o.routine);
  const habits = today.filter((o) => !o.routine && o.category && LIFESTYLE.has(o.category.slug));
  const c = data.consistency;
  const pct = (done: number, total: number) =>
    total === 0 ? null : Math.round((done / total) * 100);
  return (
    <Panel id="lifestyle" title="Lifestyle" Icon={HeartPulse}>
      <div className="flex flex-col gap-5">
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Routines today</p>
          {routines.length === 0 ? (
            <Empty>No routines scheduled today.</Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {routines.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(o)}
                    className="flex w-full cursor-pointer items-center gap-3 text-left text-sm"
                  >
                    <span className="min-w-0 flex-1 truncate">{o.title}</span>
                    <span className="text-xs text-muted-foreground tabular">
                      {o.routine!.completedCount} of {o.routine!.totalCount} steps
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {habits.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              Exercise, rest and home today
            </p>
            <ul className="flex flex-wrap gap-2">
              {habits.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => onOpen(o)} className="cursor-pointer">
                    <Badge variant={o.status === 'COMPLETED' ? 'success' : 'muted'}>
                      <span
                        aria-hidden
                        className="size-2 rounded-full"
                        style={{ background: o.category!.color }}
                      />
                      {o.allDay ? '' : `${clock(o.startAt)} `}
                      {o.title}
                    </Badge>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Last 7 days</p>
          {!c ? (
            <Empty>Productivity is not shared with your account.</Empty>
          ) : (
            <>
              <dl className="grid grid-cols-3 gap-2 text-center">
                {[
                  [
                    'Activities done',
                    pct(c.activities.completed, c.activities.total),
                    `${c.activities.completed}/${c.activities.total}`,
                  ],
                  [
                    'Routine steps',
                    pct(c.routines.completed, c.routines.total),
                    `${c.routines.completed}/${c.routines.total}`,
                  ],
                  ['Tasks finished', null, String(c.tasksCompleted)],
                ].map(([label, p, raw]) => (
                  <div key={label as string} className="rounded-control bg-surface/60 px-2 py-2">
                    <dd className="font-display text-lg font-semibold tabular">
                      {p === null ? (label === 'Tasks finished' ? raw : 'None') : `${p}%`}
                    </dd>
                    <dt className="text-xs text-muted-foreground">
                      {label}
                      {p !== null && <span className="sr-only"> ({raw})</span>}
                    </dt>
                  </div>
                ))}
              </dl>
              {c.byCategory.length > 0 && (
                <ul className="mt-4 flex flex-col gap-2">
                  {c.byCategory.slice(0, 5).map((cat) => (
                    <li
                      key={cat.slug}
                      className="grid grid-cols-[6.5rem_1fr_3rem] items-center gap-3 text-sm"
                    >
                      <span className="truncate">{cat.name}</span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-surface" aria-hidden>
                        <span
                          className="block h-full origin-left animate-grow-x rounded-full"
                          style={{
                            width: `${(cat.completed / cat.total) * 100}%`,
                            background: cat.color,
                          }}
                        />
                      </span>
                      <span className="text-right text-xs text-muted-foreground tabular">
                        {cat.completed}/{cat.total}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {ownerName}’s sleep logs, health records and money aren’t shared.
        </p>
      </div>
    </Panel>
  );
}

// ── E. Assistant notes ──────────────────────────────────────────────────────

function NotesPanel({ data }: { data: CommandCenterDTO }) {
  const qc = useQueryClient();
  const { can, isPartner, ownerName } = useAccess();
  const { errors, validate } = useFormErrors();
  const kinds = (
    ['MESSAGE', 'REMINDER', 'INSTRUCTION', 'SUGGESTION', 'JOURNAL'] as NoteKind[]
  ).filter((k) => !isPartner || (k === 'SUGGESTION' ? can('routines.suggest') : can('notes.add')));
  const [form, setForm] = useState({ kind: kinds[0] ?? 'MESSAGE', body: '', important: false });
  const recent = useQuery({
    queryKey: queryKeys.notes('open'),
    queryFn: () => notesApi.list('open'),
  });
  const post = useMutation({
    mutationFn: notesApi.create,
    onSuccess: () => {
      setForm((f) => ({ ...f, body: '', important: false }));
      toast.success(isPartner ? `Note posted. ${ownerName} is notified.` : 'Note posted');
      void qc.invalidateQueries({ queryKey: queryKeys.notesAll });
      void qc.invalidateQueries({ queryKey: queryKeys.commandCenter });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = validate(noteInputSchema, {
      kind: form.kind,
      body: form.body,
      important: form.important,
    });
    if (parsed) post.mutate(parsed);
  };
  const n = data.notes;
  return (
    <Panel
      id="notes"
      title="Assistant notes"
      Icon={NotebookPen}
      action={
        <Button asChild size="sm" variant="ghost">
          <Link to="/notes">Notes & messages</Link>
        </Button>
      }
    >
      {kinds.length > 0 ? (
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="cc-note-kind">Kind</Label>
              <Select
                id="cc-note-kind"
                value={form.kind}
                onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as NoteKind }))}
                className="w-44"
              >
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {NOTE_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            </div>
            <label className="flex h-10 items-center gap-2 text-sm">
              <Switch
                checked={form.important}
                onCheckedChange={(v) => setForm((f) => ({ ...f, important: v }))}
              />
              Important
            </label>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cc-note-body" className="sr-only">
              Note
            </Label>
            <Textarea
              id="cc-note-body"
              placeholder={isPartner ? `A note for ${ownerName}` : 'A note for your partner'}
              value={form.body}
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
              aria-invalid={Boolean(errors.body)}
              rows={3}
            />
            {errors.body && <p className="text-sm text-destructive">{errors.body}</p>}
          </div>
          <div>
            <Button type="submit" disabled={post.isPending}>
              Post note
            </Button>
          </div>
        </form>
      ) : (
        <Empty>Posting notes is turned off for your account.</Empty>
      )}
      <div className="mt-5 border-t border-border/60 pt-4">
        <p className="mb-2 text-xs font-medium text-muted-foreground">
          {n.open} open{n.important ? `, ${n.important} important` : ''}
          {n.suggestionsWaiting
            ? `, ${n.suggestionsWaiting} suggestion${n.suggestionsWaiting === 1 ? '' : 's'} waiting`
            : ''}
        </p>
        {recent.data && recent.data.notes.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {recent.data.notes.slice(0, 4).map((note) => (
              <li key={note.id} className="text-sm">
                <Link to={`/notes?note=${note.id}`} className="group block">
                  <span className="flex items-center gap-2">
                    {note.important && (
                      <Star aria-label="Important" className="size-3.5 fill-warning text-warning" />
                    )}
                    <span className="font-medium group-hover:underline">
                      {note.title ?? NOTE_KIND_LABELS[note.kind]}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      by {note.author.displayName}
                    </span>
                  </span>
                  <span className="line-clamp-1 text-muted-foreground">{note.body}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No open notes.</Empty>
        )}
      </div>
    </Panel>
  );
}
